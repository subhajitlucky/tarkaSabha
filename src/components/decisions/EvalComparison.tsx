'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field, Select, Textarea } from '@/components/ui/Field'
import { compareEvalReports } from '@/lib/eval-comparison'
import { parseEvalReport } from '@/lib/eval-report'
import type { EvidenceRecord } from '@/types'

type Comparison = Extract<ReturnType<typeof compareEvalReports>, { ok: true }>

function label(item: EvidenceRecord) {
  return item.quote.split('\n').slice(0, 3).join(' · ')
}

export function EvalComparison({ decisionId, reports, revision, canReview, onReviewRecorded }: {
  decisionId: string
  reports: EvidenceRecord[]
  revision: string | null
  canReview: boolean
  onReviewRecorded: () => Promise<void>
}) {
  const [baseline, setBaseline] = useState('')
  const [candidate, setCandidate] = useState('')
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [limit, setLimit] = useState(20)
  const [comparedRevision, setComparedRevision] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [recording, setRecording] = useState(false)
  const [feedback, setFeedback] = useState('')
  const available = (id: string) => reports.some((report) => report.id === id)
  const ready = available(baseline) && available(candidate) && baseline !== candidate
  const changes = comparison?.changes.filter((row) => row.kind !== 'unchanged') ?? []

  async function runComparison() {
    if (!ready || loading) return
    setLoading(true)
    setError('')
    setFeedback('')
    setComparison(null)
    setLimit(20)
    try {
      const [before, after] = await Promise.all([baseline, candidate].map(async (id) => {
        const response = await fetch(`/api/decisions/${decisionId}/eval-evidence/${id}`, { cache: 'no-store' })
        if (!response.ok) throw new Error('Could not read both attached reports.')
        const parsed = parseEvalReport(await response.text())
        if (!parsed.ok) throw new Error('An attached report could not be validated.')
        return parsed.report
      }))
      const result = compareEvalReports(before, after)
      if (!result.ok) setError(result.reason)
      else { setComparedRevision(revision); setComparison(result) }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not compare the reports.')
    } finally {
      setLoading(false)
    }
  }

  async function record(status: 'APPROVED' | 'REJECTED') {
    if (!canReview || !ready || !comparison || !comparedRevision || revision !== comparedRevision ||
      !reason.trim() || recording || loading) return
    setRecording(true)
    setError('')
    setFeedback('')
    try {
      const response = await fetch(`/api/decisions/${decisionId}/approvals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status, note: reason.trim(), revision: comparedRevision,
          releaseReview: { baselineId: baseline, candidateId: candidate },
        }),
      })
      const result = await response.json()
      if (!response.ok) {
        setError(result.error || 'Could not record the review.')
        if (response.status === 409) {
          setComparison(null)
          await onReviewRecorded()
        }
        return
      }
      setFeedback(status === 'APPROVED' ? 'Ship verdict recorded. Nothing was deployed.' : 'Hold verdict recorded.')
      setReason('')
      await onReviewRecorded()
    } catch {
      setError('Could not confirm the verdict. Check the approval history before retrying.')
    } finally {
      setRecording(false)
    }
  }

  if (reports.length < 2) return null
  return (
    <details className="mb-4 border border-line bg-surface">
      <summary className="cursor-pointer p-4 text-sm text-text">Compare attached eval reports</summary>
      <div className="space-y-3 border-t border-line p-4 text-sm">
        <Field label="Baseline report">
          <Select aria-label="Baseline report" value={baseline} disabled={loading || recording} onChange={(event) => { setBaseline(event.target.value); setComparison(null); setError(''); setFeedback(''); setReason('') }}>
            <option value="">Select a baseline</option>
            {reports.map((report) => <option key={report.id} value={report.id}>{label(report)}</option>)}
          </Select>
        </Field>
        <Field label="Candidate report">
          <Select aria-label="Candidate report" value={candidate} disabled={loading || recording} onChange={(event) => { setCandidate(event.target.value); setComparison(null); setError(''); setFeedback(''); setReason('') }}>
            <option value="">Select a candidate</option>
            {reports.map((report) => <option key={report.id} value={report.id}>{label(report)}</option>)}
          </Select>
        </Field>
        <Button type="button" onClick={runComparison} disabled={!ready || loading || recording}>{loading ? 'Comparing…' : 'Compare reports'}</Button>
        {error && <p role="alert">{error}</p>}
        {feedback && <p role="status">{feedback}</p>}
        {comparison && ready && (
          <div className="space-y-2">
            <p role="status">{comparison.counts.regression} regressions · {comparison.counts.improvement} improvements · {comparison.counts['coverage-change']} coverage changes · {comparison.counts.unchanged} unchanged</p>
            <p className="text-muted">Based on uploaded results. A missing result, skip, or error is not a pass.</p>
            {changes.length === 0 ? <p>No case outcomes changed.</p> : (
              <ul className="space-y-2">
                {changes.slice(0, limit).map((row) => (
                  <li key={row.id} className="break-words border-t border-line pt-2">
                    <strong>{row.id}</strong>: {row.baseline ?? 'not reported'} → {row.candidate ?? 'not reported'} ({row.kind.replace('-', ' ')})
                  </li>
                ))}
              </ul>
            )}
            {canReview && (
              <div className="space-y-3 border-t border-line pt-3">
                <Field label="Why ship or hold?" hint="This records your decision; it does not deploy or block a release.">
                  <Textarea aria-label="Why ship or hold?" value={reason} maxLength={450} disabled={recording} onChange={(event) => setReason(event.target.value)} />
                </Field>
                {comparedRevision && revision !== comparedRevision && <p role="status">The decision changed. Compare again before signing off.</p>}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" disabled={!reason.trim() || !comparedRevision || revision !== comparedRevision || recording} onClick={() => record('APPROVED')}>Record ship</Button>
                  <Button type="button" disabled={!reason.trim() || !comparedRevision || revision !== comparedRevision || recording} onClick={() => record('REJECTED')}>Record hold</Button>
                </div>
              </div>
            )}
            {changes.length > limit && <Button type="button" onClick={() => setLimit(limit + 20)}>Show 20 more</Button>}
          </div>
        )}
      </div>
    </details>
  )
}
