import { describe, expect, it } from 'vitest'
import suiteData from '../../../benchmarks/ai-release-review/refund-suite.json'
import { evaluateReleaseGates, type ReleasePolicy } from '../eval-gates'
import type { EvalReport } from '../eval-report'
import { LITERAL_EVALUATOR } from '../eval-runner'
import { decodeEvalSuite, evalSuiteRevision } from '../eval-suite'
import { readWatchState, updateWatchState, watchKey } from '../eval-watch'

const suite = decodeEvalSuite(suiteData)
const baseline: EvalReport = {
  schemaVersion: 1,
  runId: 'before',
  completedAt: '2026-12-15T00:00:00Z',
  suite: { id: suite.id, revision: evalSuiteRevision(suite) },
  target: { id: 'refunds', revision: 'v1' },
  evaluator: LITERAL_EVALUATOR,
  cases: suite.cases.map(({ id }) => ({ id, outcome: 'pass' })),
}
const watched = 'standard-return'
const problem = 'regressions:' + watched

function observation(policy: ReleasePolicy, outcome: EvalReport['cases'][number]['outcome'] | null, extraFailure = false) {
  const candidate: EvalReport = {
    ...baseline, runId: 'after',
    cases: baseline.cases.flatMap((row) => {
      if (row.id === watched) return outcome ? [{ ...row, outcome }] : []
      return extraFailure && row.id === 'missing-receipt' ? [{ ...row, outcome: 'fail' }] : [row]
    }),
  }
  const gate = evaluateReleaseGates(suite, baseline, candidate, policy)
  if (!gate.ok) throw new Error(gate.reason)
  return { gate, cases: candidate.cases }
}

describe('eval watch recovery', () => {
  it('keeps a failed case open across errors, skips, and missing results until it passes', () => {
    const policy: ReleasePolicy = { schemaVersion: 1, minCandidatePassPercent: 100, maxRegressions: 0 }
    const key = watchKey(baseline, policy)
    const failed = observation(policy, 'fail')
    const initial = updateWatchState(key, null, failed.gate, failed.cases)
    expect(initial.newProblems).toContain(problem)

    let state = initial.state
    for (const outcome of ['error', 'skip', null, 'error'] as const) {
      const inconclusive = observation(policy, outcome)
      const result = updateWatchState(key, readWatchState(state), inconclusive.gate, inconclusive.cases)
      expect(result.state.active).toContain('candidate-coverage:' + watched)
      expect(result.state.active).toContain(problem)
      expect(result.recovered).not.toContain(problem)
      expect(result.newProblems).not.toContain(problem)
      state = result.state
    }

    const passed = observation(policy, 'pass')
    const recovered = updateWatchState(key, state, passed.gate, passed.cases)
    expect(recovered.recovered).toContain(problem)
    expect(recovered.state.active).not.toContain(problem)
    expect(updateWatchState(key, recovered.state, failed.gate, failed.cases).newProblems).toContain(problem)
  })

  it('does not claim recovery when a case still fails but the overall policy now permits the regression count', () => {
    const policy: ReleasePolicy = { schemaVersion: 1, minCandidatePassPercent: 0, maxRegressions: 1 }
    const key = watchKey(baseline, policy)
    const first = observation(policy, 'fail', true)
    const initial = updateWatchState(key, null, first.gate, first.cases)
    expect(initial.newProblems).toContain(problem)

    const withinThreshold = observation(policy, 'fail')
    expect(withinThreshold.gate.passed).toBe(true)
    const stillFailing = updateWatchState(key, initial.state, withinThreshold.gate, withinThreshold.cases)
    expect(stillFailing.state.active).toContain(problem)
    expect(stillFailing.recovered).not.toContain(problem)
    expect(stillFailing.recovered).toContain('regressions:missing-receipt')
  })
})
