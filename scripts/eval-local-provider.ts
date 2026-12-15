import { request } from 'node:http'
import { evalObject } from '../src/lib/eval-suite'
import { readEvalTarget, type ResponseProvider } from '../src/lib/eval-runner'

const MAX_RESPONSE_BYTES = 256 * 1024

// Only a user-started IPv4 loopback model server is supported. No remote URL,
// redirects, proxy lookup, tools, shell command, or provider credentials.
export function makeLocalProvider(manifest: unknown, budgetMs = 90_000) {
  const config = evalObject(manifest, 'local manifest', ['target', 'port', 'model'])
  const target = readEvalTarget(config.target)
  const { port, model } = config
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535 ||
    typeof model !== 'string' || !model.trim() || model.length > 256) {
    throw new Error('Local manifest needs a model name and loopback port between 1024 and 65535')
  }
  const deadline = Date.now() + budgetMs
  const respond: ResponseProvider = async (_id, input) => {
    const left = deadline - Date.now()
    if (left <= 0) return { outcome: 'skip' }
    return new Promise((resolve) => {
      const payload = JSON.stringify({ model, messages: [{ role: 'user', content: input }], stream: false, temperature: 0, max_tokens: 256 })
      const req = request({
        hostname: '127.0.0.1', port, method: 'POST', path: '/v1/chat/completions',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        signal: AbortSignal.timeout(Math.min(15_000, left)),
      }, (res) => {
        if (res.statusCode !== 200) {
          res.destroy()
          resolve({ outcome: 'error' })
          return
        }
        const chunks: Buffer[] = []
        let total = 0
        res.on('data', (chunk: Buffer) => {
          total += chunk.length
          if (total > MAX_RESPONSE_BYTES) {
            res.destroy()
            resolve({ outcome: 'error' })
          } else chunks.push(chunk)
        })
        res.on('error', () => resolve({ outcome: 'error' }))
        res.on('aborted', () => resolve({ outcome: 'error' }))
        res.on('end', () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf-8'))
            const choice = data?.choices?.[0]
            const text = choice?.message?.content
            if (choice?.finish_reason !== 'stop' || typeof text !== 'string' || text.length > 64_000) {
              resolve({ outcome: 'error' })
            } else resolve({ outcome: 'output', text })
          } catch {
            resolve({ outcome: 'error' })
          }
        })
      })
      req.on('error', () => resolve({ outcome: 'error' }))
      req.end(payload)
    })
  }
  return { target, respond }
}
