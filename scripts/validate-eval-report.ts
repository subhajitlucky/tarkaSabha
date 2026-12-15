import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { EVAL_REPORT_MAX_BYTES, parseEvalReport } from '../src/lib/eval-report'

async function main() {
  const [filename, ...rest] = process.argv.slice(2)
  if (!filename || rest.length > 0) {
    console.error('Usage: npm run eval:validate -- path/to/report.json')
    process.exitCode = 2
    return
  }
  const file = await open(filename, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile()) throw new Error('not a regular file')
    if (stat.size > EVAL_REPORT_MAX_BYTES) {
      console.error('$: Report exceeds 1 MiB.')
      process.exitCode = 1
      return
    }
    const buffer = Buffer.alloc(EVAL_REPORT_MAX_BYTES + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size)
      if (bytesRead === 0) break
      size += bytesRead
    }
    if (size > EVAL_REPORT_MAX_BYTES) {
      console.error('$: Report exceeds 1 MiB.')
      process.exitCode = 1
      return
    }
    let json: string
    try {
      json = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size))
    } catch {
      console.error('$: Expected UTF-8 text.')
      process.exitCode = 1
      return
    }
    const result = parseEvalReport(json)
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
  } finally {
    await file.close()
  }
}

main().catch(() => {
  console.error('Could not read the report file.')
  process.exitCode = 2
})
