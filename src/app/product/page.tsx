import type { Metadata } from 'next'
import Link from 'next/link'
import { Button, buttonClasses } from '@/components/ui/Button'
import { Card, Rule } from '@/components/ui/Card'

export const metadata: Metadata = {
  title: 'How it works | Tarka Sabha',
  description:
    'See how a buyer’s technical team turns software audit findings into a documented acquisition recommendation.',
}

function AcquisitionExample() {
  return (
    <Card className="p-5 sm:p-7">
      <p className="eyebrow">Fictional acquisition example</p>
      <h2 className="mt-3 text-2xl leading-tight text-text">
        A pharma company wants to buy a smaller company.
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        The buyer’s engineers review the seller’s inventory software. They find a backup configuration,
        but no record showing that a backup was successfully restored.
      </p>
      <dl className="mt-5 divide-y divide-line border-y border-line text-sm">
        <div className="py-3">
          <dt className="font-semibold text-text">What goes in</dt>
          <dd className="mt-1 leading-relaxed text-muted">
            The engineers add the finding, relevant repository excerpts and the missing restore evidence.
          </dd>
        </div>
        <div className="py-3">
          <dt className="font-semibold text-text">What the buyer’s team decides</dt>
          <dd className="mt-1 leading-relaxed text-muted">
            “Pause the deal until the seller demonstrates a successful restore.”
          </dd>
        </div>
        <div className="py-3">
          <dt className="font-semibold text-text">What comes out</dt>
          <dd className="mt-1 leading-relaxed text-muted">
            A shareable report with the recommendation, supporting evidence, reviewer sign-offs, and what’s still open.
          </dd>
        </div>
      </dl>
    </Card>
  )
}

const SURFACES = [
  {
    number: '01',
    title: 'Decision record',
    body: 'The choice, the owner, the deal impact, the status, and the reasoning that belongs in the data room.',
    detail: 'Question · owner · impact · status',
  },
  {
    number: '02',
    title: 'Evidence ledger',
    body: 'Record a source path and quote, with a commit and SHA-256 hash where available. Manual decisions can start without evidence.',
    detail: 'Path · commit · quote · hash',
  },
  {
    number: '03',
    title: 'Approval trail',
    body: 'Who signed off, on which snapshot, and against which evidence. The trail survives personnel changes.',
    detail: 'Reviewer · snapshot · status',
  },
  {
    number: '04',
    title: 'Diligence dossier',
    body: 'A versioned, shareable record of what the workspace contains at a point in time — including what remains unresolved.',
    detail: 'Version · share link · expiry',
  },
]

const STEPS = [
  ['Bring the evidence', 'Add audit findings, test results, and relevant repository or document snapshots.'],
  ['Review it', 'Check whether each source supports the finding. AI can suggest items from the material provided, but a person reviews them.'],
  ['Record the recommendation', 'Document what the team recommends, why, who signed off, and what still needs checking.'],
  ['Share the report', 'Generate a versioned dossier for the buyer’s decision-makers.'],
]

export default function ProductPage() {
  return (
    <div>
      <section className="home-hero relative overflow-hidden border-b border-line">
        <div className="relative mx-auto grid max-w-[88rem] gap-12 px-5 py-16 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-14 lg:px-10 lg:py-24">
          <div className="rise">
            <p className="font-mono text-[0.62rem] uppercase tracking-[0.2em] text-accent">
              How it works
            </p>
            <h1 className="mt-5 max-w-xl text-[3.3rem] leading-[0.94] tracking-[-0.045em] text-text sm:text-7xl">
              Turn software audit findings into a deal recommendation.
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-muted">
              When you’re buying a company, your engineers review its software. Tarka Sabha gives
              them one place to record what they found, what they recommend, and why.
            </p>
            <p className="mt-4 max-w-lg border-l-2 border-accent pl-4 text-sm leading-relaxed text-muted">
              Tarka Sabha does not audit the whole codebase, certify that software is safe,
              or decide whether you should buy the company.
            </p>
            <div className="hero-actions mt-8">
              <Link href="/workspaces" className={buttonClasses({ variant: 'primary', size: 'lg' })}>
                Start a review
              </Link>
              <Link href="/diligence" className={buttonClasses({ size: 'lg' })}>
                See a sample report
              </Link>
            </div>
            <p className="mt-8 font-mono text-[0.6rem] uppercase tracking-[0.15em] text-subtle">
              Private by default · BYOK · Expiring shares
            </p>
          </div>

          <div className="rise mt-2 lg:mt-0" style={{ animationDelay: '120ms' }}>
            <AcquisitionExample />
          </div>
        </div>
      </section>

      <section className="border-b border-line bg-surface">
        <div className="mx-auto max-w-[88rem] px-5 py-16 sm:px-8 lg:px-10">
          <Rule label="What you get" className="mb-8" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SURFACES.map((surface) => (
              <Card key={surface.number} className="flex h-full flex-col">
                <p className="font-mono text-[0.62rem] text-accent">{surface.number}</p>
                <h2 className="mt-5 font-display text-2xl text-text">{surface.title}</h2>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-muted">{surface.body}</p>
                <p className="mt-5 border-t border-line pt-3 font-mono text-[0.58rem] uppercase tracking-[0.1em] text-subtle">
                  {surface.detail}
                </p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-bg">
        <div className="mx-auto grid max-w-[88rem] gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[0.75fr_1.25fr] lg:gap-16 lg:px-10">
          <div>
            <p className="eyebrow">Why a record</p>
            <h2 className="mt-4 max-w-md text-4xl leading-[1.02] text-text">
              A chat tells you what was discussed. A record tells you what was decided.
            </h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">
              The transcript is useful while the room is open. The decision, evidence, and approvals survive it.
            </p>
            <Link href="/diligence" className="mt-6 inline-block">
              <Button variant="secondary" size="sm">
                See the record →
              </Button>
            </Link>
          </div>

          <Card flush className="overflow-hidden self-start">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line font-mono text-[0.6rem] uppercase tracking-[0.14em] text-subtle">
                    <th className="px-5 py-3 font-normal">Chat log</th>
                    <th className="px-5 py-3 font-normal">Decision record</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Lives in a thread', 'Lives in a workspace'],
                    ['Says what was discussed', 'Records what was decided'],
                    ['No evidence coordinates', 'Path, commit, quote, and hash'],
                    ['Ends when the room closes', 'Survives as a versioned dossier'],
                    ['The loudest voice wins', 'The record names the owner and approval'],
                  ].map(([chat, record]) => (
                    <tr key={chat} className="border-b border-line last:border-b-0">
                      <td className="px-5 py-4 text-sm text-subtle">{chat}</td>
                      <td className="px-5 py-4 text-sm text-text">{record}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-[88rem] px-5 py-16 sm:px-8 lg:px-10">
          <Rule label="How a review works" className="mb-8" />
          <div className="grid gap-3 md:grid-cols-4">
            {STEPS.map(([title, body], index) => (
              <div key={title} className="border border-line bg-bg p-5">
                <p className="font-mono text-[0.62rem] text-accent">
                  {String(index + 1).padStart(2, '0')}
                </p>
                <h2 className="mt-6 font-display text-xl text-text">{title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-bg">
        <div className="mx-auto max-w-[88rem] px-5 py-16 sm:px-8 lg:px-10">
          <div className="grid gap-10 lg:grid-cols-[0.7fr_1.3fr]">
            <div>
              <p className="eyebrow">Model contract</p>
              <h2 className="mt-4 max-w-md text-4xl leading-[1.02] text-text">
                AI can suggest a finding. A reviewer decides whether it holds up.
              </h2>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">
                Extraction is bounded and citation-constrained. A candidate that cannot point to a
                snapshot does not enter the record.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                [
                  'Bounded input',
                  'Snapshots are capped by count and size; the prompt is capped at 45k characters.',
                ],
                [
                  'Cited output',
                  'Each candidate needs 1–3 snapshot citations. Unknown source IDs and uncited candidates are dropped.',
                ],
                [
                  'Human decision',
                  'The model only proposes. A reviewer confirms or rejects each candidate before it enters the record.',
                ],
              ].map(([title, body]) => (
                <div key={title} className="border border-line bg-surface p-5">
                  <h3 className="text-sm font-semibold text-text">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
                </div>
              ))}
            </div>
          </div>
          <p className="mt-8 max-w-3xl border-l-2 border-accent pl-4 text-sm leading-relaxed text-muted">
            It cannot prove runtime behavior, hosted platform settings, or code that was not
            ingested. Snapshot coverage and decision debt are visible limits, not hidden
            assumptions.
          </p>
        </div>
      </section>

      <section className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-[88rem] gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:px-10">
          <div>
            <p className="eyebrow">Trust by default</p>
            <h2 className="mt-4 max-w-xl text-4xl leading-[1.02] text-text">
              Diligence material stays private.
            </h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">
              Private workspaces, encrypted provider keys, expiring share links, and hashed dossiers.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ['Private by default', 'Access is scoped to workspace membership.'],
              ['BYOK', 'Keys are encrypted with AES-256-GCM.'],
              ['Hashed shares', 'Public links expire and are revocable.'],
              ['Readable limits', 'Every dossier states what it cannot prove.'],
            ].map(([title, body]) => (
              <div key={title} className="border border-line p-4">
                <p className="text-sm font-semibold text-text">{title}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
