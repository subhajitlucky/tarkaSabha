import { readEvalReport } from './read-eval-report'

async function main() {
  const [filename, ...rest] = process.argv.slice(2)
  if (!filename || rest.length > 0) {
    console.error('Usage: npm run eval:validate -- path/to/report.json')
    process.exitCode = 2
    return
  }
  const result = await readEvalReport(filename)
  if (!result.ok) {
    for (const issue of result.issues) console.error(issue.path + ': ' + issue.message)
    process.exitCode = 1
    return
  }
  const { counts, report } = result
  console.log([
    'Valid v1 report for ' + report.target.id + '@' + report.target.revision,
    counts.pass + ' pass',
    counts.fail + ' fail',
    counts.skip + ' skip',
    counts.error + ' error',
  ].join(' | '))
}

main().catch(() => {
  console.error('Could not read the report file.')
  process.exitCode = 2
})
