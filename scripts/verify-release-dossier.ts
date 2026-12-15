import { verifyReleaseDossier } from '../src/lib/eval-dossier'
import { readLocalJson } from './eval-files'

async function main() {
  const [file, ...rest] = process.argv.slice(2)
  if (!file || rest.length) throw new Error('Usage: eval:dossier -- <release-dossier.json>')
  const result = verifyReleaseDossier(await readLocalJson(file, 3 * 1024 * 1024))
  console.log(JSON.stringify({ ...result, verification: 'Report digests and structure match; dossier authorship is not verified.' }, null, 2))
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not verify release dossier')
  process.exitCode = 2
})
