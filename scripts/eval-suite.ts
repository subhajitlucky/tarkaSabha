import { decodeEvalSuite, evalSuiteRevision, readSuiteCase, SUITE_MAX_BYTES } from '../src/lib/eval-suite'
import { readLocalJson, writeNewJson } from './eval-files'

async function main() {
  const [mode, ...args] = process.argv.slice(2)
  if (mode === 'init' && args.length === 2) {
    const [id, output] = args
    await writeNewJson(output, decodeEvalSuite({ schemaVersion: 1, id, cases: [] }, true), SUITE_MAX_BYTES)
    console.log('Created an empty suite. Add at least one case before running it.')
  } else if (mode === 'add' && args.length === 3) {
    const [input, newCase, output] = args
    const suite = decodeEvalSuite(await readLocalJson(input, SUITE_MAX_BYTES), true)
    const item = readSuiteCase(await readLocalJson(newCase, 128 * 1024))
    const result = decodeEvalSuite({ ...suite, cases: [...suite.cases, item] })
    await writeNewJson(output, result, SUITE_MAX_BYTES)
    console.log('Added ' + item.id + ' · ' + evalSuiteRevision(result))
  } else if (mode === 'check' && args.length === 1) {
    const suite = decodeEvalSuite(await readLocalJson(args[0], SUITE_MAX_BYTES))
    console.log(suite.id + ' · ' + suite.cases.length + ' cases · ' + evalSuiteRevision(suite))
  } else {
    throw new Error('Usage: eval:suite -- init <id> <output> | add <suite> <case.json> <output> | check <suite>')
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not process suite')
  process.exitCode = 2
})
