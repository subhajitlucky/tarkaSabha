import { prisma } from './prisma'
import { approvalEvidenceSelect, evaluateDecisionReview } from './approval-revision'

/** Recompute and persist a decision's debt after evidence or approval changes. */
export async function recalculateDecisionDebt(decisionId: string) {
  const decision = await prisma.decision.findUnique({
    where: { id: decisionId },
    select: {
      id: true,
      title: true,
      summary: true,
      ownerId: true,
      status: true,
      impact: true,
      evidence: { select: approvalEvidenceSelect },
      approvals: { select: { status: true, contentHash: true } },
    },
  })

  if (!decision) return null

  const { debt: result } = evaluateDecisionReview(decision)

  await prisma.decision.update({
    where: { id: decisionId },
    data: {
      debtScore: result.score,
      debtRationale: result.rationale,
      scoredAt: new Date(),
    },
  })

  return result
}
