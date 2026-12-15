export const EVAL_REPORT_MAX_BYTES = 1024 * 1024
export const EVAL_REPORT_MAX_CASES = 5_000

const OUTCOMES = ['pass', 'fail', 'skip', 'error'] as const
type Outcome = typeof OUTCOMES[number]
export type EvalSource = 'live' | 'replay'

export type EvalReport = {
  schemaVersion: 1
  runId: string
  completedAt: string
  suite: { id: string; revision: string }
  target: { id: string; revision: string }
  evaluator: { name: string; version: string }
  source?: EvalSource
  cases: Array<{ id: string; outcome: Outcome }>
}

type Issue = { path: string; message: string }
export type EvalReportResult =
  | { ok: true; report: EvalReport; counts: Record<Outcome, number> }
  | { ok: false; issues: Issue[] }

const ID = /^[A-Za-z0-9][A-Za-z0-9._:/@+\-]{0,127}$/
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/

export function isEvalIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && ID.test(value)
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !UTC_TIME.test(value)) return false
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return false
  return date.toISOString() === (value.length === 20 ? value.replace(/Z$/, '.000Z') : value)
}

// Called only after JSON.parse has checked syntax. Keep a key set per open
// object, without recursive traversal, and decode key escapes before comparing.
function hasDuplicateKeys(json: string) {
  const stack: Array<Set<string> | null> = []
  for (let i = 0; i < json.length; i++) {
    const char = json[i]
    if (char === '{') stack.push(new Set())
    else if (char === '[') stack.push(null)
    else if (char === '}' || char === ']') stack.pop()
    else if (char === '"') {
      const start = i++
      while (json[i] !== '"') i += json[i] === '\\' ? 2 : 1
      const keys = stack.at(-1)
      if (!keys) continue
      let end = i + 1
      while (/[ \t\r\n]/.test(json[end] ?? '')) end++
      if (json[end] !== ':') continue
      const key = JSON.parse(json.slice(start, i + 1)) as string
      if (keys.has(key)) return true
      keys.add(key)
    }
  }
  return false
}

export function parseEvalReport(json: string): EvalReportResult {
  const issues: Issue[] = []
  const issue = (path: string, message: string) => {
    if (issues.length < 25) issues.push({ path, message })
  }
  const invalid = (): EvalReportResult => ({ ok: false, issues })
  if (new TextEncoder().encode(json).byteLength > EVAL_REPORT_MAX_BYTES) {
    issue('$', 'Report exceeds 1 MiB.')
    return invalid()
  }

  let decoded: unknown
  try {
    decoded = JSON.parse(json)
  } catch {
    issue('$', 'Expected valid JSON.')
    return invalid()
  }
  if (hasDuplicateKeys(json)) {
    issue('$', 'Duplicate JSON object keys are not allowed.')
    return invalid()
  }

  const object = (value: unknown, path: string, allowed: string[]): Record<string, unknown> | undefined => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      issue(path, 'Expected an object.')
      return
    }
    const result = value as Record<string, unknown>
    if (Object.keys(result).some((key) => !allowed.includes(key))) {
      issue(path, 'Unexpected fields. Only the documented report fields are allowed.')
    }
    return result
  }
  const id = (value: unknown, path: string): string => {
    if (isEvalIdentifier(value)) return value
    issue(path, 'Expected a non-empty identifier of up to 128 characters.')
    return ''
  }
  const identity = (value: unknown, path: string) => {
    const record = object(value, path, ['id', 'revision'])
    return { id: id(record?.id, path + '.id'), revision: id(record?.revision, path + '.revision') }
  }

  const root = object(decoded, '$', ['schemaVersion', 'runId', 'completedAt', 'suite', 'target', 'evaluator', 'source', 'cases'])
  if (!root) return invalid()
  if (root.schemaVersion !== 1) issue('$.schemaVersion', 'Expected schema version 1.')
  if (!validTimestamp(root.completedAt)) issue('$.completedAt', 'Expected a valid UTC timestamp, for example 2026-12-15T08:30:00Z.')
  const runId = id(root.runId, '$.runId')
  const suite = identity(root.suite, '$.suite')
  const target = identity(root.target, '$.target')
  const source = object(root.evaluator, '$.evaluator', ['name', 'version'])
  const evaluator = { name: id(source?.name, '$.evaluator.name'), version: id(source?.version, '$.evaluator.version') }
  const reportSource = root.source === 'live' || root.source === 'replay' ? root.source : undefined
  if (Object.hasOwn(root, 'source') && reportSource === undefined) issue('$.source', 'Expected live or replay.')
  const counts: Record<Outcome, number> = { pass: 0, fail: 0, skip: 0, error: 0 }
  const cases: EvalReport['cases'] = []
  const seen = new Set<string>()
  if (!Array.isArray(root.cases) || root.cases.length === 0 || root.cases.length > EVAL_REPORT_MAX_CASES) {
    issue('$.cases', 'Expected between 1 and 5000 cases.')
  } else {
    root.cases.forEach((value, index) => {
      const path = '$.cases[' + index + ']'
      const test = object(value, path, ['id', 'outcome'])
      if (!test) return
      const caseId = id(test.id, path + '.id')
      if (caseId && seen.has(caseId)) issue(path + '.id', 'Case identifier must be unique within the run.')
      seen.add(caseId)
      if (!OUTCOMES.some((item) => item === test.outcome)) {
        issue(path + '.outcome', 'Expected pass, fail, skip, or error.')
        return
      }
      const outcome = test.outcome as Outcome
      cases.push({ id: caseId, outcome })
      counts[outcome]++
    })
  }

  if (issues.length > 0 || !validTimestamp(root.completedAt)) return invalid()
  return {
    ok: true,
    report: { schemaVersion: 1, runId, completedAt: new Date(root.completedAt).toISOString(), suite, target, evaluator, ...(reportSource ? { source: reportSource } : {}), cases },
    counts,
  }
}
