import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  getDefaultModelForProvider,
  listModelsForProvider,
  type AIProviderId,
  type AIUsageMode,
} from '@academic-rescue/shared';
import {
  backend,
  extractEdgeFunctionError,
  getActiveSession,
  invokeLambda,
  type ConnectedAccountRow,
  type UserPreferencesRow,
} from '../lib/backend';
import { buildGoogleClassroomAuthUrl } from '../lib/googleOAuth';
import {
  connectAIProvider,
  disconnectAIProvider,
  fetchAISettings,
  fetchAIUsageSummary,
  saveAIPreferences,
  type AIUsageSummary,
  type AIUserPreferencesSummary,
  type MaskedProviderConnection,
} from '../lib/ai/client';
import { AppShell } from '../components/AppShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

const PROVIDER_META: Record<
  AIProviderId,
  { name: string; subtitle: string; keyPlaceholder: string }
> = {
  gemini: {
    name: 'Google Gemini',
    subtitle: 'Gemini 3.5 Flash-Lite, 3.6 Flash, 3.8 Flash',
    keyPlaceholder: 'AIzaSy...',
  },
  anthropic: {
    name: 'Anthropic Claude',
    subtitle: 'Claude Sonnet 4, Claude 3.5 Haiku',
    keyPlaceholder: 'sk-ant-api03-...',
  },
  openai: {
    name: 'OpenAI',
    subtitle: 'GPT-4.1, GPT-4.1 Mini, GPT-4o Mini',
    keyPlaceholder: 'sk-proj-...',
  },
};

export function SettingsPage() {
  const [userEmail, setUserEmail] = useState<string>('');
  const [accounts, setAccounts] = useState<ConnectedAccountRow[]>([]);
  const [prefs, setPrefs] = useState<UserPreferencesRow | null>(null);

  const [aiConnections, setAiConnections] = useState<MaskedProviderConnection[]>([]);
  const [aiPrefs, setAiPrefs] = useState<AIUserPreferencesSummary>({
    ai_mode: 'built_in',
    preferred_ai_provider: 'gemini',
    preferred_ai_model: 'gemini-3.5-flash-lite',
    built_in_monthly_limit: 25,
  });
  const [usageSummary, setUsageSummary] = useState<AIUsageSummary | null>(null);
  const [configuringProvider, setConfiguringProvider] = useState<AIProviderId | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [connectingAi, setConnectingAi] = useState(false);
  const [savingAiMode, setSavingAiMode] = useState(false);

  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [syncingAccountId, setSyncingAccountId] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setErrorMessage(null);
    const session = await getActiveSession();

    if (!session) {
      setLoading(false);
      return;
    }

    const userId = session.user.id;
    setUserEmail(session.user.email ?? '');

    const [accountsRes, prefsRes] = await Promise.all([
      backend
        .from('connected_accounts')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
      backend.from('user_preferences').select('*').eq('user_id', userId).maybeSingle(),
    ]);

    if (accountsRes.error) setErrorMessage(accountsRes.error.message);
    setAccounts((accountsRes.data as ConnectedAccountRow[] | null) ?? []);
    if (prefsRes.data) setPrefs(prefsRes.data as UserPreferencesRow);

    try {
      const [aiSettings, usage] = await Promise.all([
        fetchAISettings(),
        fetchAIUsageSummary(),
      ]);
      setAiConnections(aiSettings.connections);
      setAiPrefs(aiSettings.preferences);
      setUsageSummary(usage);
    } catch {
      // Lambda endpoints may not yet be deployed; fall back gracefully
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  function openConfigureProvider(provider: AIProviderId) {
    const existing = aiConnections.find((c) => c.provider === provider);
    setConfiguringProvider(provider);
    setApiKeyInput('');
    setModelInput(existing?.selected_model || getDefaultModelForProvider(provider));
    setErrorMessage(null);
  }

  async function handleConnectProvider(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configuringProvider) return;
    setConnectingAi(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      await connectAIProvider({
        provider: configuringProvider,
        apiKey: apiKeyInput,
        selectedModel: modelInput,
      });
      setStatusMessage(
        `${PROVIDER_META[configuringProvider].name} validated, encrypted, and connected.`,
      );
      setConfiguringProvider(null);
      setApiKeyInput('');
      await loadSettings();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to connect provider.');
    } finally {
      setConnectingAi(false);
    }
  }

  async function handleDisconnectProvider(provider: AIProviderId) {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await disconnectAIProvider(provider);
      setStatusMessage(`${PROVIDER_META[provider].name} disconnected and key deleted.`);
      if (aiPrefs.ai_mode === 'byok' && aiPrefs.preferred_ai_provider === provider) {
        await saveAIPreferences({
          aiMode: 'built_in',
          provider: 'gemini',
          selectedModel: 'gemini-3.5-flash-lite',
        });
      }
      await loadSettings();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to disconnect provider.');
    }
  }

  async function handleSaveAiMode(
    nextMode: AIUsageMode,
    nextProvider: AIProviderId,
    nextModel: string,
  ) {
    setSavingAiMode(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await saveAIPreferences({
        aiMode: nextMode,
        provider: nextProvider,
        selectedModel: nextModel,
      });
      setAiPrefs((prev) => ({
        ...prev,
        ai_mode: nextMode,
        preferred_ai_provider: nextProvider,
        preferred_ai_model: nextModel,
      }));
      setStatusMessage('AI mode and default model updated.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update AI mode.');
    } finally {
      setSavingAiMode(false);
    }
  }

  function handleLinkAnotherAccount() {
    setErrorMessage(null);
    try {
      const url = buildGoogleClassroomAuthUrl({
        selectAccount: true,
        returnTo: '/settings',
      });
      window.location.assign(url);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to start account linking.',
      );
    }
  }

  async function handleSyncAccount(accountId: string) {
    setSyncingAccountId(accountId);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const { data, error } = await invokeLambda<{
        success?: boolean;
        syncedCourses?: number;
        syncedAssignments?: number;
      }>('sync-classroom', {});

      if (error || data?.error) {
        setErrorMessage(
          await extractEdgeFunctionError(error, data, 'Classroom synchronization failed.'),
        );
      } else {
        setStatusMessage(
          `Synced ${data?.syncedCourses ?? 0} courses and ${data?.syncedAssignments ?? 0} assignments.`,
        );
        await loadSettings();
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncingAccountId(null);
    }
  }

  async function handleDisconnectAccount(account: ConnectedAccountRow) {
    setDisconnectingId(account.id);
    setErrorMessage(null);
    setStatusMessage(null);

    const { error } = await backend
      .from('connected_accounts')
      .delete()
      .eq('id', account.id);

    if (error) {
      setErrorMessage(`Failed to disconnect account: ${error.message}`);
    } else {
      setAccounts((prev) => prev.filter((item) => item.id !== account.id));
      setStatusMessage(
        `Disconnected ${account.provider_email ?? 'Classroom account'}. Your login session remains active.`,
      );
    }
    setDisconnectingId(null);
  }

  async function handleSavePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!prefs) return;
    setSavingPrefs(true);
    setErrorMessage(null);
    setStatusMessage(null);

    const { error } = await backend
      .from('user_preferences')
      .update({
        global_rescue_enabled: prefs.global_rescue_enabled,
        default_rescue_minutes_before: prefs.default_rescue_minutes_before,
        academic_level: prefs.academic_level,
        default_citation_style: prefs.default_citation_style,
        preferred_export_format: prefs.preferred_export_format,
      })
      .eq('user_id', prefs.user_id);

    if (error) {
      setErrorMessage(`Failed to save preferences: ${error.message}`);
    } else {
      setStatusMessage('Preferences saved.');
    }
    setSavingPrefs(false);
  }

  const connectionByProvider = new Map<AIProviderId, MaskedProviderConnection>();
  for (const conn of aiConnections) {
    connectionByProvider.set(conn.provider, conn);
  }

  return (
    <AppShell activeSection="settings" userEmail={userEmail}>
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#FAFAFA] sm:text-3xl">
            Settings &amp; AI Providers
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Configure Built-in AI or Bring Your Own Key (BYOK), linked Google Classroom
            accounts, and academic formatting defaults.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{errorMessage}</span>
          </div>
        )}

        {statusMessage && (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* AI Usage Mode & Providers */}
        <section id="ai-providers" className="rounded-xl border border-white/[0.08] bg-[#111114] p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#D4FF33]" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-[#FAFAFA]">AI Provider &amp; Usage Mode</h2>
            </div>
            {savingAiMode && (
              <span className="font-mono-num text-[11px] text-zinc-500">Saving...</span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() =>
                void handleSaveAiMode('built_in', 'gemini', 'gemini-3.5-flash-lite')
              }
              className={`rounded-xl border p-4 text-left transition ${
                aiPrefs.ai_mode === 'built_in'
                  ? 'border-[#D4FF33]/50 bg-[#D4FF33]/5'
                  : 'border-white/[0.08] bg-[#18181B] hover:border-white/[0.16]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#FAFAFA]">Built-in AI</span>
                <Badge tone="lime">
                  {usageSummary
                    ? `${usageSummary.builtInRemaining}/${usageSummary.builtInLimit} left`
                    : `${aiPrefs.built_in_monthly_limit}/mo`}
                </Badge>
              </div>
              <p className="mt-1.5 text-xs text-zinc-400">
                Server-managed Gemini API with a monthly allowance. No personal API key
                required.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                const firstActive = aiConnections.find((c) => c.status === 'active');
                if (firstActive) {
                  void handleSaveAiMode(
                    'byok',
                    firstActive.provider,
                    firstActive.selected_model,
                  );
                } else {
                  setErrorMessage(
                    'Connect a Gemini, Claude, or OpenAI API key below before activating BYOK mode.',
                  );
                }
              }}
              className={`rounded-xl border p-4 text-left transition ${
                aiPrefs.ai_mode === 'byok'
                  ? 'border-[#8B5CF6]/50 bg-[#8B5CF6]/10'
                  : 'border-white/[0.08] bg-[#18181B] hover:border-white/[0.16]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#FAFAFA]">
                  Bring Your Own Key (BYOK)
                </span>
                <Badge tone="violet">AES-256-GCM</Badge>
              </div>
              <p className="mt-1.5 text-xs text-zinc-400">
                Use your own Gemini, Claude, or OpenAI API key. Usage is billed directly by
                your provider.
              </p>
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
            {(['gemini', 'anthropic', 'openai'] as const).map((providerId) => {
              const meta = PROVIDER_META[providerId];
              const conn = connectionByProvider.get(providerId);
              const isSelected =
                aiPrefs.ai_mode === 'byok' && aiPrefs.preferred_ai_provider === providerId;

              return (
                <div
                  key={providerId}
                  className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#18181B] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#FAFAFA]">
                        {meta.name}
                      </span>
                      <Badge tone={conn?.status === 'active' ? 'success' : 'neutral'}>
                        {conn ? conn.status : 'Not connected'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">{meta.subtitle}</p>

                    {conn && (
                      <div className="mt-3 space-y-1 border-t border-white/[0.08] pt-2.5 text-[11px]">
                        <div className="flex justify-between text-zinc-400">
                          <span>Key</span>
                          <span className="font-mono-num text-[#FAFAFA]">{conn.masked_key}</span>
                        </div>
                        <div className="flex justify-between text-zinc-400">
                          <span>Model</span>
                          <span className="font-mono-num truncate pl-2 text-[#FAFAFA]">
                            {conn.selected_model}
                          </span>
                        </div>
                        {conn.last_validated_at && (
                          <div className="flex justify-between text-zinc-500">
                            <span>Validated</span>
                            <span className="font-mono-num">
                              {new Date(conn.last_validated_at).toLocaleDateString()}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openConfigureProvider(providerId)}
                      className="flex-1"
                    >
                      <KeyRound className="h-3 w-3" strokeWidth={1.75} />
                      {conn ? 'Configure' : 'Connect'}
                    </Button>

                    {conn && !isSelected && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void handleSaveAiMode('byok', providerId, conn.selected_model)
                        }
                      >
                        Use
                      </Button>
                    )}

                    {conn && (
                      <Button
                        variant="danger"
                        size="sm"
                        aria-label={`Disconnect ${meta.name}`}
                        onClick={() => void handleDisconnectProvider(providerId)}
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {configuringProvider && (
            <form
              onSubmit={handleConnectProvider}
              className="mt-5 space-y-4 rounded-xl border border-[#D4FF33]/30 bg-[#18181B] p-5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#FAFAFA]">
                  Connect {PROVIDER_META[configuringProvider].name}
                </h3>
                <button
                  type="button"
                  onClick={() => setConfiguringProvider(null)}
                  className="text-xs text-zinc-400 hover:text-[#FAFAFA]"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="providerApiKey"
                    className="mb-1 block text-[11px] font-medium text-zinc-400"
                  >
                    API Key (encrypted server-side via AES-256-GCM)
                  </label>
                  <input
                    id="providerApiKey"
                    type="password"
                    required
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={PROVIDER_META[configuringProvider].keyPlaceholder}
                    className="font-mono-num w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="providerModel"
                    className="mb-1 block text-[11px] font-medium text-zinc-400"
                  >
                    Default Model
                  </label>
                  <select
                    id="providerModel"
                    value={modelInput}
                    onChange={(e) => setModelInput(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
                  >
                    {listModelsForProvider(configuringProvider).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.id})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-zinc-400">
                  Validated directly with {PROVIDER_META[configuringProvider].name} before saving
                  and never returned to the browser.
                </p>
                <Button type="submit" size="sm" disabled={connectingAi}>
                  {connectingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                  {connectingAi ? 'Validating...' : 'Validate & Save'}
                </Button>
              </div>
            </form>
          )}
        </section>

        {/* Usage Dashboard */}
        {usageSummary && (
          <section className="rounded-xl border border-white/[0.08] bg-[#111114] p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-violet-400" strokeWidth={1.75} />
                <h2 className="text-sm font-semibold text-[#FAFAFA]">Current Period Usage</h2>
              </div>
              <span className="font-mono-num text-[11px] text-zinc-500">
                Since {new Date(usageSummary.periodStart).toLocaleDateString()}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <UsageStat
                label="Built-in Requests"
                value={`${usageSummary.builtInRequests} / ${usageSummary.builtInLimit}`}
              />
              <UsageStat label="BYOK Requests" value={String(usageSummary.byokRequests)} />
              <UsageStat
                label="Tokens Consumed"
                value={(
                  usageSummary.totalInputTokens + usageSummary.totalOutputTokens
                ).toLocaleString()}
              />
              <UsageStat
                label="Active Provider"
                value={`${usageSummary.preferredProvider} (${usageSummary.aiMode})`}
              />
            </div>
          </section>
        )}

        {/* Connected Google Classroom Accounts */}
        <section className="rounded-xl border border-white/[0.08] bg-[#111114] p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#FAFAFA]">
                Connected Google Classroom Accounts
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Link a separate university <code className="font-mono text-zinc-300">@edu</code>{' '}
                Google account while keeping your current session active.
              </p>
            </div>

            <Button size="sm" onClick={handleLinkAnotherAccount}>
              <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Link Another Classroom Account
            </Button>
          </div>

          {loading ? (
            <div className="py-8 text-center font-mono text-xs text-zinc-500">
              LOADING_ACCOUNTS...
            </div>
          ) : accounts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/[0.12] bg-[#18181B] p-6 text-center">
              <p className="text-xs font-medium text-zinc-300">
                No Google Classroom accounts connected yet.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.08]">
              {accounts.map((account, idx) => (
                <li
                  key={account.id}
                  className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-[#FAFAFA]">
                        {account.provider_email || 'Google Classroom Account'}
                      </span>
                      <Badge tone="neutral">{idx === 0 ? 'Primary' : 'Secondary'}</Badge>
                      <Badge tone={account.status === 'active' ? 'success' : 'warning'}>
                        {account.status}
                      </Badge>
                    </div>
                    <p className="font-mono-num text-[11px] text-zinc-500">
                      {account.last_synced_at
                        ? `Last synced ${new Date(account.last_synced_at).toLocaleString()}`
                        : 'Not synced yet'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={syncingAccountId === account.id}
                      onClick={() => void handleSyncAccount(account.id)}
                    >
                      {syncingAccountId === account.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                      Sync
                    </Button>

                    <Button
                      variant="danger"
                      size="sm"
                      disabled={disconnectingId === account.id}
                      aria-label={`Disconnect ${account.provider_email ?? 'account'}`}
                      onClick={() => void handleDisconnectAccount(account)}
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Disconnect
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Academic Preferences */}
        {prefs && (
          <form
            onSubmit={handleSavePreferences}
            className="rounded-xl border border-white/[0.08] bg-[#111114] p-6"
          >
            <div className="mb-5 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#D4FF33]" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-[#FAFAFA]">Academic Preferences</h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#18181B] px-4 py-3 sm:col-span-2">
                <div>
                  <span className="block text-xs font-medium text-[#FAFAFA]">
                    Enable proactive deadline monitoring
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Automatically flag pending assignments entering your deadline window.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.global_rescue_enabled}
                  onChange={(e) =>
                    setPrefs({ ...prefs, global_rescue_enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#D4FF33]"
                />
              </label>

              <div>
                <label
                  htmlFor="rescueWindow"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Trigger window (minutes before deadline)
                </label>
                <input
                  id="rescueWindow"
                  type="number"
                  min={15}
                  max={1440}
                  value={prefs.default_rescue_minutes_before}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      default_rescue_minutes_before: Math.max(
                        15,
                        Number.parseInt(e.target.value, 10) || 60,
                      ),
                    })
                  }
                  className="font-mono-num w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="exportFormat"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Preferred export format
                </label>
                <select
                  id="exportFormat"
                  value={prefs.preferred_export_format}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      preferred_export_format: e.target.value as 'docx' | 'pdf' | 'markdown',
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
                >
                  <option value="docx">Word (.DOCX)</option>
                  <option value="pdf">PDF (.PDF)</option>
                  <option value="markdown">Plain Text / Markdown</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="academicLevel"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Academic level
                </label>
                <select
                  id="academicLevel"
                  value={prefs.academic_level}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      academic_level: e.target.value as UserPreferencesRow['academic_level'],
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
                >
                  <option value="high_school">High School</option>
                  <option value="undergraduate">Undergraduate</option>
                  <option value="graduate">Graduate</option>
                  <option value="doctoral">Doctoral</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="citationStyle"
                  className="mb-1.5 block text-xs font-medium text-zinc-400"
                >
                  Default citation style
                </label>
                <select
                  id="citationStyle"
                  value={prefs.default_citation_style}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      default_citation_style: e.target
                        .value as UserPreferencesRow['default_citation_style'],
                    })
                  }
                  className="w-full rounded-lg border border-white/[0.12] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] focus:border-[#D4FF33]/60 focus:outline-none"
                >
                  <option value="APA">APA</option>
                  <option value="MLA">MLA</option>
                  <option value="Chicago">Chicago</option>
                  <option value="IEEE">IEEE</option>
                  <option value="Harvard">Harvard</option>
                </select>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <Button type="submit" size="sm" disabled={savingPrefs}>
                {savingPrefs && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                {savingPrefs ? 'Saving...' : 'Save Preferences'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </AppShell>
  );
}

function UsageStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#18181B] p-3">
      <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <p className="font-mono-num mt-1 truncate text-sm font-semibold text-[#FAFAFA]">
        {value}
      </p>
    </div>
  );
}
