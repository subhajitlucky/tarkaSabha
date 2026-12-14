import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/auth'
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

    const role = approvalRoleForWorkspaceRole(membership.role)
    const decidedAt = body.status === 'PENDING' ? null : new Date()

    const approval = await prisma.approval.create({
      data: {
        decisionId: id,
        actorId: session.user.id,
        role,
        status: body.status,
        note: note ?? null,
        contentHash,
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
