import { randomUUID } from 'node:crypto'
import { lstat, open, rename, unlink } from 'node:fs/promises'
import { evaluateReleaseGates, readReleasePolicy } from '../src/lib/eval-gates'
import { LITERAL_EVALUATOR, readReplay, runEval } from '../src/lib/eval-runner'
import { decodeEvalSuite, evalObject, SUITE_MAX_BYTES } from '../src/lib/eval-suite'
import { readWatchState, updateWatchState, watchKey } from '../src/lib/eval-watch'
import { readLocalJson, writeNewJson } from './eval-files'
import { makeLocalProvider } from './eval-local-provider'
import { readEvalReport } from './read-eval-report'

async function main() {
  const [configPath, ...rest] = process.argv.slice(2)
  if (!configPath || rest.length) throw new Error('Usage: eval:recheck -- <watch-config.json>')
  const config = evalObject(await readLocalJson(configPath, 16_384), 'watch config', ['suite', 'baseline', 'policy', 'mode', 'manifest', 'state'])
  const { suite: suitePath, baseline: baselinePath, policy: policyPath, mode, manifest, state } = config
  if (typeof suitePath !== 'string' || typeof baselinePath !== 'string' || typeof policyPath !== 'string' ||
    (mode !== 'local' && mode !== 'replay') || typeof manifest !== 'string' || typeof state !== 'string' || !state.trim()) {
    throw new Error('Expected suite, baseline, policy, manifest and state paths and local or replay mode')
  }
  const lockPath = state + '.lock'
  let lock
  try {
    lock = await open(lockPath, 'wx', 0o600)
  } catch {
    throw new Error('Could not acquire watch lock. Check if another run is active or the state path is not writable.')
  }
  const tempPath = state + '.' + randomUUID() + '.tmp'
  try {
    const [suiteData, baseline, policyData, targetData, existing] = await Promise.all([
      readLocalJson(suitePath, SUITE_MAX_BYTES), readEvalReport(baselinePath),
      readLocalJson(policyPath, 16_384), readLocalJson(manifest, 4 * 1024 * 1024),
      lstat(state).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error }),
    ])
    if (existing && !existing.isFile()) throw new Error('Watch state must be a regular file')
    const earlier = existing ? readWatchState(await readLocalJson(state, 3 * 1024 * 1024)) : null
    if (!baseline.ok) throw new Error('Invalid baseline report')
    const suite = decodeEvalSuite(suiteData)
    const policy = readReleasePolicy(policyData)
    if (mode === 'local' && suite.cases.length > 20) throw new Error('Local mode limits a run to 20 cases')
    const { target, respond } = mode === 'local' ? makeLocalProvider(targetData) : readReplay(targetData, suite)
    const source = mode === 'local' ? 'live' : 'replay'
    // Fail before querying the provider if the tracked suite or target changed.
    const preflight = evaluateReleaseGates(suite, baseline.report, {
      ...baseline.report, target, evaluator: LITERAL_EVALUATOR, source, cases: [],
    }, policy)
    if (!preflight.ok) throw new Error(preflight.reason)

    const candidate = await runEval(suite, target, respond, randomUUID(), undefined, source)
    const gate = evaluateReleaseGates(suite, baseline.report, candidate, policy)
    if (!gate.ok) throw new Error(gate.reason)
    const result = updateWatchState(watchKey(baseline.report, policy, source), earlier, gate, candidate.cases)
    await writeNewJson(tempPath, result.state, 3 * 1024 * 1024)
    await rename(tempPath, state)
    if (result.newProblems.length || result.recovered.length) {
      console.log(JSON.stringify({
        mode, newProblems: result.newProblems, recovered: result.recovered, passed: gate.passed,
      }, null, 2))
    }
    if (result.newProblems.length) process.exitCode = 1
  } finally {
    await lock.close()
    await unlink(lockPath).catch(() => {})
    await unlink(tempPath).catch(() => {})
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not recheck the eval')
  process.exitCode = 2
})
