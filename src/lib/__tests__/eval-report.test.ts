import { describe, expect, it } from 'vitest'
import { EVAL_REPORT_MAX_BYTES, parseEvalReport } from '../eval-report'
import baseline from '../../../benchmarks/ai-release-review/baseline.json'
import candidate from '../../../benchmarks/ai-release-review/candidate.json'

const check = (data: unknown) => parseEvalReport(JSON.stringify(data))
function paths(data: unknown) {
  const result = check(data)
  if (result.ok) throw new Error('Expected a validation failure')
  return result.issues.map((issue) => issue.path)
}

describe('AI release eval evidence contract', () => {
  it('validates both demo reports and counts skips and errors separately', () => {
    expect(check(baseline)).toMatchObject({ ok: true, counts: { pass: 3, fail: 0, skip: 1, error: 0 } })
    expect(check(candidate)).toMatchObject({ ok: true, counts: { pass: 2, fail: 1, skip: 0, error: 1 } })
  })

  it('rejects unknown versions and missing revision identities', () => {
    expect(paths({ ...baseline, schemaVersion: 2, suite: { id: 'refund-policy' }, target: null }))
      .toEqual(expect.arrayContaining(['$.schemaVersion', '$.suite.revision', '$.target']))
  })

  it('rejects duplicate keys at the root and inside case objects, including escaped keys', () => {
    const original = JSON.stringify(baseline)
    for (const json of [
      original.replace('"runId":', '"runId":"other","runId":'),
      original.replace('"outcome":', '"outc\\u006fme":"fail","outcome":'),
    ]) {
      expect(parseEvalReport(json)).toMatchObject({ ok: false, issues: [{ message: 'Duplicate JSON object keys are not allowed.' }] })
    }
    expect(check({ ...baseline, source: 'live' })).toMatchObject({ ok: true, report: { source: 'live' } })
    expect(paths({ ...baseline, source: 'unknown' })).toContain('$.source')
  })

  it('rejects duplicate IDs and unknown outcomes at their exact paths', () => {
    expect(paths({ ...baseline, cases: [...baseline.cases, { ...baseline.cases[0], outcome: 'unknown' }] }))
      .toEqual(['$.cases[4].id', '$.cases[4].outcome'])
  })

  it('rejects unexpected payload fields without echoing their contents', () => {
    const bad = check({ ...baseline, cases: [{ ...baseline.cases[0], rawPrompt: 'private content' }] })
    expect(bad).toMatchObject({ ok: false, issues: [{ path: '$.cases[0]' }] })
    expect(JSON.stringify(bad)).not.toContain('private content')
  })

  it.each(['2026-02-30T00:00:00Z', '2026-12-15', '2026-12-15T24:00:00Z'])('rejects invalid UTC timestamp %s', (completedAt) => {
    expect(paths({ ...baseline, completedAt })).toEqual(['$.completedAt'])
  })

  it('rejects malformed, oversized, and empty-case reports', () => {
    expect(parseEvalReport('{')).toMatchObject({ ok: false, issues: [{ path: '$' }] })
    expect(parseEvalReport('é'.repeat(EVAL_REPORT_MAX_BYTES / 2 + 1))).toMatchObject({ ok: false, issues: [{ message: 'Report exceeds 1 MiB.' }] })
    expect(paths({ ...baseline, cases: [] })).toEqual(['$.cases'])
  })
})
