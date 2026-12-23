import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import {
  extractEdgeFunctionError,
  getActiveSession,
  invokeLambda,
  type FunctionErrorPayload,
} from '../lib/backend';
import {
  consumeLoginNextPath,
  getGoogleOAuthRedirectUri,
  verifyAndConsumeOAuthState,
} from '../lib/googleOAuth';

const SYNC_WAIT_TIMEOUT_MS = 5000;

async function triggerNonBlockingSync(): Promise<{ timedOut: boolean; error: string | null }> {
  const syncPromise = invokeLambda<{ success?: boolean }>('sync-classroom', {})
    .then(async ({ data, error }) => {
      if (error || data?.error) {
        return {
          timedOut: false,
          error: await extractEdgeFunctionError(
            error,
            data,
            'Initial Classroom sync encountered an error.',
          ),
        };
      }
      return { timedOut: false, error: null };
    })
    .catch((err: unknown) => ({
      timedOut: false,
      error: err instanceof Error ? err.message : 'Initial Classroom sync failed.',
    }));

  const timeoutPromise = new Promise<{ timedOut: boolean; error: string | null }>((resolve) => {
    window.setTimeout(() => resolve({ timedOut: true, error: null }), SYNC_WAIT_TIMEOUT_MS);
  });

  return Promise.race([syncPromise, timeoutPromise]);
}

export function OAuthCallbackPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const hasStartedRef = useRef(false);

  const [statusMessage, setStatusMessage] = useState('Completing sign-in...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (hasStartedRef.current) {
      return;
    }
    hasStartedRef.current = true;

    async function completeCallbackFlow() {
      const oauthError = searchParams.get('error');
      const oauthErrorDesc = searchParams.get('error_description');
      if (oauthError) {
        setErrorMessage(
          oauthErrorDesc || `Google authorization was cancelled or denied (${oauthError}).`,
        );
        return;
      }

      const code = searchParams.get('code');
      const returnedState = searchParams.get('state');

      // Path A: Explicit Google Classroom authorization code flow (secondary @edu account or manual connect)
      if (code && returnedState) {
        const dedupeKey = `oauth_processed_${returnedState}`;
        if (window.sessionStorage.getItem(dedupeKey)) {
          navigate('/dashboard', { replace: true });
          return;
        }
        window.sessionStorage.setItem(dedupeKey, '1');

        const { valid, returnTo } = verifyAndConsumeOAuthState(returnedState);
        if (!valid) {
          setErrorMessage(
            'Security state verification failed. Please start the Classroom connection again.',
          );
          return;
        }

        const session = await getActiveSession();
        if (!session) {
          setErrorMessage('Your Academic Rescue session expired. Please sign in again.');
          return;
        }

        setStatusMessage('Connecting Google Classroom...');
        const { data: connectData, error: connectError } = await invokeLambda<
          { success?: boolean } & FunctionErrorPayload
        >('connect-classroom', {
          code,
          redirectUri: getGoogleOAuthRedirectUri(),
        });

        if (connectError || connectData?.error) {
          setErrorMessage(
            await extractEdgeFunctionError(
              connectError,
              connectData,
              'Failed to connect Google Classroom.',
            ),
          );
          return;
        }

        setStatusMessage('Syncing courses and assignments...');
        const syncResult = await triggerNonBlockingSync();
        setCompleted(true);

        if (syncResult.timedOut) {
          navigate(`${returnTo}?sync=pending`, { replace: true });
          return;
        }
        if (syncResult.error) {
          navigate(`${returnTo}?sync=partial`, { replace: true });
          return;
        }

        navigate(returnTo, { replace: true });
        return;
      }

      // Path B: Amplify Gen 3 Better Auth Google sign-in callback
      setStatusMessage('Verifying your Google account...');
      let session = await getActiveSession();
      if (!session) {
        await new Promise((resolve) => window.setTimeout(resolve, 600));
        session = await getActiveSession();
      }

      if (!session) {
        setErrorMessage('Could not establish a Google sign-in session. Please try again.');
        return;
      }

      // Best-effort automatic Classroom sync without blocking entry if Classroom isn't linked yet
      setStatusMessage('Checking Classroom sync...');
      const syncResult = await triggerNonBlockingSync();
      setCompleted(true);

      const nextDestination = consumeLoginNextPath();
      if (syncResult.timedOut) {
        navigate(`${nextDestination}?sync=pending`, { replace: true });
        return;
      }
      navigate(nextDestination, { replace: true });
    }

    void completeCallbackFlow();
  }, [navigate, searchParams]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#09090B] px-4 text-[#FAFAFA]">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#111114] p-8 text-center">
        {errorMessage ? (
          <div className="space-y-4">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-400">
              <AlertCircle className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <h1 className="text-base font-semibold text-[#FAFAFA]">
              Sign-in Needs Attention
            </h1>
            <p className="text-sm leading-relaxed text-zinc-400">{errorMessage}</p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={() => navigate('/login', { replace: true })}
                className="inline-flex items-center justify-center rounded-lg bg-[#D4FF33] px-4 py-2.5 text-xs font-semibold text-[#09090B] transition hover:bg-[#c6f020]"
              >
                Back to Sign In
              </button>
              <button
                type="button"
                onClick={() => navigate('/dashboard', { replace: true })}
                className="inline-flex items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181B] px-4 py-2 text-xs font-medium text-[#FAFAFA] transition hover:bg-[#222226]"
              >
                Continue to Dashboard
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-[#18181B] text-[#D4FF33]">
              {completed ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-400" strokeWidth={1.75} />
              ) : (
                <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.75} />
              )}
            </div>
            <h1 className="text-base font-semibold text-[#FAFAFA]">
              Academic Rescue
            </h1>
            <p className="font-mono text-xs text-zinc-400">{statusMessage}</p>
          </div>
        )}
      </div>
    </main>
  );
}
