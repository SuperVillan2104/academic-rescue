import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../lib/googleOAuth';

export function LoginPage() {
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get('next') ?? undefined;

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleGoogleLogin() {
    if (loading) return;
    setErrorMessage(null);
    setLoading(true);
    try {
      await signInWithGoogle(nextPath);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : 'Unable to start Google sign-in.';
      setErrorMessage(raw);
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#09090B] px-4 py-12 text-[#FAFAFA]">
      <div className="w-full max-w-md">
        <Link
          to="/"
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition hover:text-[#FAFAFA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Back to home
        </Link>

        <div className="rounded-2xl border border-white/[0.08] bg-[#111114] p-8">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#D4FF33] text-[#09090B]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <span className="text-sm font-semibold tracking-tight text-[#FAFAFA]">
                Academic Rescue
              </span>
              <p className="font-mono text-[11px] text-zinc-500">
                PROACTIVE DEADLINE ENGINE
              </p>
            </div>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-[#FAFAFA]">
            One click. Deadlines handled.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Continue with Google to sync your Classroom courses, track live countdowns,
            and generate review-ready DOCX and PDF drafts before anything is late.
          </p>

          {errorMessage && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="mt-6">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogleLogin()}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#D4FF33] px-4 py-3 text-sm font-semibold text-[#09090B] transition hover:bg-[#c6f020] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4FF33] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#09090B]" strokeWidth={1.75} />
              ) : (
                <GoogleOfficialLogo />
              )}
              {loading ? 'Redirecting to Google...' : 'Continue with Google'}
            </button>
          </div>

          <ul className="mt-6 space-y-2 border-t border-white/[0.08] pt-5 text-xs text-zinc-400">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#D4FF33]" strokeWidth={1.75} />
              Read-only Classroom access — never auto-submits your work.
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#D4FF33]" strokeWidth={1.75} />
              Link a separate university @edu Classroom account anytime in Settings.
            </li>
          </ul>
        </div>
      </div>
    </main>
  );
}

function GoogleOfficialLogo() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#09090B"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#09090B"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#09090B"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#09090B"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}
