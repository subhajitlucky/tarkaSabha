import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import baseline from '../../../benchmarks/ai-release-review/baseline.json'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  membership: vi.fn(),
  create: vi.fn(),
  audit: vi.fn(),
  transaction: vi.fn(),
  dedupe: vi.fn(),
  download: vi.fn(),
  debt: vi.fn(),
}))
vi.mock('@/auth', () => ({ auth: mocks.auth }))
vi.mock('@/lib/workspaces', () => ({
  getDecisionMembership: mocks.membership,
  canEditDecisions: (role: string) => role === 'REVIEWER',
}))
vi.mock('@/lib/decision-debt-server', () => ({ recalculateDecisionDebt: mocks.debt }))
vi.mock('@/lib/prisma', () => ({
  prisma: { $transaction: mocks.transaction, evidence: { findUnique: mocks.dedupe }, evalEvidenceReport: { findFirst: mocks.download } },
}))

import { POST } from '@/app/api/decisions/[id]/eval-evidence/route'
import { GET } from '@/app/api/decisions/[id]/eval-evidence/[evidenceId]/route'

const json = JSON.stringify(baseline, null, 2) + '\n'
const id = 'decision-a'
const hash = createHash('sha256').update(json).digest('hex')
const req = (body = json) => new Request('http://localhost/eval-evidence', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
})
const post = (body?: string) => POST(req(body), { params: Promise.resolve({ id }) })
const get = () => GET(new Request('http://localhost/eval-evidence/e1'), { params: Promise.resolve({ id, evidenceId: 'e1' }) })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'member' } })
  mocks.membership.mockResolvedValue({ workspaceId: 'workspace-a', role: 'REVIEWER' })
  mocks.create.mockResolvedValue({ id: 'e1' })
  mocks.transaction.mockImplementation((fn) => fn({ evidence: { create: mocks.create }, auditEvent: { create: mocks.audit } }))
})

describe('eval-evidence endpoints', () => {
  it('records exact bytes, their digest, and an unverified evidence summary with the audit in one transaction', async () => {
    const result = await post()
    expect(result.status).toBe(201)
    expect(await result.json()).toEqual({ id: 'e1' })
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        decisionId: id, kind: 'TEST', sha256: hash, evalReportKey: hash, status: 'OPEN', confidence: 'LOW',
        quote: expect.stringContaining('3 pass · 0 fail · 1 skip · 0 error'),
        evalReport: { create: { original: Buffer.from(json) } },
      }),
    }))
    expect(mocks.audit).toHaveBeenCalled()
    expect(mocks.debt).toHaveBeenCalledWith(id, expect.objectContaining({ evidence: expect.any(Object) }))
  })

  it('blocks unauthenticated, cross-workspace and viewer uploads before any write', async () => {
    mocks.auth.mockResolvedValueOnce(null)
    expect((await post()).status).toBe(401)
    mocks.membership.mockResolvedValueOnce(null)
    expect((await post()).status).toBe(404)
    mocks.membership.mockResolvedValueOnce({ role: 'VIEWER' })
    expect((await post()).status).toBe(403)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('rejects invalid and oversized bodies before any write', async () => {
    expect((await post('not JSON')).status).toBe(422)
    expect((await post('a'.repeat(1024 * 1024 + 1))).status).toBe(413)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('returns a no-op for a duplicate upload without recalculating or adding an audit event', async () => {
    mocks.create.mockRejectedValueOnce({ code: 'P2002' })
    mocks.dedupe.mockResolvedValueOnce({ id: 'e1' })
    const result = await post()
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ id: 'e1', alreadyAttached: true })
    expect(mocks.dedupe).toHaveBeenCalledWith(expect.objectContaining({
      where: { decisionId_evalReportKey: { decisionId: id, evalReportKey: hash } },
    }))
    expect(mocks.debt).not.toHaveBeenCalled()
    expect(mocks.audit).not.toHaveBeenCalled()
  })

  it('scopes downloads to the authorized decision and gets the exact original bytes', async () => {
    mocks.membership.mockResolvedValueOnce(null)
    expect((await get()).status).toBe(404)
    expect(mocks.download).not.toHaveBeenCalled()
    mocks.download.mockResolvedValueOnce({ original: Buffer.from(json) })
    const result = await get()
    expect(result.status).toBe(200)
    expect(await result.text()).toBe(json)
    expect(result.headers.get('cache-control')).toBe('private, no-store')
    expect(mocks.download).toHaveBeenCalledWith(expect.objectContaining({
      where: { evidenceId: 'e1', evidence: { decisionId: id } },
    }))
  })
})
