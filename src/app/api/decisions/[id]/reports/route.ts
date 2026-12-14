import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/auth'
import { recordAuditEvent } from '@/lib/audit'
import { createVersionedArtifact } from '@/lib/artifact-version'
import { approvalEvidenceSelect, evaluateDecisionReview } from '@/lib/approval-revision'
import { buildDecisionReport, sha256 } from '@/lib/decision-report'
import {
  canEditDecisions,
  getDecisionMembership,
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
        { error: 'Viewers cannot generate reports for this decision' },
        { status: 403 }
      )
    }

    const decision = await prisma.decision.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        summary: true,
        status: true,
        impact: true,
        ownerId: true,
        revisitAt: true,
        outcome: true,
        outcomeSummary: true,
        createdAt: true,
        updatedAt: true,
        workspace: { select: { name: true } },
        owner: { select: { name: true, email: true } },
        evidence: {
          orderBy: { createdAt: 'asc' },
          select: approvalEvidenceSelect,
        },
        approvals: {
          orderBy: { createdAt: 'asc' },
          select: {
            role: true,
            status: true,
            note: true,
            contentHash: true,
            createdAt: true,
            decidedAt: true,
            actor: { select: { name: true, email: true } },
          },
        },
        pins: {
          orderBy: { createdAt: 'asc' },
          select: {
            decisionPoint: true,
            chosenValue: true,
            separatingTest: true,
            expectedResult: true,
            codeScope: true,
            status: true,
            lastRunAt: true,
            lastRunResult: true,
            supersessionTrigger: true,
            owner: { select: { name: true, email: true } },
          },
        },
      },
    })

    if (!decision) {
      return NextResponse.json({ error: 'Decision not found' }, { status: 404 })
    }

    if (decision.evidence.length === 0) {
      return NextResponse.json(
        { error: 'Add at least one evidence item before generating a report' },
        { status: 400 }
      )
    }

    const { approvals, debt } = evaluateDecisionReview(decision)
    const content = buildDecisionReport({
      decision: {
        id: decision.id,
        title: decision.title,
        summary: decision.summary,
        status: decision.status,
        impact: decision.impact,
        debtScore: debt.score,
        debtRationale: debt.rationale,
        revisitAt: decision.revisitAt,
        outcome: decision.outcome,
        outcomeSummary: decision.outcomeSummary,
        createdAt: decision.createdAt,
        updatedAt: decision.updatedAt,
        owner: decision.owner,
        workspace: decision.workspace,
      },
      evidence: decision.evidence,
      approvals,
      pins: decision.pins,
    })

    const report = await createVersionedArtifact(
      async () => {
        const latest = await prisma.report.aggregate({
          where: { decisionId: id },
          _max: { version: true },
        })
        return latest._max.version
      },
      (version) =>
        prisma.report.create({
          data: {
            decisionId: id,
            version,
            status: 'DRAFT',
            content,
            contentHash: sha256(content),
          },
          select: {
            id: true,
            version: true,
            status: true,
            content: true,
            contentHash: true,
            createdAt: true,
            publishedAt: true,
          },
        })
    )

    if (!report) {
      return NextResponse.json(
        { error: 'Another report was generated at the same time. Try again.', code: 'VERSION_CONFLICT' },
        { status: 409 }
      )
    }

    await recordAuditEvent({
      workspaceId: membership.workspaceId,
      actorId: session.user.id,
      decisionId: id,
      action: 'report.generated',
      entityType: 'Report',
      entityId: report.id,
      summary: `Generated report version ${report.version}.`,
      metadata: { version: report.version, contentHash: report.contentHash },
    })

    return NextResponse.json(report, { status: 201 })
  } catch (error) {
    console.error('Error generating report:', error)
    return NextResponse.json({ error: 'Failed to generate report' }, { status: 500 })
  }
}
