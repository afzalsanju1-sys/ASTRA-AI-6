import React, { useState } from 'react';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Trash2,
  RefreshCw,
  Shield,
  BarChart3,
  Settings,
  Info,
  Building2,
  Sparkles,
  Cloud,
  LogIn,
  LogOut,
} from 'lucide-react';
import type {
  AccessMode,
  CloudProviderId,
  ProviderCredentialStatus,
  UsageRecord,
} from '../lib/types';
import type { AppRoute, UserPreferences } from '../lib/storage/store';
import { ASTRA_DEVELOPER_PROFILE } from '../lib/platformMeta';
import { useFirebase } from '../contexts/FirebaseContext';
import { SessionTokenChart } from './SessionTokenChart';
import { MonthlyUsageBudgetCard } from './MonthlyUsageBudgetCard';

interface SettingsViewsProps {
  route: '/settings' | '/settings/providers' | '/settings/usage';
  sessionId: string;
  runtimeSessionId: string;
  sessionStartedAt: number;
  prefs: UserPreferences;
  providerStatuses: ProviderCredentialStatus[];
  usageRecords: UsageRecord[];
  onUpdatePrefs: (next: UserPreferences) => void;
  onRefreshStatuses: () => Promise<void>;
  onNavigate: (route: AppRoute) => void;
  onClearUsage: () => void;
}

const CLOUD_META: Array<{
  id: CloudProviderId;
  name: string;
  freeTierInfo: string;
}> = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    freeTierInfo: 'Free Tier available on gemini-4-hydrogen & gemini-3.1-flash-lite via Secrets.',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    freeTierInfo: 'No permanent free API tier — requires personal OpenAI API Key.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    freeTierInfo: 'Paid API tier — requires personal Anthropic API Key.',
  },
  {
    id: 'xai',
    name: 'xAI (Grok)',
    freeTierInfo: 'Requires personal xAI API Key.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    freeTierInfo: 'Requires personal DeepSeek API Key.',
  },
];

export const SettingsViews: React.FC<SettingsViewsProps> = ({
  route,
  sessionId,
  runtimeSessionId,
  sessionStartedAt,
  prefs,
  providerStatuses,
  usageRecords,
  onUpdatePrefs,
  onRefreshStatuses,
  onNavigate,
  onClearUsage,
}) => {
  const { user, authBusy, authError, firestoreConnected, signInWithGoogle, signOutUser } =
    useFirebase();
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [sessionOnlyMap, setSessionOnlyMap] = useState<Record<string, boolean>>({
    openai: true,
    anthropic: true,
    xai: true,
    deepseek: true,
  });
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});

  const handleSaveKey = async (provider: CloudProviderId) => {
    const rawKey = keyInputs[provider]?.trim();
    if (!rawKey) return;
    setBusyProvider(provider);
    try {
      const res = await fetch('/api/providers/key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          provider,
          apiKey: rawKey,
          sessionOnly: Boolean(sessionOnlyMap[provider]),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setTestResults((p) => ({
          ...p,
          [provider]: { ok: false, message: json.error || 'Failed to store key.' },
        }));
      } else {
        setKeyInputs((p) => ({ ...p, [provider]: '' }));
        setTestResults((p) => ({
          ...p,
          [provider]: { ok: true, message: 'Encrypted key saved. Run Test Connection to verify.' },
        }));
        await onRefreshStatuses();
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handleRemoveKey = async (provider: CloudProviderId) => {
    setBusyProvider(provider);
    try {
      await fetch(`/api/providers/key/${provider}`, {
        method: 'DELETE',
        headers: { 'x-astra-session': sessionId },
      });
      setTestResults((p) => {
        const next = { ...p };
        delete next[provider];
        return next;
      });
      await onRefreshStatuses();
    } finally {
      setBusyProvider(null);
    }
  };

  const handleTestConnection = async (provider: CloudProviderId) => {
    setBusyProvider(provider);
    try {
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          provider,
          apiKey: keyInputs[provider]?.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        discoveredModels?: string[];
        error?: string;
        latencyMs?: number;
      };
      setTestResults((p) => ({
        ...p,
        [provider]: {
          ok: json.ok,
          message: json.ok
            ? `Connected (${json.latencyMs ?? 0}ms) · Discovered ${json.discoveredModels?.length ?? 0} models`
            : json.error || 'Connection test failed.',
        },
      }));
      await onRefreshStatuses();
    } finally {
      setBusyProvider(null);
    }
  };

  const totalTokens = usageRecords.reduce(
    (s, r) => s + r.promptTokens + r.completionTokens,
    0,
  );
  const totalCost = usageRecords.reduce((s, r) => s + r.estimatedCostUsd, 0);

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Sub-navigation tabs for /settings, /settings/providers, /settings/usage */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#151515] border border-white/10 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => onNavigate('/settings')}
              className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                route === '/settings' ? 'bg-white text-[#090909]' : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              <span>General</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/settings/providers')}
              className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                route === '/settings/providers'
                  ? 'bg-white text-[#090909]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>API Providers</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/settings/usage')}
              className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                route === '/settings/usage'
                  ? 'bg-white text-[#090909]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>Usage &amp; Cost</span>
            </button>
          </div>
        </div>

        {route === '/settings' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold text-white">General Settings</h1>
              <p className="text-sm text-neutral-400 mt-1">
                Configure workspace appearance, Smart Router billing consent, and cloud sync.
              </p>
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center shrink-0">
                  <Cloud className="w-5 h-5 text-blue-400" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">
                    {user ? user.displayName || 'Google Account Connected' : 'Cloud Sync & Auth (Firebase)'}
                  </div>
                  <div className="text-xs text-neutral-400 mt-0.5 truncate">
                    {user
                      ? `${user.email ?? user.uid} · Firestore ${firestoreConnected ? 'Connected' : 'Syncing'}`
                      : `Sign in with Google to sync conversations, projects, and library metadata across devices.`}
                  </div>
                  {authError && <div className="text-xs text-red-400 mt-1">{authError}</div>}
                </div>
              </div>

              {user ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={signOutUser}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-red-500/20 border border-white/10 text-xs font-medium text-neutral-200 hover:text-red-300 inline-flex items-center gap-2 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={signInWithGoogle}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-2 shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              )}
            </div>

            <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-neutral-400 mb-1.5">Workspace Name</label>
                  <input
                    type="text"
                    value={prefs.guestDisplayName}
                    onChange={(e) =>
                      onUpdatePrefs({ ...prefs, guestDisplayName: e.target.value })
                    }
                    className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1.5">Theme Mode</label>
                  <select
                    value={prefs.theme}
                    onChange={(e) =>
                      onUpdatePrefs({ ...prefs, theme: e.target.value as 'dark' | 'light' })
                    }
                    className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
                  >
                    <option value="dark">Obsidian Dark (Default)</option>
                    <option value="light">Clean Light</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 space-y-3">
                <div className="text-sm font-medium text-white">Default Access Tier</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(
                    [
                      {
                        mode: 'free_local' as AccessMode,
                        title: '1. Free Local',
                        desc: 'Ollama + WebGPU + CPU/WASM fallback only.',
                      },
                      {
                        mode: 'free_cloud' as AccessMode,
                        title: '2. Free Cloud',
                        desc: 'Official free-tier quotas (Gemini 4 Hydrogen / Flash Lite).',
                      },
                      {
                        mode: 'personal_key' as AccessMode,
                        title: '3. Personal API Key',
                        desc: 'Use your OpenAI, Anthropic, xAI, DeepSeek, or Gemini keys.',
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() => onUpdatePrefs({ ...prefs, accessMode: item.mode })}
                      className={`p-3.5 rounded-xl border text-left transition-colors ${
                        prefs.accessMode === item.mode
                          ? 'bg-blue-600/15 border-blue-500/50 text-white'
                          : 'bg-[#0e0e0e] border-white/10 text-neutral-300 hover:border-white/20'
                      }`}
                    >
                      <div className="text-xs font-semibold">{item.title}</div>
                      <div className="text-[11px] text-neutral-400 mt-1">{item.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-white">
                    Allow Smart Router Paid Fallback
                  </div>
                  <div className="text-xs text-neutral-400">
                    When disabled, ASTRA never switches to a paid model automatically on error.
                  </div>
                </div>
                <input
                  type="checkbox"
                  aria-label="Allow Smart Router Paid Fallback"
                  checked={prefs.allowPaidFallback}
                  onChange={(e) =>
                    onUpdatePrefs({ ...prefs, allowPaidFallback: e.target.checked })
                  }
                  className="w-4 h-4 accent-blue-600"
                />
              </div>
            </div>

            <SessionTokenChart
              usageRecords={usageRecords}
              runtimeSessionId={runtimeSessionId}
              sessionStartedAt={sessionStartedAt}
              variant="compact"
              onOpenUsageDetails={() => onNavigate('/settings/usage')}
              onStartChat={() => onNavigate('/')}
            />

            <section
              aria-label="Developer and Studio Profile"
              className="bg-[#131313] border border-white/10 rounded-2xl p-6 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500/25 via-indigo-500/20 to-cyan-500/20 border border-blue-400/30 flex items-center justify-center text-sm font-bold text-blue-300 shrink-0">
                    CG
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-white">
                        {ASTRA_DEVELOPER_PROFILE.name}
                      </h2>
                      <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/15 border border-blue-400/25 px-2 py-0.5 text-[11px] font-medium text-blue-300">
                        <Sparkles className="w-3 h-3" />
                        <span>{ASTRA_DEVELOPER_PROFILE.role}</span>
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      Founder &amp; Lead Developer · {ASTRA_DEVELOPER_PROFILE.company}
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs text-neutral-300 bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-1.5 self-start sm:self-auto">
                  <Building2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>{ASTRA_DEVELOPER_PROFILE.company}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-[#0b0b0b] border border-white/[0.08] rounded-xl p-3.5">
                  <div className="text-[11px] text-neutral-500">Developer</div>
                  <div className="text-sm font-medium text-white mt-0.5">
                    {ASTRA_DEVELOPER_PROFILE.name}
                  </div>
                </div>
                <div className="bg-[#0b0b0b] border border-white/[0.08] rounded-xl p-3.5">
                  <div className="text-[11px] text-neutral-500">Umur</div>
                  <div className="text-sm font-medium text-white mt-0.5">
                    {ASTRA_DEVELOPER_PROFILE.ageLabel}
                  </div>
                </div>
                <div className="bg-[#0b0b0b] border border-white/[0.08] rounded-xl p-3.5">
                  <div className="text-[11px] text-neutral-500">Jabatan &amp; Perusahaan</div>
                  <div className="text-sm font-medium text-white mt-0.5">
                    {ASTRA_DEVELOPER_PROFILE.role}, {ASTRA_DEVELOPER_PROFILE.company}
                  </div>
                </div>
              </div>

              <p className="text-xs text-neutral-400 leading-relaxed">
                {ASTRA_DEVELOPER_PROFILE.platformName} (&ldquo;{ASTRA_DEVELOPER_PROFILE.tagline}
                &rdquo;) dirancang dan dikembangkan oleh{' '}
                <span className="text-neutral-200 font-medium">{ASTRA_DEVELOPER_PROFILE.name}</span>{' '}
                ({ASTRA_DEVELOPER_PROFILE.ageLabel}), {ASTRA_DEVELOPER_PROFILE.role} dari{' '}
                <span className="text-neutral-200 font-medium">
                  {ASTRA_DEVELOPER_PROFILE.company}
                </span>
                .
              </p>
            </section>
          </div>
        )}

        {route === '/settings/providers' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold text-white">API Provider Settings</h1>
              <p className="text-sm text-neutral-400 mt-1">
                Provider requests run through the backend. BYOK keys are AES-256-GCM encrypted
                in the current server process and masked in the UI. On Vercel serverless, process-local
                keys are temporary and may not survive cold starts; use Vercel Environment Variables
                until persistent credential storage is connected.
              </p>
            </div>

            <div className="rounded-2xl bg-[#141414] border border-white/10 p-4 flex items-start gap-3 text-xs text-neutral-300">
              <Shield className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-medium text-white">Honest Tier Transparency: </span>
                Cloud AI models are not universally free. Free-tier eligibility and quotas depend
                on the exact model, provider, account, and region. ASTRA checks model IDs against the
                connected provider API; paid usage still follows each provider's billing terms.
              </div>
            </div>

            <div className="space-y-4">
              {CLOUD_META.map((meta) => {
                const status = providerStatuses.find((s) => s.provider === meta.id);
                const testResult = testResults[meta.id];
                const isBusy = busyProvider === meta.id;

                return (
                  <div
                    key={meta.id}
                    className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-base font-semibold text-white">{meta.name}</h2>
                          {status?.configured ? (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Configured ({status.maskedKey})</span>
                            </span>
                          ) : (
                            <span className="text-xs text-neutral-500">Not Configured</span>
                          )}
                        </div>
                        <p className="text-xs text-neutral-400 mt-0.5">{meta.freeTierInfo}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTestConnection(meta.id)}
                          className="px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          <span>Test &amp; Discover</span>
                        </button>
                        {status?.configured && status.source !== 'server_env' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRemoveKey(meta.id)}
                            aria-label={`Remove ${meta.name} API key`}
                            className="p-1.5 rounded-xl bg-white/5 hover:bg-red-500/20 text-neutral-300 hover:text-red-400"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {meta.id === 'gemini' ? (
                      <div className="rounded-xl bg-[#0c0c0c] border border-white/5 px-3.5 py-2.5 text-xs text-neutral-400 flex items-center gap-2">
                        <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span>
                          Google Gemini key is managed securely via AI Studio{' '}
                          <strong className="text-neutral-200">Settings &gt; Secrets</strong>.
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                        <input
                          type="password"
                          value={keyInputs[meta.id] ?? ''}
                          onChange={(e) =>
                            setKeyInputs((p) => ({ ...p, [meta.id]: e.target.value }))
                          }
                          placeholder={
                            status?.configured
                              ? `Replace key (${status.maskedKey})...`
                              : `Enter personal ${meta.name} API key...`
                          }
                          aria-label={`${meta.name} API Key`}
                          className="flex-1 bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder-neutral-500"
                        />
                        <label className="inline-flex items-center gap-2 text-xs text-neutral-300 px-2 whitespace-nowrap cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(sessionOnlyMap[meta.id])}
                            onChange={(e) =>
                              setSessionOnlyMap((p) => ({
                                ...p,
                                [meta.id]: e.target.checked,
                              }))
                            }
                            className="accent-blue-600"
                          />
                          <span>Session only</span>
                        </label>
                        <button
                          type="button"
                          disabled={isBusy || !keyInputs[meta.id]?.trim()}
                          onClick={() => handleSaveKey(meta.id)}
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white whitespace-nowrap"
                        >
                          Save Key
                        </button>
                      </div>
                    )}

                    {(testResult || status?.lastError) && (
                      <div
                        className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
                          testResult?.ok
                            ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                            : 'bg-red-500/10 border border-red-500/30 text-red-300'
                        }`}
                      >
                        {testResult?.ok ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{testResult?.message || status?.lastError}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {route === '/settings/usage' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold text-white">Usage &amp; Estimated Cost</h1>
                <p className="text-sm text-neutral-400 mt-1">
                  Token consumption, latency, and estimated API cost across providers.
                </p>
              </div>
              {usageRecords.length > 0 && (
                <button
                  type="button"
                  onClick={onClearUsage}
                  className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-neutral-300 whitespace-nowrap shrink-0"
                >
                  Reset History
                </button>
              )}
            </div>

            <MonthlyUsageBudgetCard
              usageRecords={usageRecords}
              budgetLimitTokens={prefs.monthlyTokenBudget}
              onSaveBudgetLimit={(nextLimit) =>
                onUpdatePrefs({ ...prefs, monthlyTokenBudget: nextLimit })
              }
            />

            <SessionTokenChart
              usageRecords={usageRecords}
              runtimeSessionId={runtimeSessionId}
              sessionStartedAt={sessionStartedAt}
              variant="full"
              onStartChat={() => onNavigate('/')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
                <div className="text-xs text-neutral-400">All-Time Saved Requests</div>
                <div className="text-2xl font-semibold text-white mt-1 font-mono tabular-nums">
                  {usageRecords.length}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
                <div className="text-xs text-neutral-400">All-Time Saved Tokens</div>
                <div className="text-2xl font-semibold text-white mt-1 font-mono tabular-nums">
                  {totalTokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
                <div className="text-xs text-neutral-400">Saved History Cost</div>
                <div className="text-2xl font-semibold text-white mt-1 font-mono tabular-nums">
                  ${totalCost.toFixed(5)}
                </div>
              </div>
            </div>

            <div className="bg-[#131313] border border-white/10 rounded-2xl overflow-hidden">
              {usageRecords.length === 0 ? (
                <div className="p-10 text-center text-xs text-neutral-500">
                  No requests logged yet. Start chatting to track token usage and latency.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-neutral-400">
                      <tr>
                        <th className="py-3 px-4 font-medium">Time</th>
                        <th className="py-3 px-4 font-medium">Provider / Model</th>
                        <th className="py-3 px-4 font-medium text-right">Prompt</th>
                        <th className="py-3 px-4 font-medium text-right">Completion</th>
                        <th className="py-3 px-4 font-medium text-right">Latency</th>
                        <th className="py-3 px-4 font-medium text-right">Est. Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-neutral-200 font-mono tabular-nums">
                      {usageRecords.slice(0, 50).map((r) => (
                        <tr key={r.id} className="hover:bg-white/[0.03]">
                          <td className="py-2.5 px-4 text-neutral-400">
                            {new Date(r.timestamp).toLocaleTimeString()}
                          </td>
                          <td className="py-2.5 px-4 font-sans">
                            {r.provider.toUpperCase()} · {r.modelId}
                          </td>
                          <td className="py-2.5 px-4 text-right">{r.promptTokens}</td>
                          <td className="py-2.5 px-4 text-right">{r.completionTokens}</td>
                          <td className="py-2.5 px-4 text-right">{r.latencyMs}ms</td>
                          <td className="py-2.5 px-4 text-right">
                            ${r.estimatedCostUsd.toFixed(6)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
