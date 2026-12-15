import { evaluateReleaseGates, readReleasePolicy } from '../src/lib/eval-gates'
import { decodeEvalSuite, SUITE_MAX_BYTES } from '../src/lib/eval-suite'
import { readLocalJson } from './eval-files'
import { readEvalReport } from './read-eval-report'

async function main() {
  const [suitePath, baselinePath, candidatePath, policyPath, ...rest] = process.argv.slice(2)
  if (!suitePath || !baselinePath || !candidatePath || !policyPath || rest.length) {
    throw new Error('Usage: eval:gate -- <suite> <baseline> <candidate> <policy>')
  }
  const [suiteData, baseline, candidate, policyData] = await Promise.all([
    readLocalJson(suitePath, SUITE_MAX_BYTES), readEvalReport(baselinePath),
    readEvalReport(candidatePath), readLocalJson(policyPath, 16_384),
  ])
  if (!baseline.ok || !candidate.ok) throw new Error('Both inputs must be valid v1 eval reports')
  const result = evaluateReleaseGates(decodeEvalSuite(suiteData), baseline.report, candidate.report, readReleasePolicy(policyData))
  if (!result.ok) throw new Error(result.reason)
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exitCode = 1
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not evaluate release gates')
  process.exitCode = 2
})
