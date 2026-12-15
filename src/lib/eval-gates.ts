import { compareEvalReports } from './eval-comparison'
import type { EvalReport } from './eval-report'
import { evalObject, evalSuiteRevision, type EvalSuite } from './eval-suite'

export type ReleasePolicy = { schemaVersion: 1; minCandidatePassPercent: number; maxRegressions: number; requireLive?: boolean }

export function readReleasePolicy(value: unknown): ReleasePolicy {
  const policy = evalObject(value, 'policy', ['schemaVersion', 'minCandidatePassPercent', 'maxRegressions', 'requireLive'])
  const { schemaVersion, minCandidatePassPercent, maxRegressions, requireLive } = policy
  if (schemaVersion !== 1 || typeof minCandidatePassPercent !== 'number' ||
    !Number.isInteger(minCandidatePassPercent) || minCandidatePassPercent < 0 || minCandidatePassPercent > 100 ||
    typeof maxRegressions !== 'number' || !Number.isInteger(maxRegressions) || maxRegressions < 0 || maxRegressions > 2000 ||
    (Object.hasOwn(policy, 'requireLive') && typeof requireLive !== 'boolean')) {
    throw new Error('Expected v1 release policy with integer minCandidatePassPercent (0–100), maxRegressions (0–2000), and optional boolean requireLive')
  }
  return { schemaVersion: 1, minCandidatePassPercent, maxRegressions, ...(typeof requireLive === 'boolean' ? { requireLive } : {}) }
}

type GateCheck = { rule: string; passed: boolean; detail: string; caseIds?: string[] }
export type GateResult = { ok: false; reason: string } | { ok: true; passed: boolean; checks: GateCheck[] }

export function evaluateReleaseGates(suite: EvalSuite, baseline: EvalReport, candidate: EvalReport, policy: ReleasePolicy): GateResult {
  if (policy.requireLive && (baseline.source !== 'live' || candidate.source !== 'live')) {
    return { ok: false, reason: 'This policy requires live reports; replay and unknown sources are not accepted.' }
  }
  const comparison = compareEvalReports(baseline, candidate)
  if (!comparison.ok) return comparison
  const revision = evalSuiteRevision(suite)
  if (baseline.suite.id !== suite.id || baseline.suite.revision !== revision) {
    return { ok: false, reason: 'Both reports must match the supplied suite revision.' }
  }
  const expected = new Set(suite.cases.map((item) => item.id))
  if ([...baseline.cases, ...candidate.cases].some((item) => !expected.has(item.id))) {
    return { ok: false, reason: 'A report contains a case not in the supplied suite.' }
  }
  const before = new Map(baseline.cases.map(({ id, outcome }) => [id, outcome]))
  const after = new Map(candidate.cases.map(({ id, outcome }) => [id, outcome]))
  const incomplete = (results: typeof before) => suite.cases.filter(({ id }) => !['pass', 'fail'].some((outcome) => results.get(id) === outcome)).map(({ id }) => id)
  const baselineIncomplete = incomplete(before)
  const candidateIncomplete = incomplete(after)
  const critical = suite.cases.filter(({ id, critical }) => critical && after.get(id) !== 'pass').map(({ id }) => id)
  const regressions = comparison.changes.filter((item) => item.kind === 'regression').map(({ id }) => id)
  const passes = candidate.cases.filter(({ outcome }) => outcome === 'pass').length
  const total = suite.cases.length
  const checks: GateCheck[] = [
    { rule: 'baseline-coverage', passed: baselineIncomplete.length === 0, detail: 'Every baseline case needs a pass or fail result.', caseIds: baselineIncomplete },
    { rule: 'candidate-coverage', passed: candidateIncomplete.length === 0, detail: 'Every candidate case needs a pass or fail result.', caseIds: candidateIncomplete },
    { rule: 'critical-cases', passed: critical.length === 0, detail: 'Every critical candidate case must pass.', caseIds: critical },
    { rule: 'regressions', passed: baselineIncomplete.length === 0 && candidateIncomplete.length === 0 && regressions.length <= policy.maxRegressions, detail: `${regressions.length} observed regressions; maximum ${policy.maxRegressions}. Incomplete coverage cannot pass.`, caseIds: regressions },
    { rule: 'pass-rate', passed: passes * 100 >= policy.minCandidatePassPercent * total, detail: `${passes}/${total} candidate cases passed; minimum ${policy.minCandidatePassPercent}%.` },
  ]
  return { ok: true, passed: checks.every((check) => check.passed), checks }
}
