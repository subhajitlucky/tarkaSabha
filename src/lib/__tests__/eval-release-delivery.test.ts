import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import suiteData from '../../../benchmarks/ai-release-review/refund-suite.json'
import baselineData from '../../../benchmarks/ai-release-review/replay-v1.json'
import candidateData from '../../../benchmarks/ai-release-review/replay-v2.json'
import { verifyReleaseDossier } from '../eval-dossier'
import { evaluateReleaseGates } from '../eval-gates'
import { githubEvidenceSummary } from '../eval-github'
import { readReplay, runEval } from '../eval-runner'
import { decodeEvalSuite } from '../eval-suite'
import { readWatchState, updateWatchState, watchKey } from '../eval-watch'

const suite = decodeEvalSuite(suiteData)
const policy = { schemaVersion: 1 as const, maxRegressions: 0, minCandidatePassPercent: 100 }
const sha = '7'.repeat(40)

async function pair() {
  const baseline = readReplay(baselineData, suite)
  const candidate = readReplay({ ...candidateData, target: { ...candidateData.target, revision: sha } }, suite)
  const left = await runEval(suite, baseline.target, baseline.respond, 'before')
  const right = await runEval(suite, candidate.target, candidate.respond, 'after')
  const gate = evaluateReleaseGates(suite, left, right, policy)
  const healthy = evaluateReleaseGates(suite, left, left, policy)
  if (!gate.ok || !healthy.ok) throw new Error('Invalid test reports')
  return { left, right, gate, healthy }
}

describe('GitHub evidence summary', () => {
  it('links the exact checked-out commit and names a blocked gate', async () => {
    const { left, right, gate } = await pair()
    const summary = githubEvidenceSummary('owner/repo', sha, '123', left, right, gate)
    expect(summary).toContain('AI release evidence · BLOCK')
    expect(summary).toContain('https://github.com/owner/repo/commit/' + sha)
    expect(summary).toContain('https://github.com/owner/repo/actions/runs/123')
    expect(() => githubEvidenceSummary('owner/repo', '8'.repeat(40), '123', left, right, gate)).toThrow('revision')
    expect(() => githubEvidenceSummary('xx/../../../evil', sha, '123', left, right, gate)).toThrow('GitHub')
  })
})

describe('portable dossiers', () => {
  it('checks exact report bytes and labels an older review as stale at export', async () => {
    const { left, right } = await pair()
    const baseline = Buffer.from(JSON.stringify(left))
    const candidate = Buffer.from(JSON.stringify(right))
    const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
    const dossier = {
      schemaVersion: 1, decisionId: 'd1', approvalId: 'a1',
      reviewedRevision: 'review-v1:' + 'b'.repeat(64),
      revisionAtExport: 'review-v1:' + 'a'.repeat(64),
      review: {
        verdict: 'HOLD', reason: 'Critical refund failure.',
        baseline: { id: 'e1', sha256: digest(baseline) },
        candidate: { id: 'e2', sha256: digest(candidate) },
      },
      attachments: { baselineBase64: baseline.toString('base64'), candidateBase64: candidate.toString('base64') },
    }
    expect(verifyReleaseDossier(dossier)).toMatchObject({ verdict: 'HOLD', currentAtExport: false, counts: { regression: 1 } })
    expect(() => verifyReleaseDossier({
      ...dossier, attachments: { ...dossier.attachments, candidateBase64: baseline.toString('base64') },
    })).toThrow('digest')
  })
})

describe('scheduled recheck state', () => {
  it('alerts only on new blockers and reopens a recovered regression', async () => {
    const { left, right, gate, healthy } = await pair()
    const key = watchKey(left, policy)
    const once = updateWatchState(key, null, gate, right.cases)
    expect(once.newProblems).toContain('critical-cases:expired-return')
    const unchanged = updateWatchState(key, readWatchState(once.state), gate, right.cases)
    expect(unchanged.newProblems).toEqual([])
    const recovered = updateWatchState(key, unchanged.state, healthy, left.cases)
    expect(recovered.recovered).toContain('critical-cases:expired-return')
    expect(updateWatchState(key, recovered.state, gate, right.cases).newProblems).toContain('critical-cases:expired-return')
  })
})
