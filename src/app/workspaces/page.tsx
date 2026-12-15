'use client'

import { FormEvent, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/AuthProvider'
import { Badge } from '@/components/ui/Badge'
import { Button, buttonClasses } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { BarList, MetricCard } from '@/components/ui/DataViz'
import { EmptyState, PageHeader } from '@/components/ui/EmptyState'
import { Input, Textarea } from '@/components/ui/Field'
import { formatDate } from '@/components/workspaces/format'
import { WorkspaceSummary } from '@/types'

const DAY = 86_400_000

function activitySignal(updatedAt: string, now: number) {
  const days = (now - new Date(updatedAt).getTime()) / DAY
  if (days <= 14) return { label: 'Active', tone: 'success' as const }
  if (days <= 45) return { label: 'Review', tone: 'accent' as const }
  return { label: 'Quiet', tone: 'outline' as const }
}

export default function WorkspacesPage() {
  const router = useRouter()
  const { isAuthenticated, isLoading: authLoading } = useAuth()
  const [now] = useState(() => Date.now())
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')

  const loading = authLoading || (isAuthenticated && !loaded)

  useEffect(() => {
    if (authLoading || !isAuthenticated) return

    let cancelled = false

    const loadWorkspaces = async () => {
      setLoaded(false)
      setLoadError('')
      try {
        const res = await fetch('/api/workspaces', { cache: 'no-store' })
        const data = await res.json().catch(() => null)

        if (cancelled) return

        if (!res.ok) {
          setLoadError(data?.error || 'Could not load your reviews.')
          setWorkspaces([])
          return
        }

        if (!Array.isArray(data)) {
          setLoadError('Could not load your reviews.')
          return
        }
        setWorkspaces(data)
      } catch (error) {
        console.error('Failed to fetch workspaces', error)
        if (!cancelled) setLoadError('Could not load your reviews.')
      } finally {
        if (!cancelled) setLoaded(true)
      }
    }

    loadWorkspaces()
    return () => {
      cancelled = true
    }
  }, [authLoading, isAuthenticated])

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreating(true)
    setFormError('')

    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description }),
      })
      const data = await res.json().catch(() => null)

      if (!res.ok) {
        setFormError(data?.error || 'Could not create the review.')
        return
      }

      if (typeof data?.id !== 'string' || !data.id) {
        setFormError('The review response could not be confirmed. Refresh before trying again.')
        return
      }

      router.push(`/workspaces/${encodeURIComponent(data.id)}`)
    } catch (error) {
      console.error('Failed to create workspace', error)
      setFormError('Could not create the review.')
    } finally {
      setCreating(false)
    }
  }

  const totalDecisions = workspaces.reduce(
    (total, workspace) => total + (workspace._count?.decisions ?? 0),
    0
  )
  const totalMembers = workspaces.reduce(
    (total, workspace) => total + (workspace._count?.memberships ?? 0),
    0
  )
  const activeReviews = workspaces.filter(
    (workspace) => (now - new Date(workspace.updatedAt).getTime()) / DAY <= 14
  ).length
  const latestActivity = workspaces.reduce<string | null>((latest, workspace) => {
    if (!latest) return workspace.updatedAt
    return new Date(workspace.updatedAt) > new Date(latest) ? workspace.updatedAt : latest
  }, null)
  const busiest = [...workspaces].sort(
    (a, b) => (b._count?.decisions ?? 0) - (a._count?.decisions ?? 0)
  )[0]
  const chartItems = [...workspaces]
    .sort((a, b) => (b._count?.decisions ?? 0) - (a._count?.decisions ?? 0))
    .slice(0, 6)
    .map((workspace, index) => ({
      label: workspace.name,
      value: workspace._count?.decisions ?? 0,
      meta: `${workspace._count?.decisions ?? 0} decision${(workspace._count?.decisions ?? 0) === 1 ? '' : 's'}`,
      color: `var(--chart-${(index % 5) + 1})`,
    }))

  const reviewForm = (
    <Card id="new-workspace" className="scroll-mt-24" tabIndex={-1}>
      <h2 className="text-2xl text-text">Start a review</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Name what you want to review. You can add evidence and reviewers next.
      </p>

      <form onSubmit={handleCreate} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="review-name" className="eyebrow block">Review name</label>
          <Input
            id="review-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Release the new AI model?"
            maxLength={120}
            required
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="review-description" className="eyebrow block">Description (optional)</label>
          <Textarea
            id="review-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What changed, and why does it need a review?"
            rows={4}
            maxLength={500}
          />
        </div>

        {formError && (
          <p role="alert" className="text-xs text-danger">
            {formError}
          </p>
        )}

        <Button
          type="submit"
          variant="primary"
          className="w-full"
          disabled={creating || name.trim().length === 0}
        >
          {creating ? 'Creating…' : 'Create review'}
        </Button>
      </form>
    </Card>
  )

  return (
    <div className="mx-auto max-w-[90rem] px-5 py-10">
      <PageHeader
        title="Reviews"
        lede="Decide what to ship, record the evidence, and keep the reasoning in one place."
        actions={
          isAuthenticated && !loading && !loadError && workspaces.length > 0 ? (
            <Link href="#new-workspace" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
              Start a review
            </Link>
          ) : undefined
        }
      />

      {loading ? (
        <p className="py-20 text-center font-mono text-xs uppercase tracking-[0.14em] text-subtle">
          Loading…
        </p>
      ) : !isAuthenticated ? (
        <EmptyState
          title="Sign in to open your reviews"
          description="Sign in to create a private review, or try the practice sample first."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link href="/login?callbackUrl=/workspaces" className={buttonClasses({ variant: 'primary' })}>
                Sign in
              </Link>
              <Link href="/review-sample" className={buttonClasses()}>Try a sample</Link>
            </div>
          }
        />
      ) : loadError ? (
        <Card><p role="alert" className="text-sm text-danger">{loadError}</p></Card>
      ) : workspaces.length === 0 ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
          <Card className="bg-surface-2/40">
            <p className="eyebrow">Get started</p>
            <h2 className="mt-2 text-3xl text-text">What needs a decision?</h2>
            <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted">
              Start a private review for a change you’re considering, or practice deciding whether to ship a new AI model.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <Link href="#new-workspace" className={buttonClasses({ variant: 'primary' })}>Start a review</Link>
              <Link href="/review-sample" className={buttonClasses()}>Try a sample</Link>
            </div>
            <p className="mt-4 text-xs text-muted">The sample uses fictional data and won’t change your reviews.</p>
          </Card>
          {reviewForm}
        </div>
      ) : (
        <>
          <div className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Reviews"
              value={workspaces.length}
              accent="var(--chart-1)"
              detail={`${activeReviews} active in the last 14 days`}
            />
            <MetricCard
              label="Decisions"
              value={totalDecisions}
              accent="var(--chart-2)"
              detail={
                workspaces.length
                  ? `${(totalDecisions / workspaces.length).toFixed(1)} per review`
                  : 'No decisions recorded yet'
              }
            />
            <MetricCard
              label="Team seats"
              value={totalMembers}
              accent="var(--chart-3)"
              detail={`Across ${workspaces.length} review${workspaces.length === 1 ? '' : 's'}`}
            />
            <MetricCard
              label="Latest activity"
              value={latestActivity ? formatDate(latestActivity) : '—'}
              accent="var(--chart-4)"
              detail={busiest ? `Busiest: ${busiest.name}` : 'No review activity yet'}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="min-w-0 space-y-6">
              <Card>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="eyebrow">Portfolio pulse</p>
                    <h2 className="mt-2 text-2xl text-text">
                      Decision volume by review
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-subtle">{totalDecisions} total</span>
                </div>

                  <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(14rem,0.7fr)]">
                    <BarList items={chartItems} />
                    <div className="border-t border-line pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                      <p className="eyebrow">Reading the desk</p>
                      <div className="mt-3 space-y-4 text-sm">
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-muted">Active reviews</span>
                          <span className="text-xl text-text">
                            {activeReviews}/{workspaces.length}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-muted">Decisions per review</span>
                          <span className="text-xl text-text">
                            {(totalDecisions / Math.max(1, workspaces.length)).toFixed(1)}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-muted">Team seats</span>
                          <span className="text-xl text-text">{totalMembers}</span>
                        </div>
                      </div>
                    </div>
                  </div>
              </Card>

              <Card flush className="overflow-hidden">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-5">
                  <div>
                    <p className="eyebrow">Review list</p>
                    <h2 className="mt-2 text-2xl text-text">
                      Your reviews
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-subtle">{workspaces.length} matter{workspaces.length === 1 ? '' : 's'}</span>
                </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-line font-mono text-[0.6rem] uppercase tracking-[0.14em] text-subtle">
                          <th className="px-5 py-3 font-normal">Review</th>
                          <th className="px-4 py-3 font-normal">Decisions</th>
                          <th className="px-4 py-3 font-normal">Members</th>
                          <th className="px-4 py-3 font-normal">Updated</th>
                          <th className="px-5 py-3 font-normal">Signal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {workspaces.map((workspace, index) => {
                          const signal = activitySignal(workspace.updatedAt, now)
                          return (
                            <tr
                              key={workspace.id}
                              className="group border-b border-line transition-colors last:border-b-0 hover:bg-surface-2"
                            >
                              <td className="max-w-[28rem] px-5 py-4">
                                <div className="flex items-baseline gap-3">
                                  <span className="font-mono text-[0.62rem] text-accent">
                                    {String(index + 1).padStart(2, '0')}
                                  </span>
                                  <div className="min-w-0">
                                    <Link
                                      href={`/workspaces/${workspace.id}`}
                                      className="break-words text-xl leading-tight text-text transition-colors group-hover:text-accent"
                                    >
                                      {workspace.name}
                                    </Link>
                                    <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
                                      {workspace.description || 'No description recorded.'}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-4 font-mono text-sm text-text">
                                {workspace._count?.decisions ?? 0}
                              </td>
                              <td className="px-4 py-4 font-mono text-sm text-text">
                                {workspace._count?.memberships ?? 1}
                              </td>
                              <td className="whitespace-nowrap px-4 py-4 font-mono text-[0.62rem] uppercase tracking-[0.08em] text-subtle">
                                {formatDate(workspace.updatedAt)}
                              </td>
                              <td className="px-5 py-4">
                                <Badge tone={signal.tone}>{signal.label}</Badge>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
              </Card>
            </div>

            <aside className="space-y-6">
              {reviewForm}
              <Card>
                <p className="eyebrow">What a review holds</p>
                <ul className="mt-4 space-y-3 text-xs leading-relaxed text-muted">
                  <li className="flex gap-3">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-accent" />
                    Decisions, owners, and impact.
                  </li>
                  <li className="flex gap-3">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-accent" />
                    Evidence with paths, commits, quotes, and hashes.
                  </li>
                  <li className="flex gap-3">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-accent" />
                    Approvals, pins, and versioned dossiers.
                  </li>
                </ul>
              </Card>
            </aside>
          </div>
        </>
      )}
    </div>
  )
}
