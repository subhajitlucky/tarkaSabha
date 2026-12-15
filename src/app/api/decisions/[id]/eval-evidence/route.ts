import { createHash } from 'node:crypto'
import { auth } from '@/auth'
import { EVAL_REPORT_MAX_BYTES, parseEvalReport } from '@/lib/eval-report'
import { prisma } from '@/lib/prisma'
import { recalculateDecisionDebt } from '@/lib/decision-debt-server'
import { canEditDecisions, getDecisionMembership } from '@/lib/workspaces'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const actorId = (await auth())?.user?.id
  if (!actorId) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const membership = await getDecisionMembership(id, actorId)
  if (!membership) return Response.json({ error: 'Decision not found' }, { status: 404 })
  if (!canEditDecisions(membership.role)) {
    return Response.json({ error: 'Viewers cannot add eval evidence.' }, { status: 403 })
  }
  const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    return Response.json({ error: 'Upload a JSON eval report.' }, { status: 415 })
  }

  const reader = request.body?.getReader()
  if (!reader) return Response.json({ error: 'Report is required.' }, { status: 400 })
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > EVAL_REPORT_MAX_BYTES) {
        void reader.cancel().catch(() => {})
        return Response.json({ error: 'Report exceeds 1 MiB.' }, { status: 413 })
      }
      if (value.byteLength > 0) chunks.push(value)
    }
  } catch {
    return Response.json({ error: 'Could not read the report.' }, { status: 400 })
  } finally {
    reader.releaseLock()
  }
  const bytes = Buffer.concat(chunks, length)
  let json: string
  try {
    json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return Response.json({ error: 'Report must be UTF-8.' }, { status: 400 })
  }

  const parsed = parseEvalReport(json)
  if (!parsed.ok) return Response.json({ error: 'Invalid eval report.', issues: parsed.issues }, { status: 422 })
  const { report, counts } = parsed
  const digest = createHash('sha256').update(bytes).digest('hex')
  const summary = [
    `Target: ${report.target.id}@${report.target.revision}`,
    `Suite: ${report.suite.id}@${report.suite.revision}`,
    `Run: ${report.runId} · ${report.completedAt}`,
    `Evaluator: ${report.evaluator.name}@${report.evaluator.version}`,
    `Reported outcomes: ${counts.pass} pass · ${counts.fail} fail · ${counts.skip} skip · ${counts.error} error.`,
    'Uploaded results; not independently verified.',
  ].join('\n')

  try {
    const evidence = await prisma.$transaction(async (tx) => {
      const row = await tx.evidence.create({
        data: {
          decisionId: id,
          kind: 'TEST',
          source: 'Eval report',
          quote: summary,
          sha256: digest,
          evalReportKey: digest,
          status: 'OPEN',
          confidence: 'LOW',
          evalReport: { create: { original: bytes } },
        },
        select: { id: true },
      })
      await recalculateDecisionDebt(id, tx)
      await tx.auditEvent.create({
        data: {
          workspaceId: membership.workspaceId,
          actorId,
          decisionId: id,
          action: 'evidence.eval_imported',
          entityType: 'Evidence',
          entityId: row.id,
          summary: 'Attached an unverified eval report.',
          metadata: { sha256: digest },
        },
      })
      return row
    })
    return Response.json(evidence, { status: 201 })
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
      const existing = await prisma.evidence.findUnique({
        where: { decisionId_evalReportKey: { decisionId: id, evalReportKey: digest } },
        select: { id: true },
      })
      if (existing) return Response.json({ ...existing, alreadyAttached: true })
    }
    console.error('Failed to attach eval report.')
    return Response.json({ error: 'Failed to attach eval report.' }, { status: 500 })
  }
}
