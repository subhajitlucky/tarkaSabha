import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/auth'
import { compareEvalReports } from '@/lib/eval-comparison'
import type { ReleaseReview } from '@/lib/eval-dossier'
import { parseEvalReport } from '@/lib/eval-report'
import { recordAuditEvent } from '@/lib/audit'
import { approvalEvidenceSelect, approvalFreshness, approvalRevision, isApprovalRevision } from '@/lib/approval-revision'
import { recalculateDecisionDebt } from '@/lib/decision-debt-server'
import {
  APPROVAL_STATUSES,
  MAX_APPROVAL_NOTE,
  approvalRoleForWorkspaceRole,
  canEditDecisions,
  getDecisionMembership,
  isApprovalStatus,
  optionalText,
} from '@/lib/workspaces'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const membership = await getDecisionMembership(id, session.user.id)
    if (!membership) {
      return NextResponse.json({ error: 'Decision not found' }, { status: 404 })
    }

    if (!canEditDecisions(membership.role)) {
      return NextResponse.json(
        { error: 'Viewers cannot record approvals for this decision' },
        { status: 403 }
      )
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    if (!isApprovalStatus(body.status)) {
      return NextResponse.json(
        { error: `Approval status must be one of: ${APPROVAL_STATUSES.join(', ')}` },
        { status: 400 }
      )
    }

    const note = optionalText(body.note, MAX_APPROVAL_NOTE)
    if (body.note !== undefined && note === undefined) {
      return NextResponse.json(
        { error: `Note must be a string (max ${MAX_APPROVAL_NOTE} characters)` },
        { status: 400 }
      )
    }

    if (!isApprovalRevision(body.revision)) {
      return NextResponse.json(
        { error: 'Reload the decision before recording a review.' },
        { status: 400 }
      )
    }

    const decision = await prisma.decision.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        summary: true,
        impact: true,
        ownerId: true,
        evidence: { select: approvalEvidenceSelect },
      },
    })

    if (!decision) {
      return NextResponse.json({ error: 'Decision not found' }, { status: 404 })
    }

    const contentHash = approvalRevision(decision)
    if (body.revision !== contentHash) {
      return NextResponse.json(
        { error: 'The decision or evidence changed. Reload and review it before signing off.' },
        { status: 409 }
      )
    }

    let recordedNote = note ?? null
    let releaseReview: ReleaseReview | undefined
    if (body.releaseReview !== undefined) {
      const review = body.releaseReview as { baselineId?: unknown; candidateId?: unknown } | null
      const beforeId = review?.baselineId
      const afterId = review?.candidateId
      if ((body.status !== 'APPROVED' && body.status !== 'REJECTED') ||
        typeof beforeId !== 'string' || beforeId.length > 128 || typeof afterId !== 'string' ||
        afterId.length > 128 || beforeId === afterId || !note?.trim() || note.length > 450) {
        return NextResponse.json({ error: 'Select two different reports and give a release reason (up to 450 characters).' }, { status: 400 })
      }
      const baselineEvidence = decision.evidence.find((item) => item.id === beforeId)
      const candidateEvidence = decision.evidence.find((item) => item.id === afterId)
      if (!baselineEvidence?.sha256 || !candidateEvidence?.sha256) {
        return NextResponse.json({ error: 'Both reports must belong to the reviewed decision.' }, { status: 400 })
      }
      const reports = await prisma.evalEvidenceReport.findMany({
        where: { evidenceId: { in: [beforeId, afterId] }, evidence: { decisionId: id } },
        select: { evidenceId: true, original: true },
      })
      const parsed = [beforeId, afterId].map((evidenceId) => {
        const report = reports.find((item) => item.evidenceId === evidenceId)
        return report ? parseEvalReport(new TextDecoder().decode(report.original)) : null
      })
      const [baseline, candidate] = parsed
      if (!baseline?.ok || !candidate?.ok) {
        return NextResponse.json({ error: 'Both reports must be readable attached eval reports.' }, { status: 422 })
      }
      const comparison = compareEvalReports(baseline.report, candidate.report)
      if (!comparison.ok) return NextResponse.json({ error: comparison.reason }, { status: 422 })

      const verdict = body.status === 'APPROVED' ? 'SHIP' : 'HOLD'
      releaseReview = {
        verdict,
        reason: note.trim(),
        baseline: { id: beforeId, sha256: baselineEvidence.sha256 },
        candidate: { id: afterId, sha256: candidateEvidence.sha256 },
      }
      recordedNote = [
        'AI release verdict: ' + verdict,
        'Baseline revision: ' + baseline.report.target.revision,
        'Candidate revision: ' + candidate.report.target.revision,
        'Baseline SHA-256: ' + baselineEvidence.sha256,
        'Candidate SHA-256: ' + candidateEvidence.sha256,
        'Reason: ' + note.trim(),
      ].join('\n')
    }

    const role = approvalRoleForWorkspaceRole(membership.role)
    const decidedAt = body.status === 'PENDING' ? null : new Date()

    const approval = await prisma.approval.create({
      data: {
        decisionId: id,
        actorId: session.user.id,
        role,
        status: body.status,
        note: recordedNote,
        contentHash,
        ...(releaseReview ? { releaseReview } : {}),
        decidedAt,
      },
      select: {
        id: true,
        role: true,
        status: true,
        note: true,
        contentHash: true,
        createdAt: true,
        decidedAt: true,
        actor: { select: { name: true, email: true } },
      },
    })

    const debt = await recalculateDecisionDebt(id)

    await recordAuditEvent({
      workspaceId: membership.workspaceId,
      actorId: session.user.id,
      decisionId: id,
      action: 'approval.recorded',
      entityType: 'Approval',
      entityId: approval.id,
      summary: `Recorded ${body.status} approval.`,
      metadata: { role, status: body.status },
    })

    return NextResponse.json(
      {
        ...approval,
        freshness: approvalFreshness(approval.contentHash, contentHash),
        debtScore: debt?.score ?? null,
        debtRationale: debt?.rationale ?? null,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Error recording approval:', error)
    return NextResponse.json({ error: 'Failed to record approval' }, { status: 500 })
  }
}
