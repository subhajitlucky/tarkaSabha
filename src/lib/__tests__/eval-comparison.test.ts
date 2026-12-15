import { describe, expect, it } from 'vitest'
import { compareEvalReports } from '../eval-comparison'
import { parseEvalReport } from '../eval-report'
import baselineFixture from '../../../benchmarks/ai-release-review/baseline.json'
import candidateFixture from '../../../benchmarks/ai-release-review/candidate.json'

function fixture(input: unknown) {
  const parsed = parseEvalReport(JSON.stringify(input))
  if (!parsed.ok) throw new Error('Invalid fixture')
  return parsed.report
}
const baseline = fixture(baselineFixture)
const candidate = fixture(candidateFixture)

describe('compare eval runs', () => {
  it('separates regressions and changes in coverage regardless of case ordering', () => {
    const result = compareEvalReports(baseline, { ...candidate, cases: [...candidate.cases].reverse() })
    expect(result).toMatchObject({
      ok: true,
      counts: { regression: 1, improvement: 0, 'coverage-change': 1, unchanged: 2 },
      changes: expect.arrayContaining([
        { id: 'expired-return', baseline: 'pass', candidate: 'fail', kind: 'regression' },
        { id: 'damaged-item', baseline: 'skip', candidate: 'error', kind: 'coverage-change' },
      ]),
    })
  })

  it('does not call new, absent, or previously untested cases improvements', () => {
    const result = compareEvalReports(candidate, {
      ...baseline, cases: [
        { id: 'expired-return', outcome: 'pass' },
        { id: 'new-case', outcome: 'pass' },
        { id: 'damaged-item', outcome: 'pass' },
      ],
    })
    expect(result).toMatchObject({
      ok: true,
      counts: { regression: 0, improvement: 1, 'coverage-change': 4, unchanged: 0 },
    })
  })

  it('refuses apples-to-oranges comparisons', () => {
    for (const report of [
      { ...candidate, suite: { ...candidate.suite, revision: '2' } },
      { ...candidate, evaluator: { ...candidate.evaluator, version: '2' } },
      { ...candidate, target: { ...candidate.target, id: 'other-bot' } },
    ]) {
      expect(compareEvalReports(baseline, report)).toMatchObject({ ok: false })
    }
  })
})
