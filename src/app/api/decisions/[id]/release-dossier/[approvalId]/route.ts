import { auth } from '@/auth'
import { approvalEvidenceSelect, approvalReviewSelect, approvalRevision, classifyApprovals } from '@/lib/approval-revision'
import { readReleaseReview, verifyReleaseDossier } from '@/lib/eval-dossier'
import { Prisma } from '@/generated/prisma/client'
import { prisma } from '@/lib/prisma'
import { getDecisionMembership } from '@/lib/workspaces'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; approvalId: string }> }) {
  const { id, approvalId } = await params
  const actorId = (await auth())?.user?.id
  if (!actorId) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  if (!await getDecisionMembership(id, actorId)) return Response.json({ error: 'Decision not found' }, { status: 404 })

  const decision = await prisma.decision.findUnique({
    where: { id },
    select: {
      id: true, title: true, summary: true, impact: true, ownerId: true,
      evidence: { select: approvalEvidenceSelect },
      approvals: { where: { releaseReview: { not: Prisma.DbNull } }, select: approvalReviewSelect },
    },
  })
  const revisionAtExport = decision ? approvalRevision(decision) : null
  const approval = decision && revisionAtExport
    ? classifyApprovals(decision.approvals, revisionAtExport).find((row) => row.id === approvalId)
    : null
  if (!decision || !approval?.releaseReview) return Response.json({ error: 'Release dossier not found' }, { status: 404 })
  try {
    const review = readReleaseReview(approval.releaseReview)
    if (approval.status !== (review.verdict === 'SHIP' ? 'APPROVED' : 'REJECTED')) {
      throw new Error('Review status does not match recorded verdict')
    }
    const files = await prisma.evalEvidenceReport.findMany({
      where: { evidenceId: { in: [review.baseline.id, review.candidate.id] }, evidence: { decisionId: id } },
      select: { evidenceId: true, original: true },
    })
    const attachment = (fileId: string) => {
      const row = files.find(({ evidenceId }) => fileId === evidenceId)
      if (!row) throw new Error('Report unavailable')
      return Buffer.from(row.original).toString('base64')
    }
    const dossier = {
      schemaVersion: 1,
      decisionId: id,
      approvalId,
      reviewedRevision: approval.contentHash,
      revisionAtExport,
      supersededAtExport: approval.superseded,
      review,
      attachments: { baselineBase64: attachment(review.baseline.id), candidateBase64: attachment(review.candidate.id) },
    }
    verifyReleaseDossier(dossier)
    return Response.json(dossier, {
      headers: { 'Content-Disposition': 'attachment; filename="release-dossier.json"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
    })
  } catch {
    return Response.json({ error: 'The release dossier could not be verified against its attached reports.' }, { status: 409 })
  }
}
