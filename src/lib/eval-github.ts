import type { EvalReport } from './eval-report'
import type { GateResult } from './eval-gates'

export function githubEvidenceSummary(
  repo: string, commit: string, runId: string | undefined,
  baseline: EvalReport, candidate: EvalReport, gate: Extract<GateResult, { ok: true }>,
) {
  if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(repo) || repo.trim() !== repo ||
    repo.endsWith('/.') || repo.endsWith('/..') || !/^[0-9a-f]{40}$/.test(commit) || commit.length !== 40) {
    throw new Error('Expected a GitHub owner/repository and full lowercase commit SHA')
  }
  if (candidate.target.revision !== commit) throw new Error('Candidate revision does not match the checked-out commit')
  if (runId !== undefined && (runId.trim() !== runId || !/^[0-9]{1,25}$/.test(runId))) throw new Error('Invalid workflow run ID')
  const origin = 'https://github.com/' + repo
  const reportKey = (report: EvalReport) => [report.target.id + '@' + report.target.revision, report.runId].join(' / ')
  const mode = (report: EvalReport) => report.source ?? 'unknown (legacy or unlabelled)'
  const resultLabel = !gate.passed ? 'BLOCK' : baseline.source === 'live' && candidate.source === 'live' ? 'PASS'
    : baseline.source === 'replay' || candidate.source === 'replay' ? 'REPLAY PASS' : 'UNVERIFIED SOURCE PASS'
  const lines = [
    '## AI release evidence · ' + resultLabel,
    '',
    `- Commit: [${commit.slice(0, 12)}](${origin}/commit/${commit})`,
    ...(runId ? [`- Workflow: [Run ${runId}](${origin}/actions/runs/${runId})`] : []),
    '- Baseline: `' + reportKey(baseline) + '`',
    '- Candidate: `' + reportKey(candidate) + '`',
    '- Source: baseline ' + mode(baseline) + '; candidate ' + mode(candidate),
    '- Suite: `' + candidate.suite.id + '@' + candidate.suite.revision + '`',
    '',
    ...gate.checks.map((check) => `- **${check.passed ? 'Pass' : 'Block'}** · ${check.rule}: ${check.detail}`),
    '',
    'This links a check to the reported revision. Source labels are self-reported, not attestations. This is not a human approval or a signature on the eval output.',
    '',
  ]
  return lines.join('\n')
}
