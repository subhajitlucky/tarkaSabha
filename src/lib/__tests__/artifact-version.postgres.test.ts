import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'
import { POST as generateReport } from '@/app/api/decisions/[id]/reports/route'
import { POST as generateDossier } from '@/app/api/workspaces/[id]/dossiers/route'

const { route } = vi.hoisted(() => ({
  route: { prisma: {} as object, userId: '' },
}))

vi.mock('@/auth', () => ({
  auth: async () => ({ user: { id: route.userId, name: 'Regression reviewer' } }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: new Proxy({}, { get: (_, key) => Reflect.get(route.prisma, key) }),
}))

// Opt in only after applying migrations to a disposable local PostgreSQL DB.
const connectionString = process.env.TARKA_TEST_DATABASE_URL

describe.skipIf(!connectionString)('report and dossier version concurrency (PostgreSQL)', () => {
  let client: PrismaClient | undefined
  let workspaceId: string | undefined
  let decisionId: string
  let collision: {
    model: 'Report' | 'WorkspaceDossier'
    arrivals: number
    wait: Promise<void>
    release: () => void
  } | null = null

  async function pauseFirstTwoReads(model: 'Report' | 'WorkspaceDossier') {
    if (!collision || collision.model !== model || collision.arrivals >= 2) return
    const gate = collision
    gate.arrivals++
    if (gate.arrivals === 2) gate.release()
    await gate.wait
  }

  function forceCollision(model: 'Report' | 'WorkspaceDossier') {
    let release = () => {}
    const wait = new Promise<void>((resolve) => { release = resolve })
    collision = { model, arrivals: 0, wait, release }
  }

  beforeAll(() => {
    const url = new URL(connectionString!)
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/[a-zA-Z0-9_]+_test$/.test(url.pathname)
    ) {
      throw new Error('TARKA_TEST_DATABASE_URL must point to a disposable local database ending in _test')
    }

    client = new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
    route.prisma = client.$extends({
      query: {
        report: {
          async aggregate({ args, query }) {
            const result = await query(args)
            await pauseFirstTwoReads('Report')
            return result
          },
        },
        workspaceDossier: {
          async aggregate({ args, query }) {
            const result = await query(args)
            await pauseFirstTwoReads('WorkspaceDossier')
            return result
          },
        },
      },
    })
  })

  beforeEach(async () => {
    const user = await client!.user.create({ data: { name: 'Regression reviewer' } })
    route.userId = user.id
    const workspace = await client!.workspace.create({
      data: {
        name: 'Version race regression',
        creatorId: user.id,
        memberships: { create: { userId: user.id, role: 'OWNER' } },
      },
    })
    workspaceId = workspace.id
    const decision = await client!.decision.create({
      data: {
        workspaceId,
        title: 'Test concurrent generation',
        createdById: user.id,
        evidence: { create: { source: 'sample.md', quote: 'The fixture is backed by evidence.' } },
      },
    })
    decisionId = decision.id
  })

  afterEach(async () => {
    collision?.release()
    collision = null
    if (workspaceId) await client!.workspace.delete({ where: { id: workspaceId } })
    if (route.userId) await client!.user.delete({ where: { id: route.userId } })
    workspaceId = undefined
    route.userId = ''
  })

  afterAll(async () => {
    await client?.$disconnect()
  })

  it('saves two distinct report versions after both requests read the same maximum', async () => {
    forceCollision('Report')
    const request = () => generateReport(
      new Request(`http://localhost/api/decisions/${decisionId}/reports`, { method: 'POST' }) as never,
      { params: Promise.resolve({ id: decisionId }) }
    )

    const responses = await Promise.all([request(), request()])
    expect(collision?.arrivals).toBe(2)
    expect(responses.map(({ status }) => status)).toEqual([201, 201])
    const rows = await client!.report.findMany({
      where: { decisionId }, orderBy: { version: 'asc' }, select: { version: true },
    })
    expect(rows.map(({ version }) => version)).toEqual([1, 2])
  })

  it('saves two distinct dossier versions after both requests read the same maximum', async () => {
    forceCollision('WorkspaceDossier')
    const id = workspaceId!
    const request = () => generateDossier(
      new Request(`http://localhost/api/workspaces/${id}/dossiers`, { method: 'POST' }) as never,
      { params: Promise.resolve({ id }) }
    )

    const responses = await Promise.all([request(), request()])
    expect(collision?.arrivals).toBe(2)
    expect(responses.map(({ status }) => status)).toEqual([201, 201])
    const rows = await client!.workspaceDossier.findMany({
      where: { workspaceId: id }, orderBy: { version: 'asc' }, select: { version: true },
    })
    expect(rows.map(({ version }) => version)).toEqual([1, 2])
  })
})
