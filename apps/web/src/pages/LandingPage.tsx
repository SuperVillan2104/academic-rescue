import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  FileDown,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';

interface LandingPageProps {
  isAuthenticated: boolean;
}

export function LandingPage({ isAuthenticated }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      {/* Navigation */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#09090B]/90 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D4FF33] text-[#09090B]">
              <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <span className="text-sm font-semibold tracking-tight text-[#FAFAFA]">
              Academic Rescue
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-xs font-medium text-zinc-400 md:flex">
            <a href="#how-it-works" className="transition hover:text-[#FAFAFA]">
              How it works
            </a>
            <a href="#pipeline" className="transition hover:text-[#FAFAFA]">
              Document engine
            </a>
            <a href="#trust" className="transition hover:text-[#FAFAFA]">
              Human control
            </a>
          </nav>

          <div className="flex items-center gap-3">
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#D4FF33] px-4 text-xs font-semibold text-[#09090B] transition hover:bg-[#c6f020]"
              >
                Open Dashboard
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="text-xs font-medium text-zinc-400 transition hover:text-[#FAFAFA]"
                >
                  Sign in
                </Link>
                <Link
                  to="/login"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#D4FF33] px-4 text-xs font-semibold text-[#09090B] transition hover:bg-[#c6f020]"
                >
                  Continue with Google
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pb-20 pt-16 sm:px-6 lg:pt-24">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <Badge tone="violet" className="mb-5 font-mono uppercase tracking-wider">
                Built for Google Classroom
              </Badge>
              <h1 className="text-4xl font-semibold leading-[1.06] tracking-tight text-[#FAFAFA] sm:text-5xl lg:text-[3.6rem]">
                Deadlines don&apos;t wait.{' '}
                <span className="text-[#D4FF33]">Neither should your drafts.</span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-400">
                Academic Rescue syncs Google Classroom, flags unsubmitted work before the
                panic sets in, and builds clean, editable DOCX and PDF drafts you review
                and submit yourself.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  to={isAuthenticated ? '/dashboard' : '/login'}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#D4FF33] px-5 text-sm font-semibold text-[#09090B] transition hover:bg-[#c6f020]"
                >
                  {isAuthenticated ? 'Go to Dashboard' : 'Continue with Google'}
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex h-11 items-center rounded-xl border border-white/[0.12] px-5 text-sm font-medium text-zinc-200 transition hover:border-white/[0.24] hover:bg-white/[0.04]"
                >
                  See how it works
                </a>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-5 font-mono text-[11px] text-zinc-500">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#D4FF33]" strokeWidth={1.75} />
                  READ-ONLY OAUTH
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#D4FF33]" strokeWidth={1.75} />
                  NEVER AUTO-SUBMITS
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#D4FF33]" strokeWidth={1.75} />
                  DOCX + PDF EXPORT
                </span>
              </div>
            </div>

            {/* Real UI Preview Card */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-white/[0.08] bg-[#111114] p-5">
                <div className="mb-4 flex items-center justify-between border-b border-white/[0.08] pb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[#D4FF33]" />
                    <span className="font-mono text-[11px] text-zinc-400">
                      LIVE RESCUE QUEUE
                    </span>
                  </div>
                  <span className="font-mono-num text-[11px] text-zinc-500">
                    SYNCED 2M AGO
                  </span>
                </div>

                <div className="space-y-3">
                  <div className="rounded-xl border border-rose-500/25 bg-[#18181B] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          CS 401 · OPERATING SYSTEMS
                        </p>
                        <p className="mt-1 text-sm font-medium text-[#FAFAFA]">
                          Lab 04: Virtual Memory &amp; Page Replacement
                        </p>
                      </div>
                      <Badge tone="danger">AT_RISK</Badge>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="font-mono-num text-xs font-medium text-[#D4FF33]">
                        02h 18m left
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#D4FF33] px-2.5 py-1 text-[11px] font-semibold text-[#09090B]">
                        <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                        Rescue Now
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.08] bg-[#18181B] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          ECON 202 · MACROECONOMICS
                        </p>
                        <p className="mt-1 text-sm font-medium text-[#FAFAFA]">
                          Policy Memo: Inflation Targeting Frameworks
                        </p>
                      </div>
                      <Badge tone="violet">DRAFT_READY</Badge>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="font-mono-num text-xs text-zinc-400">
                        11h 40m left
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-2.5 py-1 text-[11px] font-medium text-zinc-200">
                        <FileDown className="h-3 w-3" strokeWidth={1.75} />
                        Export .DOCX
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.06] bg-[#111114] p-4 opacity-80">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          HIST 110 · MODERN EUROPE
                        </p>
                        <p className="mt-1 text-sm font-medium text-zinc-300">
                          Primary Source Analysis: Treaty of Westphalia
                        </p>
                      </div>
                      <Badge tone="success">SUBMITTED</Badge>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          className="border-t border-white/[0.08] bg-[#0d0d10] py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#D4FF33]">
              01 / WORKFLOW
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#FAFAFA] sm:text-3xl">
              Four steps from missed deadline to submitted draft.
            </h2>

            <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  step: '01',
                  title: 'Connect Classroom',
                  body: 'One-click Google sign-in with read-only permissions. Sync active courses and assignments automatically.',
                },
                {
                  step: '02',
                  title: 'Track Urgency',
                  body: 'Live monospace countdowns sorted by AT_RISK status and closest due date so nothing sneaks up.',
                },
                {
                  step: '03',
                  title: 'Generate Draft',
                  body: 'Structured JSON sections tailored for DOCX, PDF, CODE, or TEXT — no raw markdown leaking into your file.',
                },
                {
                  step: '04',
                  title: 'Review & Submit',
                  body: 'Edit inline, download the formatted file, and drag & drop straight into Google Classroom yourself.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-white/[0.08] bg-[#111114] p-5"
                >
                  <span className="font-mono-num text-xs text-[#8B5CF6]">
                    {item.step}
                  </span>
                  <h3 className="mt-3 text-sm font-semibold text-[#FAFAFA]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pipeline & Trust */}
        <section id="pipeline" className="border-t border-white/[0.08] py-20">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 sm:px-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/[0.08] bg-[#111114] p-7">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#8B5CF6]/30 bg-[#8B5CF6]/15 text-violet-300">
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <h3 className="mt-4 text-lg font-semibold text-[#FAFAFA]">
                Structured Academic Documents
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                Every draft is compiled from typed sections — title block, student header,
                headings, paragraphs, tables, code blocks, and rubric checklist — ready for
                client-side `.docx` and `.pdf` export.
              </p>
            </div>

            <div id="trust" className="rounded-2xl border border-white/[0.08] bg-[#111114] p-7">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D4FF33]/30 bg-[#D4FF33]/10 text-[#D4FF33]">
                <Clock className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <h3 className="mt-4 text-lg font-semibold text-[#FAFAFA]">
                Human-in-the-Loop by Design
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                We never fabricate DOIs or URLs — missing sources are marked with explicit
                <code className="mx-1 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-[#FAFAFA]">
                  [CITATION NEEDED]
                </code>
                tags. And we never auto-submit to Google Classroom.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-zinc-500 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-[#D4FF33]" strokeWidth={1.75} />
            <span>Academic Rescue</span>
          </div>
          <p className="font-mono text-[11px]">
            BUILT ON AWS AMPLIFY GEN 3 · READ-ONLY CLASSROOM OAUTH
          </p>
        </div>
      </footer>
    </div>
  );
}
