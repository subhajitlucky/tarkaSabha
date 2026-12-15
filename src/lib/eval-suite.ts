import { createHash } from 'node:crypto'
import { isEvalIdentifier } from './eval-report'

export const SUITE_MAX_BYTES = 1024 * 1024
const CASE_LIMIT = 2_000
type Assertion = { mode: 'equals' | 'includes' | 'excludes'; text: string }
export type SuiteCase = { id: string; input: string; critical: boolean; assertions: Assertion[] }
export type EvalSuite = { schemaVersion: 1; id: string; cases: SuiteCase[] }

export function evalObject(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))) {
    throw new Error(path + ': unexpected fields or invalid object')
  }
  return value as Record<string, unknown>
}

function requiredText(value: unknown, path: string, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new Error(path + ': expected non-blank text up to ' + limit + ' characters')
  }
  return value
}

export function readSuiteCase(value: unknown, path = 'case'): SuiteCase {
  const row = evalObject(value, path, ['id', 'input', 'critical', 'assertions'])
  if (!isEvalIdentifier(row.id)) throw new Error(path + '.id: invalid identifier')
  if (typeof row.critical !== 'boolean') throw new Error(path + '.critical: expected true or false')
  if (!Array.isArray(row.assertions) || row.assertions.length < 1 || row.assertions.length > 12) {
    throw new Error(path + '.assertions: expected 1–12 assertions')
  }
  const assertions = row.assertions.map((item, index): Assertion => {
    const location = path + '.assertions[' + index + ']'
    const assertion = evalObject(item, location, ['mode', 'text'])
    if (assertion.mode !== 'equals' && assertion.mode !== 'includes' && assertion.mode !== 'excludes') {
      throw new Error(location + '.mode: expected equals, includes, or excludes')
    }
    return { mode: assertion.mode, text: requiredText(assertion.text, location + '.text', 4000) }
  })
  return { id: row.id, input: requiredText(row.input, path + '.input', 16000), critical: row.critical, assertions }
}

export function decodeEvalSuite(value: unknown, allowEmpty = false): EvalSuite {
  const suite = evalObject(value, 'suite', ['schemaVersion', 'id', 'cases'])
  if (suite.schemaVersion !== 1) throw new Error('suite.schemaVersion: expected 1')
  if (!isEvalIdentifier(suite.id)) throw new Error('suite.id: invalid identifier')
  if (!Array.isArray(suite.cases) || suite.cases.length < (allowEmpty ? 0 : 1) || suite.cases.length > CASE_LIMIT) {
    throw new Error('suite.cases: expected ' + (allowEmpty ? 0 : 1) + '–' + CASE_LIMIT + ' cases')
  }
  const cases = suite.cases.map((row, index) => readSuiteCase(row, 'suite.cases[' + index + ']'))
  if (new Set(cases.map(({ id }) => id)).size !== cases.length) throw new Error('suite.cases: duplicate case ID')
  return { schemaVersion: 1, id: suite.id, cases }
}

export function evalSuiteRevision(suite: EvalSuite): string {
  const cases = suite.cases
    .map(({ id, input, critical, assertions }) => [id, input, critical, assertions.map(({ mode, text }) => [mode, text])] as const)
    .sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)
  return 'sha256:' + createHash('sha256').update(JSON.stringify([suite.schemaVersion, suite.id, cases])).digest('hex')
}
