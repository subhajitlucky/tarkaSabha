import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { getDecisionMembership } from '@/lib/workspaces'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; evidenceId: string }> }) {
  const { id, evidenceId } = await params
  const actorId = (await auth())?.user?.id
  if (!actorId) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const membership = await getDecisionMembership(id, actorId)
  if (!membership) return Response.json({ error: 'Decision not found' }, { status: 404 })
  const file = await prisma.evalEvidenceReport.findFirst({
    where: { evidenceId, evidence: { decisionId: id } },
    select: { original: true },
  })
  if (!file) return Response.json({ error: 'Eval report not found' }, { status: 404 })
  return new Response(new Uint8Array(file.original), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="eval-report.json"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
