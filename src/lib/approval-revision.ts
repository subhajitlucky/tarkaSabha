import { createHash } from 'node:crypto'
import { scoreDecisionDebt } from './decision-debt'

// Version-tagged values share Approval.contentHash with historical, untagged
// event hashes. Old event hashes cannot be translated to review fingerprints.
const PREFIX = 'review-v1:'
export function isApprovalRevision(value: unknown): value is string {
  return typeof value === 'string' && /^review-v1:[a-f0-9]{64}$/.test(value)
}

export const approvalEvidenceSelect = {
  id: true, snapshotId: true, kind: true, source: true, commit: true,
  quote: true, sha256: true, status: true, confidence: true,
} as const

type ReviewEvidence = {
  id: string
  snapshotId: string | null
  kind: string
  source: string
  commit: string | null
  quote: string
  sha256: string | null
  status: string
  confidence: string
}

export type ApprovalDecision = {
  id: string
  title: string
  summary: string | null
  impact: string
  ownerId: string | null
  evidence: readonly ReviewEvidence[]
}

// Workflow status, later outcomes, timestamps and computed debt are deliberately
// excluded. Sign-off covers the decision's substance and its cited evidence.
export function approvalRevision(decision: ApprovalDecision): string {
  const evidence = [...decision.evidence]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((item) => [
      item.id, item.snapshotId, item.kind, item.source, item.commit,
      item.quote, item.sha256, item.status, item.confidence,
    ])

  const ordered = [
    PREFIX, decision.id, decision.title, decision.summary, decision.impact,
    decision.ownerId, evidence,
  ]
  return PREFIX + createHash('sha256').update(JSON.stringify(ordered)).digest('hex')
}

export type ApprovalFreshness = 'CURRENT' | 'SUPERSEDED' | 'STALE' | 'UNVERIFIABLE'

export const approvalReviewSelect = {
  id: true, actorId: true, status: true, contentHash: true, releaseReview: true, createdAt: true,
} as const

type Approval = {
  status: string
  contentHash?: string | null
  id?: string
  actorId?: string
  createdAt?: Date
  releaseReview?: unknown
}

function releaseReviewKey(row: Approval): string | null {
  if (!row.id || !row.actorId || !row.createdAt || !row.releaseReview || typeof row.releaseReview !== 'object') return null
  const review = row.releaseReview as { verdict?: unknown; baseline?: { id?: unknown; sha256?: unknown }; candidate?: { id?: unknown; sha256?: unknown } }
  if (!((review.verdict === 'SHIP' && row.status === 'APPROVED') ||
    (review.verdict === 'HOLD' && row.status === 'REJECTED'))) return null
  const { baseline, candidate } = review
  if (typeof baseline?.id !== 'string' || typeof baseline.sha256 !== 'string' ||
    typeof candidate?.id !== 'string' || typeof candidate.sha256 !== 'string') return null
  return JSON.stringify([row.actorId, row.contentHash, baseline.id, baseline.sha256, candidate.id, candidate.sha256])
}

export function classifyApprovals<T extends Approval>(rows: readonly T[], revision: string) {
  const latest = new Map<string, T>()
  for (const row of rows) {
    const key = releaseReviewKey(row)
    if (!key) continue
    const prior = latest.get(key)
    // Sort by the stored event timestamp, with stable ID order for ties.
    const time = row.createdAt?.getTime() ?? 0
    const priorTime = prior?.createdAt?.getTime() ?? 0
    if (!prior || time > priorTime || (time === priorTime && (row.id ?? '') > (prior.id ?? ''))) {
      latest.set(key, row)
    }
  }
  return rows.map((row) => {
    const key = releaseReviewKey(row)
    const superseded = key !== null && latest.get(key) !== row
    const revisionFreshness = approvalFreshness(row.contentHash, revision)
    const freshness: ApprovalFreshness = revisionFreshness === 'CURRENT' && superseded
      ? 'SUPERSEDED'
      : revisionFreshness
    return { ...row, freshness, superseded }
  })
}
export function approvalFreshness(hash: string | null | undefined, revision: string): ApprovalFreshness {
  if (!isApprovalRevision(hash)) return 'UNVERIFIABLE'
  return hash === revision ? 'CURRENT' : 'STALE'
}

export function evaluateDecisionReview<T extends Approval>(
  decision: ApprovalDecision & { status: string; approvals: readonly T[] },
) {
  const revision = approvalRevision(decision)
  const approvals = classifyApprovals(decision.approvals, revision)
  const currentApprovals = approvals.filter((row) => row.freshness === 'CURRENT')
  const debt = scoreDecisionDebt({ ...decision, approvals: currentApprovals })
  return { revision, approvals, currentApprovals, debt }
}

export const approvalFreshnessLabel: Record<ApprovalFreshness, string> = {
  CURRENT: 'Applies to this revision',
  SUPERSEDED: 'Superseded by a later verdict from the same reviewer',
  STALE: 'Stale (decision or evidence changed)',
  UNVERIFIABLE: 'Unverifiable (recorded before revision tracking)',
}
