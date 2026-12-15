'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button, buttonClasses } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'

type Verdict = 'Ship' | 'Hold'

export function ReviewSampleVerdict() {
  const [choice, setChoice] = useState<Verdict | null>(null)

  return (
    <section aria-labelledby="practice-verdict" className="mt-6">
      <Card>
        <h2 id="practice-verdict" className="text-xl text-text">What would you decide?</h2>
        <p className="mt-2 text-sm text-muted">Your practice choice isn’t saved to an account or review.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {(['Ship', 'Hold'] as const).map((verdict) => (
            <Button key={verdict} aria-pressed={choice === verdict} onClick={() => setChoice(verdict)}>
              {verdict}
            </Button>
          ))}
        </div>
        <div role="status" className="mt-4 text-sm leading-relaxed text-text">
          {choice && (
            <p>
              <strong>{choice === 'Hold' ? 'Hold fits the release rule.' : 'The release rule calls for Hold.'}</strong>{' '}
              The candidate introduced a critical refund-policy error. Fix it, rerun the same tests, then review the new evidence.
            </p>
          )}
        </div>
        {choice && (
          <Link href="/workspaces#new-workspace" className={buttonClasses({ variant: 'primary', className: 'mt-4' })}>
            Start a real review
          </Link>
        )}
      </Card>
    </section>
  )
}
