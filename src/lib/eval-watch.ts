import type { GateResult, ReleasePolicy } from './eval-gates'
import type { EvalReport } from './eval-report'
import { createHash } from 'node:crypto'
import { evalObject } from './eval-suite'

export type WatchState = { schemaVersion: 1; key: string; active: string[] }

export function watchKey(baseline: EvalReport, policy: ReleasePolicy, candidateSource?: EvalReport['source']) {
  return createHash('sha256').update(JSON.stringify([baseline, policy, candidateSource ?? null])).digest('hex')
}

export function readWatchState(value: unknown): WatchState {
  const state = evalObject(value, 'watch state', ['schemaVersion', 'key', 'active'])
  if (state.schemaVersion !== 1 || typeof state.key !== 'string' || state.key.length !== 64 || !/^[a-f0-9]+$/.test(state.key) ||
    !Array.isArray(state.active) || state.active.length > 14000 ||
    state.active.some((item) => typeof item !== 'string' || item.length > 180) ||
    new Set(state.active).size !== state.active.length) {
    throw new Error('Invalid watch state; inspect it before restarting the watch')
  }
  return { schemaVersion: 1, key: state.key, active: state.active as string[] }
}

export function updateWatchState(
  key: string,
  old: WatchState | null,
  gate: Extract<GateResult, { ok: true }>,
  candidateCases: Readonly<EvalReport['cases']>,
) {
  const current = new Set<string>()
  for (const result of gate.checks) {
    if (result.passed) continue
    if (result.caseIds?.length) for (const id of result.caseIds) current.add(result.rule + ':' + id)
    else if (result.rule !== 'regressions') current.add(result.rule)
    // Absence of regression rows due to incomplete coverage is already represented by the coverage checks.
  }
  const earlier = new Set(old?.key === key ? old.active : [])
  const passedCases = new Set(candidateCases.filter(({ outcome }) => outcome === 'pass').map(({ id }) => id))
  for (const problem of earlier) {
    const separator = problem.indexOf(':')
    const rule = problem.slice(0, separator)
    if (separator > 0 && (rule === 'regressions' || rule === 'critical-cases') &&
      !passedCases.has(problem.slice(separator + 1))) {
      // Being absent from the gate's failed cases isn't positive evidence of recovery.
      // Keep the old failure even across consecutive inconclusive observations.
      current.add(problem)
    }
  }
  return {
    state: { schemaVersion: 1 as const, key, active: [...current].sort() },
    newProblems: [...current].filter((key) => !earlier.has(key)).sort(),
    recovered: [...earlier].filter((key) => !current.has(key)).sort(),
  }
}
