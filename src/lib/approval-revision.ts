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

export type ApprovalFreshness = 'CURRENT' | 'STALE' | 'UNVERIFIABLE'

type Approval = { status: string; contentHash?: string | null }
export function approvalFreshness(hash: string | null | undefined, revision: string): ApprovalFreshness {
  if (!isApprovalRevision(hash)) return 'UNVERIFIABLE'
  return hash === revision ? 'CURRENT' : 'STALE'
}

export function evaluateDecisionReview<T extends Approval>(
  decision: ApprovalDecision & { status: string; approvals: readonly T[] },
) {
  const revision = approvalRevision(decision)
  const approvals = decision.approvals.map((row) => ({
    ...row,
    freshness: approvalFreshness(row.contentHash, revision),
  }))
  const currentApprovals = approvals.filter((row) => row.freshness === 'CURRENT')
  const debt = scoreDecisionDebt({ ...decision, approvals: currentApprovals })
  return { revision, approvals, currentApprovals, debt }
}

export const approvalFreshnessLabel: Record<ApprovalFreshness, string> = {
  CURRENT: 'Applies to this revision',
  STALE: 'Stale (decision or evidence changed)',
  UNVERIFIABLE: 'Unverifiable (recorded before revision tracking)',
}
