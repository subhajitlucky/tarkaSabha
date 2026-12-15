import { compareEvalReports } from '../src/lib/eval-comparison'
import { readEvalReport } from './read-eval-report'

async function main() {
  const [baseline, candidate, ...rest] = process.argv.slice(2)
  if (!baseline || !candidate || rest.length > 0) {
    console.error('Usage: npm run eval:compare -- baseline.json candidate.json')
    process.exitCode = 2
    return
  }
  const [before, after] = await Promise.all([readEvalReport(baseline), readEvalReport(candidate)])
  if (!before.ok || !after.ok) {
    for (const [label, result] of [['baseline', before], ['candidate', after]] as const) {
      if (!result.ok) for (const issue of result.issues) console.error(label + ' ' + issue.path + ': ' + issue.message)
    }
    process.exitCode = 1
    return
  }
  const comparison = compareEvalReports(before.report, after.report)
  if (!comparison.ok) {
    console.error(comparison.reason)
    process.exitCode = 1
    return
  }
  console.log(JSON.stringify(comparison, null, 2))
}

main().catch(() => {
  console.error('Could not read a report file.')
  process.exitCode = 2
})
