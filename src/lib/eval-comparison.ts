import type { EvalReport } from './eval-report'

type Outcome = EvalReport['cases'][number]['outcome']
export type CaseChange = {
  id: string
  baseline: Outcome | null
  candidate: Outcome | null
  kind: 'regression' | 'improvement' | 'coverage-change' | 'unchanged'
}

// Skips, errors, and absent cases are not passing observations. Never claim an
// improvement/regression solely because a case moved into or out of coverage.
export function compareEvalReports(baseline: EvalReport, candidate: EvalReport):
  | { ok: false; reason: string }
  | { ok: true; changes: CaseChange[]; counts: Record<CaseChange['kind'], number> } {
  if (baseline.target.id !== candidate.target.id) {
    return { ok: false, reason: 'Reports must evaluate the same target.' }
  }
  if (baseline.suite.id !== candidate.suite.id || baseline.suite.revision !== candidate.suite.revision) {
    return { ok: false, reason: 'Reports must use the same suite and suite revision.' }
  }
  if (baseline.evaluator.name !== candidate.evaluator.name || baseline.evaluator.version !== candidate.evaluator.version) {
    return { ok: false, reason: 'Reports must use the same evaluator and evaluator version.' }
  }

  const before = new Map(baseline.cases.map(({ id, outcome }) => [id, outcome]))
  const after = new Map(candidate.cases.map(({ id, outcome }) => [id, outcome]))
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort()
  const counts = { regression: 0, improvement: 0, 'coverage-change': 0, unchanged: 0 }
  const changes = ids.map((id): CaseChange => {
    const left = before.get(id) ?? null
    const right = after.get(id) ?? null
    const kind = left === right ? 'unchanged'
      : left === 'pass' && right === 'fail' ? 'regression'
      : left === 'fail' && right === 'pass' ? 'improvement'
      : 'coverage-change'
    counts[kind]++
    return { id, baseline: left, candidate: right, kind }
  })
  return { ok: true, changes, counts }
}
