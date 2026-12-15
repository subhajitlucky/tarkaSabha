import { isEvalIdentifier, type EvalReport, type EvalSource } from './eval-report'
import { evalObject, evalSuiteRevision, type EvalSuite } from './eval-suite'

export const LITERAL_EVALUATOR = { name: 'tarka-literal', version: '2' } as const
export type EvalTarget = EvalReport['target']
type Response = { outcome: 'output'; text: string } | { outcome: 'skip' | 'error' }
export type ResponseProvider = (caseId: string, input: string) => Promise<Response>

export function readEvalTarget(value: unknown): EvalTarget {
  const target = evalObject(value, 'target', ['id', 'revision'])
  if (!isEvalIdentifier(target.id) || !isEvalIdentifier(target.revision)) throw new Error('Invalid target ID or revision')
  return { id: target.id, revision: target.revision }
}

export function readReplay(value: unknown, suite: EvalSuite): { target: EvalTarget; respond: ResponseProvider } {
  const source = evalObject(value, 'replay', ['target', 'responses'])
  const target = readEvalTarget(source.target)
  if (!Array.isArray(source.responses) || source.responses.length > suite.cases.length) {
    throw new Error('replay.responses: too many rows or not an array')
  }
  const caseIds = new Set(suite.cases.map((item) => item.id))
  const rows = new Map<string, Response>()
  source.responses.forEach((item, index) => {
    const path = 'replay.responses[' + index + ']'
    const row = evalObject(item, path, ['id', 'outcome', 'text'])
    if (typeof row.id !== 'string' || !caseIds.has(row.id) || rows.has(row.id)) {
      throw new Error(path + '.id: unknown or duplicate')
    }
    if (row.outcome === 'output' && typeof row.text === 'string' && row.text.length <= 64_000) {
      rows.set(row.id, { outcome: 'output', text: row.text })
    } else if ((row.outcome === 'skip' || row.outcome === 'error') && !Object.hasOwn(row, 'text')) {
      rows.set(row.id, { outcome: row.outcome })
    } else {
      throw new Error(path + ': expected output with text, or skip/error without text')
    }
  })
  return { target, respond: async (id) => rows.get(id) ?? { outcome: 'skip' } }
}

export async function runEval(
  suite: EvalSuite, target: EvalTarget, respond: ResponseProvider, runId: string, clock = () => new Date(), source?: EvalSource,
): Promise<EvalReport> {
  const cases: EvalReport['cases'] = []
  for (const item of suite.cases) {
    let outcome: EvalReport['cases'][number]['outcome']
    try {
      const result = await respond(item.id, item.input)
      if (result.outcome !== 'output') outcome = result.outcome
      else if (typeof result.text !== 'string' || !result.text.trim() || result.text.length > 64_000) outcome = 'error'
      else {
        const passed = item.assertions.every(({ mode, text }) => (
          mode === 'equals' ? result.text === text :
            mode === 'includes' ? result.text.includes(text) : !result.text.includes(text)
        ))
        outcome = passed ? 'pass' : 'fail'
      }
    } catch {
      // Provider exceptions can contain prompts or private server output.
      outcome = 'error'
    }
    cases.push({ id: item.id, outcome })
  }
  return {
    schemaVersion: 1, runId, completedAt: clock().toISOString(),
    suite: { id: suite.id, revision: evalSuiteRevision(suite) },
    target, evaluator: LITERAL_EVALUATOR, ...(source ? { source } : {}), cases,
  }
}
