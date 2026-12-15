import { githubEvidenceSummary } from '../src/lib/eval-github'
import { evaluateReleaseGates, readReleasePolicy } from '../src/lib/eval-gates'
import { decodeEvalSuite, SUITE_MAX_BYTES } from '../src/lib/eval-suite'
import { readLocalJson } from './eval-files'
import { readEvalReport } from './read-eval-report'

async function main() {
  const [suiteFile, baselineFile, candidateFile, policyFile, ...rest] = process.argv.slice(2)
  if (!suiteFile || !baselineFile || !candidateFile || !policyFile || rest.length) {
    throw new Error('Usage: eval:github -- <suite> <baseline> <candidate> <policy>')
  }
  const [suite, baseline, candidate, rules] = await Promise.all([
    readLocalJson(suiteFile, SUITE_MAX_BYTES), readEvalReport(baselineFile),
    readEvalReport(candidateFile), readLocalJson(policyFile, 16_384),
  ])
  if (!baseline.ok || !candidate.ok) throw new Error('Invalid eval report')
  const result = evaluateReleaseGates(decodeEvalSuite(suite), baseline.report, candidate.report, readReleasePolicy(rules))
  if (!result.ok) throw new Error(result.reason)
  console.log(githubEvidenceSummary(
    process.env.GITHUB_REPOSITORY ?? '', process.env.GITHUB_SHA ?? '', process.env.GITHUB_RUN_ID,
    baseline.report, candidate.report, result,
  ))
  if (!result.passed) process.exitCode = 1
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not produce GitHub summary')
  process.exitCode = 2
})
