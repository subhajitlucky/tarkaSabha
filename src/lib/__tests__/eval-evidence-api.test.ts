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
  legacy: vi.fn(),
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
  prisma: { $transaction: mocks.transaction, evidence: { findUnique: mocks.dedupe, findMany: mocks.legacy }, evalEvidenceReport: { findFirst: mocks.download } },
}))

import { POST } from '@/app/api/decisions/[id]/eval-evidence/route'
import { parseEvalReport } from '@/lib/eval-report'
import { evalReportIdentity } from '@/lib/eval-report-identity'
import { GET } from '@/app/api/decisions/[id]/eval-evidence/[evidenceId]/route'

const json = JSON.stringify(baseline, null, 2) + '\n'
const id = 'decision-a'
const hash = createHash('sha256').update(json).digest('hex')
const reordered = JSON.stringify({
  cases: baseline.cases.map(({ outcome, id }) => ({ outcome, id })),
  evaluator: baseline.evaluator,
  target: { revision: baseline.target.revision, id: baseline.target.id },
  suite: baseline.suite,
  completedAt: baseline.completedAt,
  runId: baseline.runId,
  schemaVersion: baseline.schemaVersion,
})
function key(body: string) {
  const parsed = parseEvalReport(body)
  if (!parsed.ok) throw new Error('Expected a valid test fixture')
  return evalReportIdentity(parsed.report)
}
const req = (body = json) => new Request('http://localhost/eval-evidence', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
})
const post = (body?: string) => POST(req(body), { params: Promise.resolve({ id }) })
const get = () => GET(new Request('http://localhost/eval-evidence/e1'), { params: Promise.resolve({ id, evidenceId: 'e1' }) })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'member' } })
  mocks.membership.mockResolvedValue({ workspaceId: 'workspace-a', role: 'REVIEWER' })
  mocks.legacy.mockResolvedValue([])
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
        decisionId: id, kind: 'TEST', sha256: hash, evalReportKey: key(json), status: 'OPEN', confidence: 'LOW',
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
    mocks.dedupe.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'e1' })
    const result = await post()
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ id: 'e1', alreadyAttached: true })
    expect(mocks.dedupe).toHaveBeenCalledWith(expect.objectContaining({
      where: { decisionId_evalReportKey: { decisionId: id, evalReportKey: key(json) } },
    }))
    expect(mocks.debt).not.toHaveBeenCalled()
    expect(mocks.audit).not.toHaveBeenCalled()
  })

  it('matches reformatted object keys and whitespace, while distinguishing changed content with the same runId', async () => {
    expect(key(reordered)).toBe(key(json))
    const altered = JSON.stringify({
      ...baseline,
      cases: baseline.cases.map((entry, i) => i === 0 ? { ...entry, outcome: 'error' } : entry),
    })
    expect(key(altered)).not.toBe(key(json))

    mocks.dedupe.mockResolvedValueOnce({ id: 'first-upload' })
    const duplicate = await post(reordered)
    expect(duplicate.status).toBe(200)
    expect(await duplicate.json()).toEqual({ id: 'first-upload', alreadyAttached: true })
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.debt).not.toHaveBeenCalled()
    expect(mocks.audit).not.toHaveBeenCalled()

    const different = await post(altered)
    expect(different.status).toBe(201)
    expect(mocks.create.mock.calls.at(-1)?.[0].data.evalReportKey).toBe(key(altered))
  })

  it('returns a preexisting byte-keyed upload without rewriting its history', async () => {
    mocks.legacy.mockResolvedValueOnce([
      { id: 'legacy-id', evalReport: { original: Buffer.from(json) } },
    ])
    const result = await post(reordered)
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ id: 'legacy-id', alreadyAttached: true })
    expect(mocks.legacy).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ decisionId: id }),
    }))
    expect(mocks.transaction).not.toHaveBeenCalled()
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
