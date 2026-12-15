import { createHash } from 'node:crypto'
import { isApprovalRevision } from './approval-revision'
import { compareEvalReports } from './eval-comparison'
import { EVAL_REPORT_MAX_BYTES, isEvalIdentifier, parseEvalReport } from './eval-report'
import { evalObject } from './eval-suite'

const HASH = /^[a-f0-9]{64}$/
function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

export type ReleaseReview = {
  verdict: 'SHIP' | 'HOLD'
  reason: string
  baseline: { id: string; sha256: string }
  candidate: { id: string; sha256: string }
}

export function readReleaseReview(value: unknown): ReleaseReview {
  const row = evalObject(value, 'release review', ['verdict', 'reason', 'baseline', 'candidate'])
  const { verdict, reason } = row
  if ((verdict !== 'SHIP' && verdict !== 'HOLD') || typeof reason !== 'string' || !reason.trim() || reason.length > 450) {
    throw new Error('Invalid release verdict or reason')
  }
  const pointer = (raw: unknown) => {
    const ref = evalObject(raw, 'evidence reference', ['id', 'sha256'])
    if (!isEvalIdentifier(ref.id) || typeof ref.sha256 !== 'string' || ref.sha256.length !== 64 || !HASH.test(ref.sha256)) {
      throw new Error('Invalid evidence reference')
    }
    return { id: ref.id, sha256: ref.sha256 }
  }
  const baseline = pointer(row.baseline)
  const candidate = pointer(row.candidate)
  if (baseline.id === candidate.id) throw new Error('Dossier requires two different reports')
  return { verdict, reason, baseline, candidate }
}

function decodeDossierReport(value: unknown, expected: string) {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(EVAL_REPORT_MAX_BYTES / 3)) throw new Error('Invalid report attachment')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > EVAL_REPORT_MAX_BYTES || bytes.toString('base64') !== value || sha256(bytes) !== expected) {
    throw new Error('Report attachment failed its digest check')
  }
  const report = parseEvalReport(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (!report.ok) throw new Error('Report attachment failed eval validation')
  return report.report
}

export function verifyReleaseDossier(value: unknown) {
  const root = evalObject(value, 'dossier', ['schemaVersion', 'decisionId', 'approvalId', 'reviewedRevision', 'revisionAtExport', 'supersededAtExport', 'review', 'attachments'])
  if (root.schemaVersion !== 1 || !isEvalIdentifier(root.decisionId) || !isEvalIdentifier(root.approvalId) ||
    !isApprovalRevision(root.reviewedRevision) || !isApprovalRevision(root.revisionAtExport) ||
    (root.supersededAtExport !== undefined && typeof root.supersededAtExport !== 'boolean')) {
    throw new Error('Invalid dossier format or revisions')
  }
  const review = readReleaseReview(root.review)
  const files = evalObject(root.attachments, 'dossier attachments', ['baselineBase64', 'candidateBase64'])
  const baseline = decodeDossierReport(files.baselineBase64, review.baseline.sha256)
  const candidate = decodeDossierReport(files.candidateBase64, review.candidate.sha256)
  const comparison = compareEvalReports(baseline, candidate)
  if (!comparison.ok) throw new Error(comparison.reason)
  return {
    decisionId: root.decisionId, approvalId: root.approvalId, verdict: review.verdict,
    currentAtExport: root.reviewedRevision === root.revisionAtExport && root.supersededAtExport !== true,
    supersededAtExport: root.supersededAtExport === true,
    baselineRevision: baseline.target.revision, candidateRevision: candidate.target.revision,
    counts: comparison.counts,
  }
}
