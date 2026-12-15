import { createHash } from 'node:crypto'
import type { EvalReport } from './eval-report'

export const EVAL_REPORT_KEY_PREFIX = 'v1:'

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return '{' + Object.keys(record).sort().map((key) =>
      JSON.stringify(key) + ':' + canonicalJson(record[key])
    ).join(',') + '}'
  }
  return JSON.stringify(value)
}

// Takes a validated, normalized report. Ignore JSON formatting and object key
// order, not the reported content. Keep array order and hash all fields.
export function evalReportIdentity(report: EvalReport): string {
  return EVAL_REPORT_KEY_PREFIX + createHash('sha256').update(canonicalJson(report)).digest('hex')
}
