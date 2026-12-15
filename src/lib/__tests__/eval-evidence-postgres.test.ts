import { createHash, randomUUID } from 'node:crypto'
import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'
import { verifyReleaseDossier } from '@/lib/eval-dossier'
import { approvalFreshness, evaluateDecisionReview } from '@/lib/approval-revision'
import candidate from '../../../benchmarks/ai-release-review/candidate.json'
import baseline from '../../../benchmarks/ai-release-review/baseline.json'

const state = vi.hoisted(() => ({ db: null as unknown as PrismaClient, auth: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.db } }))
vi.mock('@/auth', () => ({ auth: state.auth }))

import { POST } from '@/app/api/decisions/[id]/eval-evidence/route'
import { POST as approve } from '@/app/api/decisions/[id]/approvals/route'
import { GET } from '@/app/api/decisions/[id]/eval-evidence/[evidenceId]/route'
import { GET as downloadDossier } from '@/app/api/decisions/[id]/release-dossier/[approvalId]/route'

const url = process.env.TARKA_TEST_DATABASE_URL
const raw = JSON.stringify(baseline, null, 2) + '\n'
const compact = JSON.stringify(baseline)

describe.skipIf(!url)('eval imports on disposable PostgreSQL', () => {
  let db: PrismaClient

  beforeAll(() => {
    const target = new URL(url!)
    if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
      !['postgresql:', 'postgres:'].includes(target.protocol) ||
      target.searchParams.has('host') || !/^\/(?:test|[\w-]+_test)$/.test(target.pathname)) {
      throw new Error('TARKA_TEST_DATABASE_URL must point to a disposable local PostgreSQL database')
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url! }) })
    state.db = db
  })

  afterAll(async () => db?.$disconnect())

  it('attaches one evidence item under concurrent retries and invalidates prior sign-off', async () => {
    const user = await db.user.create({ data: { email: randomUUID() + '@example.test' } })
    const workspace = await db.workspace.create({ data: {
      name: 'Disposable eval evidence', creatorId: user.id,
      memberships: { create: { userId: user.id, role: 'OWNER' } },
    } })
    state.auth.mockResolvedValue({ user })
    try {
      const decision = await db.decision.create({
        data: { workspaceId: workspace.id, title: 'Test release', createdById: user.id },
        include: { approvals: true, evidence: true },
      })
      const previous = evaluateDecisionReview(decision).revision
      await db.approval.create({ data: {
        decisionId: decision.id, actorId: user.id, status: 'APPROVED', contentHash: previous,
      } })
      const upload = (body: string) => POST(new Request('http://localhost/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      }), { params: Promise.resolve({ id: decision.id }) })
      const results = await Promise.all([upload(raw), upload(compact)])
      expect(results.map((res) => res.status).sort()).toEqual([200, 201])

      const refreshed = await db.decision.findUniqueOrThrow({
        where: { id: decision.id }, include: { approvals: true, evidence: true },
      })
      const current = evaluateDecisionReview(refreshed)
      expect(refreshed.evidence).toHaveLength(1)
      expect(refreshed.approvals).toHaveLength(1)
      expect(approvalFreshness(refreshed.approvals[0].contentHash, current.revision)).toBe('STALE')
      expect(current.currentApprovals).toHaveLength(0)
      expect(refreshed.debtScore).toBe(current.debt.score)
      expect(await db.auditEvent.count({ where: { decisionId: decision.id, action: 'evidence.eval_imported' } })).toBe(1)
      const download = await GET(new Request('http://localhost/download'), {
        params: Promise.resolve({ id: decision.id, evidenceId: refreshed.evidence[0].id }),
      })
      const winningBytes = results[0].status === 201 ? raw : compact
      expect(await download.text()).toBe(winningBytes)
      expect(refreshed.evidence[0].sha256).toBe(createHash('sha256').update(winningBytes).digest('hex'))

      const attachCandidate = await POST(new Request('http://localhost/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(candidate),
      }), { params: Promise.resolve({ id: decision.id }) })
      expect(attachCandidate.status).toBe(201)
      const candidateId = (await attachCandidate.json()).id
      const both = await db.decision.findUniqueOrThrow({
        where: { id: decision.id }, include: { evidence: true },
      })
      const currentRevision = evaluateDecisionReview({ ...both, approvals: [] }).revision
      const hold = (revision: string, baselineId = refreshed.evidence[0].id, status = 'REJECTED') => approve(new Request('http://localhost/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision, status, note: status === 'APPROVED' ? 'Release tradeoff was accepted.' : 'The expired-return case regressed.',
          releaseReview: { baselineId, candidateId },
        }),
      }) as never, { params: Promise.resolve({ id: decision.id }) })
      expect((await hold(current.revision)).status).toBe(409)
      expect((await hold(currentRevision, 'another-decisions-evidence')).status).toBe(400)
      const verdict = await hold(currentRevision)
      expect(verdict.status).toBe(201)
      const recorded = await verdict.json()
      expect(recorded).toMatchObject({ status: 'REJECTED', contentHash: currentRevision, freshness: 'CURRENT' })
      expect(recorded.note).toContain('AI release verdict: HOLD')
      expect(recorded.note).toContain('Candidate revision: v2')
      expect(recorded.note).toContain(refreshed.evidence[0].sha256)
      expect(recorded.note).toContain('The expired-return case regressed.')
      expect((await db.decision.findUniqueOrThrow({ where: { id: decision.id } })).status).toBe('DRAFT')
      const beforeReupload = await db.decision.findUniqueOrThrow({ where: { id: decision.id } })
      const duplicate = await upload(winningBytes === raw ? compact : raw)
      expect(duplicate.status).toBe(200)
      expect(await duplicate.json()).toMatchObject({ id: refreshed.evidence[0].id, alreadyAttached: true })
      const afterReupload = await db.decision.findUniqueOrThrow({
        where: { id: decision.id }, include: { approvals: true, evidence: true },
      })
      expect(afterReupload.evidence).toHaveLength(2)
      expect(afterReupload.updatedAt).toEqual(beforeReupload.updatedAt)
      expect(evaluateDecisionReview(afterReupload).currentApprovals).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: recorded.id })])
      )
      expect(await db.auditEvent.count({ where: { decisionId: decision.id, action: 'evidence.eval_imported' } })).toBe(2)
      const dossier = () => downloadDossier(new Request('http://localhost/dossier'), {
        params: Promise.resolve({ id: decision.id, approvalId: recorded.id }),
      })
      const downloaded = await dossier()
      expect(downloaded.status).toBe(200)
      expect(verifyReleaseDossier(await downloaded.json())).toMatchObject({
        verdict: 'HOLD', currentAtExport: true, counts: { regression: 1 },
      })
      const secondVerdict = await hold(currentRevision, refreshed.evidence[0].id, 'APPROVED')
      expect(secondVerdict.status).toBe(201)
      const ship = await secondVerdict.json()
      const withBothVerdicts = await db.decision.findUniqueOrThrow({
        where: { id: decision.id }, include: { evidence: true, approvals: true },
      })
      const review = evaluateDecisionReview(withBothVerdicts)
      expect(review.approvals.find(({ id }) => id === recorded.id)?.freshness).toBe('SUPERSEDED')
      expect(review.currentApprovals.map(({ id }) => id)).toEqual([ship.id])
      expect(withBothVerdicts.debtScore).toBe(review.debt.score)
      expect(verifyReleaseDossier(await (await dossier()).json())).toMatchObject({
        verdict: 'HOLD', currentAtExport: false, supersededAtExport: true,
      })
      await db.decision.update({ where: { id: decision.id }, data: { title: 'Revised release plan' } })
      expect(verifyReleaseDossier(await (await dossier()).json())).toMatchObject({ currentAtExport: false })
      state.auth.mockResolvedValueOnce(null)
      expect((await dossier()).status).toBe(401)
    } finally {
      await db.workspace.delete({ where: { id: workspace.id } })
      await db.user.delete({ where: { id: user.id } })
    }
  })
})
