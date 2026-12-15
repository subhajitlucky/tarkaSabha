import type { Prisma } from '@/generated/prisma/client'
import { prisma } from './prisma'
import { approvalEvidenceSelect, approvalReviewSelect, evaluateDecisionReview } from './approval-revision'

/** Recompute and persist a decision's debt after evidence or approval changes. */
export async function recalculateDecisionDebt(decisionId: string, db: Prisma.TransactionClient = prisma) {
  const decision = await db.decision.findUnique({
    where: { id: decisionId },
    select: {
      id: true,
      title: true,
      summary: true,
      ownerId: true,
      status: true,
      impact: true,
      evidence: { select: approvalEvidenceSelect },
      approvals: { select: approvalReviewSelect },
    },
  })

  if (!decision) return null

  const { debt: result } = evaluateDecisionReview(decision)

  await db.decision.update({
    where: { id: decisionId },
    data: {
      debtScore: result.score,
      debtRationale: result.rationale,
      scoredAt: new Date(),
    },
  })

  return result
}
