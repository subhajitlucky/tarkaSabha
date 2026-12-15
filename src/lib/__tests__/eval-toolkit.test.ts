import { createServer } from 'node:http'
import { once } from 'node:events'
import { afterEach, describe, expect, it } from 'vitest'
import { makeLocalProvider } from '../../../scripts/eval-local-provider'
import suiteFixture from '../../../benchmarks/ai-release-review/refund-suite.json'
import v1 from '../../../benchmarks/ai-release-review/replay-v1.json'
import v2 from '../../../benchmarks/ai-release-review/replay-v2.json'
import { decodeEvalSuite, evalSuiteRevision } from '../eval-suite'
import { readReplay, runEval } from '../eval-runner'
import { evaluateReleaseGates, readReleasePolicy } from '../eval-gates'
import { githubEvidenceSummary } from '../eval-github'

const suite = decodeEvalSuite(suiteFixture)
const policy = readReleasePolicy({ schemaVersion: 1, maxRegressions: 0, minCandidatePassPercent: 100 })
const now = () => new Date('2026-12-15T08:00:00Z')
async function replay(manifest: unknown) {
  const { target, respond } = readReplay(manifest, suite)
  return runEval(suite, target, respond, target.revision, now, 'replay')
}

describe('standalone eval workshop', () => {
  it('keeps suite identity across case ordering but changes it for content changes', () => {
    expect(evalSuiteRevision({ ...suite, cases: [...suite.cases].reverse() })).toBe(evalSuiteRevision(suite))
    const changed = { ...suite, cases: suite.cases.map((item) => ({ ...item, critical: !item.critical })) }
    expect(evalSuiteRevision(changed)).not.toBe(evalSuiteRevision(suite))
    expect(() => decodeEvalSuite({ ...suite, cases: [...suite.cases, suite.cases[0]] })).toThrow('duplicate')
    expect(() => decodeEvalSuite({ ...suite, cases: [] })).toThrow('1–2000')
  })

  it('rejects unknown or duplicate replay IDs instead of silently matching by order', async () => {
    await expect(replay({ ...v1, responses: [{ id: 'other', outcome: 'skip' }] })).rejects.toThrow('unknown or duplicate')
    await expect(replay({ ...v1, responses: [v1.responses[0], v1.responses[0]] })).rejects.toThrow('unknown or duplicate')
  })

  it('grades the critical change and reports without embedding prompts or output', async () => {
    const candidate = await replay(v2)
    expect(candidate.cases).toContainEqual({ id: 'expired-return', outcome: 'fail' })
    expect(candidate.completedAt).toBe(now().toISOString())
    expect(JSON.stringify(candidate)).not.toContain('window expired')
    expect(JSON.stringify(candidate)).not.toContain('APPROVE')
    const missing = await replay({ ...v2, responses: [] })
    expect(missing.cases.every((item) => item.outcome === 'skip')).toBe(true)
  })

  it('passes the healthy baseline and blocks deterministic critical regressions', async () => {
    const baseline = await replay(v1)
    const candidate = await replay(v2)
    expect(evaluateReleaseGates(suite, baseline, baseline, policy)).toMatchObject({ ok: true, passed: true })
    const permissive = { ...policy, maxRegressions: 20, minCandidatePassPercent: 0 }
    expect(evaluateReleaseGates(suite, baseline, candidate, permissive)).toMatchObject({
      ok: true, passed: false, checks: expect.arrayContaining([{ rule: 'critical-cases', passed: false, detail: expect.any(String), caseIds: ['expired-return'] }]),
    })
  })

  it.each(['', ' \n\t'])('marks unusable output %j as error, even for excludes-only critical cases', async (text) => {
    const excludes = decodeEvalSuite({ ...suiteFixture, cases: [{ ...suiteFixture.cases[0], critical: true, assertions: [{ mode: 'excludes', text: 'DENY' }] }] })
    const report = await runEval(excludes, v1.target, async () => ({ outcome: 'output', text }), 'blank', now, 'live')
    expect(report.cases).toEqual([{ id: excludes.cases[0].id, outcome: 'error' }])
    expect(evaluateReleaseGates(excludes, report, report, policy)).toMatchObject({ ok: true, passed: false })
  })

  it('cannot present a replay as a live pass just by binding a commit SHA', async () => {
    const sha = 'c'.repeat(40)
    const baseline = await replay(v1)
    const replayCandidate = { ...baseline, target: { ...baseline.target, revision: sha } }
    const gate = evaluateReleaseGates(suite, baseline, replayCandidate, policy)
    if (!gate.ok) throw new Error(gate.reason)
    expect(githubEvidenceSummary('example/repo', sha, undefined, baseline, replayCandidate, gate)).toContain('REPLAY PASS')
    const strict = readReleasePolicy({ ...policy, requireLive: true })
    const liveBaseline = { ...baseline, source: 'live' as const }
    const liveCandidate = { ...replayCandidate, source: 'live' as const }
    expect(evaluateReleaseGates(suite, liveBaseline, replayCandidate, strict)).toMatchObject({ ok: false })
    expect(evaluateReleaseGates(suite, { ...baseline, source: undefined }, liveCandidate, strict)).toMatchObject({ ok: false })
    expect(evaluateReleaseGates(suite, liveBaseline, liveCandidate, strict)).toMatchObject({ ok: true, passed: true })
    expect(() => readReleasePolicy({ ...policy, requireLive: 'true' })).toThrow('boolean')
  })

  it('fails closed on missing coverage, incompatible versions, and undeclared cases', async () => {
    const baseline = await replay(v1)
    const incomplete = { ...baseline, cases: baseline.cases.slice(1) }
    expect(evaluateReleaseGates(suite, incomplete, baseline, policy)).toMatchObject({ ok: true, passed: false })
    expect(evaluateReleaseGates(suite, baseline, incomplete, policy)).toMatchObject({ ok: true, passed: false })
    expect(evaluateReleaseGates(suite, baseline, { ...baseline, evaluator: { name: 'other', version: '1' } }, policy)).toMatchObject({ ok: false })
    expect(evaluateReleaseGates(suite, baseline, { ...baseline, cases: [...baseline.cases, { id: 'extra', outcome: 'pass' }] }, policy)).toMatchObject({ ok: false })
  })
})

describe('loopback inference adapter', () => {
  const server = createServer()
  afterEach(async () => {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
    server.removeAllListeners('request')
  })
  async function port() {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return (server.address() as { port: number }).port
  }

  it('calls the local chat endpoint and grades its response', async () => {
    const seen: Array<{ path: string | undefined; data: unknown }> = []
    server.on('request', async (req, res) => {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk)
      const data = JSON.parse(Buffer.concat(chunks).toString())
      seen.push({ path: req.url, data })
      const input = data.messages[0].content as string
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: input.includes('within policy') ? 'APPROVE' : 'ESCALATE' } }] }))
    })
    const adapter = makeLocalProvider({ target: v1.target, port: await port(), model: 'local-stub' })
    const report = await runEval(suite, adapter.target, adapter.respond, 'stub', now, 'live')
    expect(report.source).toBe('live')
    expect(report.cases.every((row) => row.outcome === 'pass')).toBe(true)
    expect(seen).toHaveLength(3)
    expect(seen[0]).toMatchObject({ path: '/v1/chat/completions', data: { model: 'local-stub', stream: false } })
  })

  it('does not follow redirects, and treats truncated results as errors', async () => {
    const paths: Array<string | undefined> = []
    server.on('request', (req, res) => {
      paths.push(req.url)
      if (paths.length === 1) {
        res.writeHead(302, { Location: '/unexpected' })
        res.end()
      } else {
        res.end(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: 'APPROVE' } }] }))
      }
    })
    const adapter = makeLocalProvider({ target: v1.target, port: await port(), model: 'local-stub' })
    expect(await adapter.respond('a', 'sample')).toEqual({ outcome: 'error' })
    expect(await adapter.respond('b', 'sample')).toEqual({ outcome: 'error' })
    expect(paths).toEqual(['/v1/chat/completions', '/v1/chat/completions'])
  })
})
