import { randomUUID } from 'node:crypto'
import { EVAL_REPORT_MAX_BYTES, parseEvalReport } from '../src/lib/eval-report'
import { readReplay, runEval } from '../src/lib/eval-runner'
import { decodeEvalSuite, SUITE_MAX_BYTES } from '../src/lib/eval-suite'
import { makeLocalProvider } from './eval-local-provider'
import { readLocalJson, writeNewJson } from './eval-files'

async function main() {
  const [suitePath, mode, manifestPath, output, ...rest] = process.argv.slice(2)
  if (!suitePath || (mode !== 'replay' && mode !== 'local') || !manifestPath || !output || rest.length) {
    throw new Error('Usage: eval:run -- <suite> <replay|local> <manifest> <new-output.json>')
  }
  const suite = decodeEvalSuite(await readLocalJson(suitePath, SUITE_MAX_BYTES))
  if (mode === 'local' && suite.cases.length > 20) throw new Error('Local mode limits a run to 20 cases')
  const manifest = await readLocalJson(manifestPath, 4 * 1024 * 1024)
  const { target, respond } = mode === 'replay' ? readReplay(manifest, suite) : makeLocalProvider(manifest)
  const report = await runEval(suite, target, respond, randomUUID(), undefined, mode === 'local' ? 'live' : 'replay')
  const result = parseEvalReport(JSON.stringify(report))
  if (!result.ok) throw new Error('Generated report did not satisfy the v1 evidence contract')
  await writeNewJson(output, report, EVAL_REPORT_MAX_BYTES)
  console.log(`Wrote ${mode} report: ${result.counts.pass} pass, ${result.counts.fail} fail, ${result.counts.skip} skip, ${result.counts.error} error`)
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not run eval')
  process.exitCode = 2
})
