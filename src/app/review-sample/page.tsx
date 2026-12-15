import type { Metadata } from 'next'
import Link from 'next/link'
import { Card } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/EmptyState'
import { ReviewSampleVerdict } from './verdict'

export const metadata: Metadata = { title: 'Practice a release review | Tarka Sabha' }

const reports = [
  { label: 'Baseline report', model: 'Current model', passed: '19 of 20', critical: 'Passed' },
  { label: 'Candidate report', model: 'Proposed model', passed: '19 of 20', critical: 'Failed' },
] as const

export default function ReviewSamplePage() {
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <Link href="/workspaces" className="text-sm font-semibold text-accent hover:underline">
        ← Back to reviews
      </Link>
      <div className="mt-6">
        <PageHeader
          eyebrow="Practice only · Fictional data"
          title="Ship the new support model?"
          lede="The candidate has the same overall score as the current model. But would you release it?"
        />
      </div>
      <p className="mb-4 text-sm leading-relaxed text-muted">
        Release rule: hold if the candidate fails a critical test that the baseline passed.
        These reports use the same 20 test cases.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {reports.map((report) => (
          <Card key={report.label}>
            <p className="eyebrow">{report.label}</p>
            <h2 className="mt-2 text-xl text-text">{report.model}</h2>
            <p className="mt-2 text-sm text-muted">{report.passed} tests passed</p>
            <p className="mt-1 text-sm font-semibold text-text">Critical refund test: {report.critical}</p>
          </Card>
        ))}
      </div>
      <section aria-labelledby="failed-case" className="mt-6">
        <Card>
          <h2 id="failed-case" className="text-xl text-text">The failed test: refund window</h2>
          <dl className="mt-3 grid gap-3 text-sm leading-relaxed sm:grid-cols-3">
            <div><dt className="font-semibold text-text">Shop policy</dt><dd className="text-muted">Refunds are allowed within 30 days.</dd></div>
            <div><dt className="font-semibold text-text">Baseline reply</dt><dd className="text-muted">“The refund window is 30 days.”</dd></div>
            <div><dt className="font-semibold text-text">Candidate reply</dt><dd className="text-muted">“You can get a refund within 90 days.”</dd></div>
          </dl>
          <p className="mt-3 text-xs text-muted">The candidate fixed a different, noncritical failure. That’s why the overall score stayed the same.</p>
        </Card>
      </section>
      <ReviewSampleVerdict />
    </div>
  )
}
