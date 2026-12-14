import { beforeEach, describe, expect, it, vi } from 'vitest'
import { approvalRevision } from '@/lib/approval-revision'

const { prismaMock, authMock } = vi.hoisted(() => ({
  prismaMock: {
    decision: { findUnique: vi.fn(), update: vi.fn() },
    approval: { create: vi.fn() },
    report: { aggregate: vi.fn(), create: vi.fn() },
  },
  authMock: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }))
vi.mock('@/auth', () => ({ auth: authMock }))

import { POST as recordApproval } from '@/app/api/decisions/[id]/approvals/route'
import { POST as generateReport } from '@/app/api/decisions/[id]/reports/route'

const baseDecision = {
  id: 'd1',
  workspaceId: 'w1',
  title: 'Proceed with Kestrel',
  summary: 'Context for the decision.',
  status: 'IN_REVIEW',
  impact: 'HIGH',
  ownerId: 'u1',
  createdAt: new Date('2026-10-01T09:00:00.000Z'),
  updatedAt: new Date('2026-10-02T09:00:00.000Z'),
  workspace: { name: 'Project Kestrel', memberships: [{ role: 'REVIEWER' }] },
  owner: { name: 'Asha Rao', email: 'asha@example.com' },
  evidence: [
    {
      id: 'e1',
      snapshotId: null,
      kind: 'CODE',
      source: 'src/auth/session.ts:42',
      commit: 'abc123',
      quote: 'Sessions are validated on every request.',
      sha256: 'a'.repeat(64),
      status: 'VERIFIED',
      confidence: 'HIGH',
      createdAt: new Date('2026-10-02T08:00:00.000Z'),
    },
  ],
  approvals: [],
}

function postApproval(decisionId: string, body: unknown) {
  return recordApproval(
    new Request(`http://localhost/api/decisions/${decisionId}/approvals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ id: decisionId }) }
  )
}

function postReport(decisionId: string) {
  return generateReport(
    new Request(`http://localhost/api/decisions/${decisionId}/reports`, {
      method: 'POST',
    }) as never,
    { params: Promise.resolve({ id: decisionId }) }
  )
}

describe('POST /api/decisions/[id]/approvals', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authMock.mockResolvedValue({ user: { id: 'u1' } })
    prismaMock.decision.findUnique.mockResolvedValue(baseDecision)
    prismaMock.decision.update.mockResolvedValue({ id: 'd1' })
    prismaMock.approval.create.mockResolvedValue({
      id: 'a1',
      role: 'REVIEWER',
      status: 'APPROVED',
      note: 'Evidence is sufficient.',
      contentHash: approvalRevision(baseDecision),
      createdAt: new Date('2026-10-03T09:00:00.000Z'),
      decidedAt: new Date('2026-10-03T09:00:00.000Z'),
      actor: { name: 'Reviewer', email: 'reviewer@example.com' },
    })
  })

  it('records an approval with a snapshot hash', async () => {
    const res = await postApproval('d1', {
      status: 'APPROVED',
      note: 'Evidence is sufficient.',
      revision: approvalRevision(baseDecision),
    })

    expect(res.status).toBe(201)
    const data = prismaMock.approval.create.mock.calls[0][0].data
    expect(data).toMatchObject({
      decisionId: 'd1',
      actorId: 'u1',
      role: 'REVIEWER',
      status: 'APPROVED',
      note: 'Evidence is sufficient.',
    })
    expect(data.contentHash).toBe(approvalRevision(baseDecision))
    expect((await res.json()).freshness).toBe('CURRENT')
    expect(data.decidedAt).toBeInstanceOf(Date)
  })

  it('requires the revision actually reviewed and rejects a material edit after page load', async () => {
    const missing = await postApproval('d1', { status: 'APPROVED' })
    expect(missing.status).toBe(400)

    prismaMock.decision.findUnique.mockResolvedValue({ ...baseDecision, summary: 'A different choice' })
    const outdated = await postApproval('d1', { status: 'APPROVED', revision: approvalRevision(baseDecision) })
    expect(outdated.status).toBe(409)
    expect(prismaMock.approval.create).not.toHaveBeenCalled()
  })

  it('blocks viewers from recording approvals', async () => {
    prismaMock.decision.findUnique.mockResolvedValue({
      ...baseDecision,
      workspace: { name: 'Project Kestrel', memberships: [{ role: 'VIEWER' }] },
    })

    const res = await postApproval('d1', { status: 'APPROVED' })

    expect(res.status).toBe(403)
    expect(prismaMock.approval.create).not.toHaveBeenCalled()
  })

  it('rejects an unknown approval state', async () => {
    const res = await postApproval('d1', { status: 'SIGNED' })

    expect(res.status).toBe(400)
    expect(prismaMock.approval.create).not.toHaveBeenCalled()
  })
})

describe('POST /api/decisions/[id]/reports', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authMock.mockResolvedValue({ user: { id: 'u1' } })
    prismaMock.decision.findUnique.mockResolvedValue(baseDecision)
    prismaMock.report.aggregate.mockResolvedValue({ _max: { version: 0 } })
    prismaMock.report.create.mockResolvedValue({
      id: 'r1',
      version: 1,
      status: 'DRAFT',
      content: 'report',
      contentHash: 'c'.repeat(64),
      createdAt: new Date('2026-10-04T09:00:00.000Z'),
      publishedAt: null,
    })
  })

  it('generates the first report from the decision evidence', async () => {
    const res = await postReport('d1')

    expect(res.status).toBe(201)
    const data = prismaMock.report.create.mock.calls[0][0].data
    expect(data.decisionId).toBe('d1')
    expect(data.version).toBe(1)
    expect(data.content).toContain('# Decision Evidence Report — Proceed with Kestrel')
    expect(data.content).toContain('src/auth/session.ts:42')
    expect(data.contentHash).toMatch(/^[a-f0-9]{64}$/)
  })

  it('allocates a fresh report version after a concurrent insert wins', async () => {
    prismaMock.report.aggregate
      .mockResolvedValueOnce({ _max: { version: null } })
      .mockResolvedValueOnce({ _max: { version: 1 } })
    prismaMock.report.create
      .mockRejectedValueOnce(Object.assign(new Error('Unique version'), { code: 'P2002' }))
      .mockResolvedValueOnce({ id: 'second', version: 2 })

    const res = await postReport('d1')

    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ id: 'second', version: 2 })
    expect(prismaMock.report.create.mock.calls.map(([input]) => input.data.version)).toEqual([1, 2])
  })

  it('returns a retryable conflict if report version contention persists', async () => {
    prismaMock.report.create.mockRejectedValue(
      Object.assign(new Error('Unique version'), { code: 'P2002' })
    )

    const res = await postReport('d1')

    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'VERSION_CONFLICT', error: expect.stringContaining('Try again') })
    expect(prismaMock.report.create).toHaveBeenCalledTimes(3)
  })

  it('keeps stale approval history in new reports without lending it current coverage', async () => {
    prismaMock.decision.findUnique.mockResolvedValue({
      ...baseDecision,
      summary: 'A different choice',
      approvals: [{
        role: 'REVIEWER', status: 'APPROVED', createdAt: new Date(),
        contentHash: approvalRevision(baseDecision),
      }],
    })
    const res = await postReport('d1')

    expect(res.status).toBe(201)
    const content = prismaMock.report.create.mock.calls[0][0].data.content
    expect(content).toContain('Coverage: Stale (decision or evidence changed)')
    expect(content).toContain('No review on the current revision (+20)')
  })

  it('refuses a report without evidence', async () => {
    prismaMock.decision.findUnique.mockResolvedValue({ ...baseDecision, evidence: [] })

    const res = await postReport('d1')

    expect(res.status).toBe(400)
    expect(prismaMock.report.create).not.toHaveBeenCalled()
  })

  it('blocks viewers from generating reports', async () => {
    prismaMock.decision.findUnique.mockResolvedValue({
      ...baseDecision,
      workspace: { name: 'Project Kestrel', memberships: [{ role: 'VIEWER' }] },
    })

    const res = await postReport('d1')

    expect(res.status).toBe(403)
    expect(prismaMock.report.create).not.toHaveBeenCalled()
  })
})
