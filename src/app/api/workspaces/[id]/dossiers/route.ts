import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/auth'
import { recordAuditEvent } from '@/lib/audit'
import { createVersionedArtifact } from '@/lib/artifact-version'
import { approvalEvidenceSelect, evaluateDecisionReview } from '@/lib/approval-revision'
import { sha256 } from '@/lib/decision-report'
import { buildWorkspaceDossier } from '@/lib/workspace-dossier'
import { canEditDecisions, getWorkspaceMembership } from '@/lib/workspaces'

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

    const membership = await getWorkspaceMembership(id, session.user.id)
    if (!membership) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 })
    }

    if (!canEditDecisions(membership.role)) {
      return NextResponse.json(
        { error: 'Viewers cannot generate a dossier' },
        { status: 403 }
      )
    }

    const workspace = await prisma.workspace.findUnique({
      where: { id },
      select: {
        name: true,
        description: true,
        decisions: {
          orderBy: { createdAt: 'asc' },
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
            updatedAt: true,
            owner: { select: { name: true, email: true } },
            evidence: {
              orderBy: { createdAt: 'asc' },
              select: approvalEvidenceSelect,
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
                lastRunResult: true,
                supersessionTrigger: true,
              },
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
          },
        },
        sources: {
          orderBy: { updatedAt: 'desc' },
          select: {
            owner: true,
            name: true,
            ref: true,
            commitSha: true,
            fileCount: true,
            commitCount: true,
            pullRequestCount: true,
            issueCount: true,
          },
        },
      },
    })

    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 })
    }

    if (workspace.decisions.length === 0) {
      return NextResponse.json(
        { error: 'Add at least one decision before generating a dossier' },
        { status: 400 }
      )
    }

    const content = buildWorkspaceDossier({
      workspace,
      decisions: workspace.decisions.map((decision) => {
        const { approvals, debt } = evaluateDecisionReview(decision)
        return { ...decision, approvals, debtScore: debt.score, debtRationale: debt.rationale }
      }),
      sources: workspace.sources,
      generatedBy: session.user.name || session.user.email || null,
    })

    const createdById = session.user.id
    const dossier = await createVersionedArtifact(
      async () => {
        const latest = await prisma.workspaceDossier.aggregate({
          where: { workspaceId: id },
          _max: { version: true },
        })
        return latest._max.version
      },
      (version) =>
        prisma.workspaceDossier.create({
          data: {
            workspaceId: id,
            createdById,
            version,
            content,
            contentHash: sha256(content),
          },
          select: {
            id: true,
            version: true,
            status: true,
            contentHash: true,
            createdAt: true,
          },
        })
    )

    if (!dossier) {
      return NextResponse.json(
        { error: 'Another dossier was generated at the same time. Try again.', code: 'VERSION_CONFLICT' },
        { status: 409 }
      )
    }

    await recordAuditEvent({
      workspaceId: id,
      actorId: session.user.id,
      action: 'dossier.generated',
      entityType: 'WorkspaceDossier',
      entityId: dossier.id,
      summary: `Generated dossier version ${dossier.version}.`,
      metadata: { version: dossier.version, contentHash: dossier.contentHash },
    })

    return NextResponse.json(
      {
        ...dossier,
        path: `/workspaces/${id}/dossiers/${dossier.id}`,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Error generating workspace dossier:', error)
    return NextResponse.json({ error: 'Failed to generate dossier' }, { status: 500 })
  }
}
