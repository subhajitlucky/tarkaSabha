import { randomUUID } from 'node:crypto'
import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'
import { PATCH as reviewCandidate } from '@/app/api/decision-candidates/[id]/route'

const state = vi.hoisted(() => ({
  prisma: null as unknown as PrismaClient,
  auth: vi.fn(),
}))
vi.mock('@/lib/prisma', () => ({ get prisma() { return state.prisma } }))
vi.mock('@/auth', () => ({ auth: state.auth }))

// Opt in only with a migrated local, disposable PostgreSQL instance.
const url = process.env.TARKA_TEST_DATABASE_URL

describe.skipIf(!url)('candidate review against PostgreSQL', () => {
  let db: PrismaClient
  let actorId: string
  let reviewerId: string
  let workspaceId: string
  let candidateId: string
  let gate: (() => Promise<void>) | undefined
  let rejectAfterEvidenceInsert = false

  beforeAll(() => {
    const target = new URL(url!)
    if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
      !['postgresql:', 'postgres:'].includes(target.protocol) ||
      target.searchParams.has('host') ||
      !/^\/(?:test|[\w-]+_test)$/.test(target.pathname)) {
      throw new Error('TARKA_TEST_DATABASE_URL must point to disposable local PostgreSQL')
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url! }) })
    // Keep real database writes and transactions. The hooks only coordinate
    // the concurrent reads and can simulate an exception after an insert.
    state.prisma = db.$extends({
      query: {
        decisionCandidate: {
          async findUnique({ args, query }) {
            const result = await query(args)
            await gate?.()
            return result
          },
        },
        evidence: {
          async createMany({ args, query }) {
            const result = await query(args)
            if (rejectAfterEvidenceInsert) throw new Error('Injected post-insert failure')
            return result
          },
        },
      },
    }) as unknown as PrismaClient
  })

  afterAll(async () => db?.$disconnect())

  beforeEach(async () => {
    const actor = await db.user.create({ data: { email: `${randomUUID()}@example.test` } })
    actorId = actor.id
    const reviewer = await db.user.create({ data: { email: `${randomUUID()}@example.test` } })
    reviewerId = reviewer.id
    const workspace = await db.workspace.create({
      data: {
        name: 'Test candidate review',
        creatorId: actorId,
        memberships: { create: [
          { userId: actorId, role: 'OWNER' },
          { userId: reviewerId, role: 'REVIEWER' },
        ] },
      },
    })
    workspaceId = workspace.id
    const source = await db.workspaceSource.create({
      data: {
        workspaceId,
        createdById: actorId,
        owner: 'example',
        name: 'repo',
        repoUrl: 'https://example.test/repo',
        ref: 'main',
      },
    })
    const snapshot = await db.sourceSnapshot.create({
      data: { sourceId: source.id, kind: 'FILE', path: 'notes.md', url: 'https://example.test/notes' },
    })
    const candidate = await db.decisionCandidate.create({
      data: {
        workspaceId,
        sourceId: source.id,
        createdById: actorId,
        title: 'A real review candidate',
        evidence: { create: { snapshotId: snapshot.id, quote: 'Supporting evidence' } },
      },
    })
    candidateId = candidate.id
    state.auth.mockReset().mockResolvedValue({ user: { id: actorId } })
  })

  afterEach(async () => {
    gate = undefined
    rejectAfterEvidenceInsert = false
    if (workspaceId) await db.workspace.deleteMany({ where: { id: workspaceId } })
    const ids = [actorId, reviewerId].filter(Boolean)
    if (ids.length) await db.user.deleteMany({ where: { id: { in: ids } } })
  })

  function review(status: 'CONFIRMED' | 'REJECTED') {
    return reviewCandidate(
      new Request(`http://localhost/api/decision-candidates/${candidateId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }) as never,
      { params: Promise.resolve({ id: candidateId }) }
    )
  }

  function waitForBothReads() {
    let release: () => void
    const ready = new Promise<void>((resolve) => { release = resolve })
    let arrived = 0
    gate = async () => {
      arrived += 1
      if (arrived === 2) release()
      await ready
    }
  }

  it.each(['CONFIRMED', 'REJECTED'] as const)(
    'has one durable outcome when a confirmation races %s',
    async (other) => {
      waitForBothReads()
      state.auth.mockResolvedValueOnce({ user: { id: reviewerId } })
      const results = await Promise.all([review('CONFIRMED'), review(other)])
      expect(results.map((res) => res.status).sort()).toEqual([200, 409])
      const winningStatus = results[0].status === 200 ? 'CONFIRMED' : other
      const saved = await db.decisionCandidate.findUniqueOrThrow({ where: { id: candidateId } })
      expect(saved.status).toBe(winningStatus)
      const decisions = await db.decision.findMany({ where: { workspaceId }, include: { evidence: true } })
      if (winningStatus === 'CONFIRMED') {
        expect(decisions).toHaveLength(1)
        expect(decisions[0].id).toBe(saved.decisionId)
        expect(decisions[0].evidence).toHaveLength(1)
      } else {
        expect(decisions).toHaveLength(0)
        expect(saved.decisionId).toBeNull()
      }
      expect(await db.auditEvent.count({ where: { workspaceId } })).toBe(1)
    }
  )

  it('rolls back the claim, decision and evidence after a failed write', async () => {
    rejectAfterEvidenceInsert = true
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = await review('CONFIRMED')
      expect(res.status).toBe(500)
      expect(await db.decisionCandidate.findUniqueOrThrow({ where: { id: candidateId } }))
        .toMatchObject({ status: 'PENDING', decisionId: null })
      expect(await db.decision.count({ where: { workspaceId } })).toBe(0)
      expect(await db.evidence.count({ where: { decision: { workspaceId } } })).toBe(0)
      expect(await db.auditEvent.count({ where: { workspaceId } })).toBe(0)
      rejectAfterEvidenceInsert = false
      expect((await review('CONFIRMED')).status).toBe(200)
    } finally {
      errorLog.mockRestore()
    }
  })
})
