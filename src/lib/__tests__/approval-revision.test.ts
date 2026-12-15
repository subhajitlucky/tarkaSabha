import { describe, expect, it } from 'vitest'
import { approvalRevision, evaluateDecisionReview } from '../approval-revision'

const item = {
  id: 'e1', snapshotId: 'snap1', kind: 'CODE', source: 'src/queue.ts',
  commit: 'commit1', quote: 'The queue uses a lease.', sha256: 'a'.repeat(64),
  status: 'VERIFIED', confidence: 'HIGH',
}
const decision = {
  id: 'd1', title: 'Use a worker lease', summary: 'Limit a claim to one worker.',
  status: 'IN_REVIEW', ownerId: 'u1', impact: 'MEDIUM', evidence: [item],
}
const signed = { status: 'APPROVED', contentHash: approvalRevision(decision) }

describe('decision approval revision', () => {
  it('stales approval after a material decision or evidence change', () => {
    for (const change of [
      { title: 'New title' },
      { summary: 'New rationale' },
      { ownerId: 'u2' },
      { impact: 'CRITICAL' },
      { evidence: [{ ...item, quote: 'The queue skips expired jobs.' }] },
      { evidence: [{ ...item, status: 'DISPUTED' }] },
      { evidence: [{ ...item, snapshotId: 'snap2' }] },
      { evidence: [] },
    ]) {
      const revised = { ...decision, ...change }
      const view = evaluateDecisionReview({ ...revised, approvals: [signed] })
      expect(view.approvals[0]?.freshness).toBe('STALE')
      expect(view.currentApprovals).toHaveLength(0)
      expect(view.debt).toEqual(evaluateDecisionReview({ ...revised, approvals: [] }).debt)
    }
  })

  it('retains sign-off across debt recalculation, display updates and evidence ordering', () => {
    const before = { ...decision, evidence: [item, { ...item, id: 'e2' }] }
    const after = {
      ...before, status: 'APPROVED', debtScore: 20, debtRationale: 'Recalculated',
      updatedAt: new Date(), scoredAt: new Date(), owner: { name: 'Display name' },
      evidence: [...before.evidence].reverse(),
      approvals: [{ status: 'APPROVED', contentHash: approvalRevision(before) }],
    }
    const review = evaluateDecisionReview(after)
    expect(review.revision).toBe(approvalRevision(before))
    expect(review.approvals[0]?.freshness).toBe('CURRENT')
    expect(review.debt.rationale).toContain('Approval recorded (-15)')
  })

  it('retains legacy approvals without trusting their old event hashes', () => {
    const approvals = [
      { status: 'REJECTED', contentHash: 'b'.repeat(64) },
      { status: 'APPROVED', contentHash: null },
      signed,
    ]
    const review = evaluateDecisionReview({ ...decision, approvals })
    expect(review.approvals.map((row) => row.freshness)).toEqual([
      'UNVERIFIABLE', 'UNVERIFIABLE', 'CURRENT',
    ])
    expect(review.currentApprovals).toHaveLength(1)
    expect(review.debt.rationale).not.toContain('A rejection is on record')
  })

  it('uses the latest Ship/Hold only for the same reviewer, ordered pair and revision', () => {
    const pair = { baseline: { id: 'before', sha256: 'b'.repeat(64) }, candidate: { id: 'after', sha256: 'a'.repeat(64) } }
    const event = (id: string, seconds: number, verdict: 'SHIP' | 'HOLD') => ({
      ...signed,
      id, actorId: 'reviewer', createdAt: new Date(seconds * 1000),
      status: verdict === 'SHIP' ? 'APPROVED' : 'REJECTED',
      releaseReview: { ...pair, verdict },
    })
    const hold = event('hold', 1, 'HOLD')
    const ship = event('ship', 2, 'SHIP')
    const review = evaluateDecisionReview({ ...decision, approvals: [ship, hold] })
    expect(review.approvals.map(({ freshness }) => freshness)).toEqual(['CURRENT', 'SUPERSEDED'])
    expect(review.currentApprovals.map(({ id }) => id)).toEqual(['ship'])
    expect(review.debt.rationale).toContain('Approval recorded')
    expect(review.debt.rationale).not.toContain('A rejection is on record')

    const mixed = evaluateDecisionReview({ ...decision, approvals: [
      hold,
      ship,
      { ...hold, id: 'other-user', actorId: 'other-reviewer' },
      { ...hold, id: 'different-order', releaseReview: { ...hold.releaseReview, baseline: pair.candidate, candidate: pair.baseline } },
      { ...hold, id: 'general-review', releaseReview: null },
      { ...hold, id: 'prior-revision', contentHash: approvalRevision({ ...decision, title: 'Before' }) },
    ] })
    expect(mixed.currentApprovals.map(({ id }) => id)).toEqual(['ship', 'other-user', 'different-order', 'general-review'])
    expect(mixed.approvals.find(({ id }) => id === 'prior-revision')?.freshness).toBe('STALE')
  })

})
