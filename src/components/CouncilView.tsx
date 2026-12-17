import React, { useMemo, useState } from 'react';
import { Brain, CheckCircle2, CircleAlert, Loader2, RefreshCw, Settings2, Sparkles } from 'lucide-react';
import type {
  CloudProviderId,
  ModelDefinition,
  ProviderCredentialStatus,
  ThinkingConfig,
} from '../lib/types';
import type { AppRoute } from '../lib/storage/store';

interface CouncilViewProps {
  sessionId: string;
  catalog: ModelDefinition[];
  providerStatuses: ProviderCredentialStatus[];
  onNavigate: (route: AppRoute) => void;
}

interface CouncilResult {
  provider: CloudProviderId;
  modelId: string;
  modelName: string;
  content: string;
  error?: string;
  latencyMs: number;
  estimatedCostUsd: number;
  tokenCount: number;
}

const PROVIDERS: Array<{ id: CloudProviderId; name: string; mark: string }> = [
  { id: 'openai', name: 'OpenAI', mark: 'G' },
  { id: 'gemini', name: 'Google Gemini', mark: '✦' },
  { id: 'deepseek', name: 'DeepSeek', mark: 'D' },
  { id: 'anthropic', name: 'Anthropic Claude', mark: 'C' },
];

const DEFAULT_THINKING: ThinkingConfig = {
  level: 'auto',
  responseLength: 'balanced',
  streaming: true,
};

export const CouncilView: React.FC<CouncilViewProps> = ({
  sessionId,
  catalog,
  providerStatuses,
  onNavigate,
}) => {
  const availableByProvider = useMemo(() => {
    const result = new Map<CloudProviderId, ModelDefinition[]>();
    for (const provider of PROVIDERS) {
      const models = catalog
        .filter((model) =>
          model.provider === provider.id &&
          model.status === 'active' &&
          model.discoveredFromApi === true
        )
        .sort((a, b) => a.name.localeCompare(b.name));
      result.set(provider.id, models);
    }
    return result;
  }, [catalog]);

  const [selectedModels, setSelectedModels] = useState<Record<string, string>>({});
  const [synthesizer, setSynthesizer] = useState<CloudProviderId>('openai');
  const [prompt, setPrompt] = useState('');
  const [results, setResults] = useState<CouncilResult[]>([]);
  const [synthesis, setSynthesis] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'comparing' | 'synthesizing'>('idle');

  const configuredProviders = PROVIDERS.filter((provider) =>
    (availableByProvider.get(provider.id) ?? []).length > 0 &&
    providerStatuses.some((status) => status.provider === provider.id && status.configured)
  );
  const chosenTargets = configuredProviders
    .map((provider) => {
      const models = availableByProvider.get(provider.id) ?? [];
      const modelId = selectedModels[provider.id] || models[0]?.apiModelId;
      return modelId ? { provider: provider.id, modelId } : null;
    })
    .filter((value): value is { provider: CloudProviderId; modelId: string } => Boolean(value));

  const setModel = (provider: CloudProviderId, modelId: string) => {
    setSelectedModels((current) => ({ ...current, [provider]: modelId }));
  };

  const runCouncil = async () => {
    const question = prompt.trim();
    if (!question || chosenTargets.length < 2 || busy) return;

    setBusy(true);
    setPhase('comparing');
    setError('');
    setResults([]);
    setSynthesis('');

    try {
      const compareResponse = await fetch('/api/chat/compare', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          prompt: question,
          targets: chosenTargets,
          thinkingConfig: DEFAULT_THINKING,
        }),
      });
      const compareJson = await compareResponse.json() as {
        results?: CouncilResult[];
        error?: string;
      };
      if (!compareResponse.ok) {
        throw new Error(compareJson.error || 'Council comparison request failed.');
      }

      const completed = (compareJson.results ?? []).filter((item) => item.content?.trim() && !item.error);
      setResults(compareJson.results ?? []);
      if (completed.length < 2) {
        throw new Error('Kurang dari dua provider berhasil menjawab. Periksa koneksi API lalu coba lagi.');
      }

      const synthesisProvider = chosenTargets.find((target) => target.provider === synthesizer) ?? chosenTargets[0];
      const synthesisModel = catalog.find((model) =>
        model.provider === synthesisProvider.provider &&
        model.apiModelId === synthesisProvider.modelId
      );
      setPhase('synthesizing');

      const sourceMaterial = completed.map((item) =>
        'PROVIDER: ' + item.provider + ' | MODEL: ' + item.modelName + '\\n' + item.content
      ).join('\\n\\n--------------------\\n\\n');

      const synthesisResponse = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          provider: synthesisProvider.provider,
          modelId: synthesisProvider.modelId,
          messages: [{
            role: 'user',
            content: 'Pertanyaan pengguna:\\n' + question + '\\n\\nJawaban panel AI:\\n' + sourceMaterial +
              '\\n\\nBuat sintesis akhir yang netral: rangkum kesepakatan, perbedaan, hal yang belum pasti, lalu berikan rekomendasi jawaban terpadu. Jangan mengarang fakta yang tidak didukung jawaban panel.'
          }],
          systemInstruction: 'You are the neutral moderator of ASTRA AI CLOUD AI Council. Analyze the model responses as evidence, distinguish agreement from disagreement, state uncertainty, and produce a useful synthesis in the user language. Do not claim that the models agree when they do not.',
          thinkingConfig: DEFAULT_THINKING,
        }),
      });

      if (!synthesisResponse.ok || !synthesisResponse.body) {
        const failure = await synthesisResponse.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || 'Model sintesis gagal memberikan respons.');
      }

      const reader = synthesisResponse.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let output = '';
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split(/\\r?\\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;
          try {
            const event = JSON.parse(raw) as { type?: string; text?: string; error?: string };
            if (event.type === 'delta' && event.text) {
              output += event.text;
              setSynthesis(output);
            } else if (event.type === 'error') {
              throw new Error(event.error || 'Provider synthesis error.');
            }
          } catch (parseError) {
            if (parseError instanceof Error && parseError.message !== 'Unexpected end of JSON input') {
              throw parseError;
            }
          }
        }
      }
      if (!output.trim()) {
        throw new Error('Model sintesis tidak mengembalikan teks. Coba ulangi permintaan.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Council request failed.');
    } finally {
      setBusy(false);
      setPhase('idle');
    }
  };

  return (
    <section className="h-full overflow-y-auto px-4 py-7 sm:px-7 sm:py-9">
      <div className="mx-auto max-w-5xl">
        <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-[0.22em] text-neutral-500">MULTI-MODEL WORKSPACE</p>
            <div className="mt-2 flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-300"><Brain className="h-5 w-5" /></span>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">AI Council</h1>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-400">
              Beberapa provider menganalisis satu pertanyaan secara paralel. ASTRA kemudian meminta satu model menyusun sintesis dari hasil yang benar-benar diterima.
            </p>
          </div>
          <button type="button" onClick={() => onNavigate('/settings/providers')} className="inline-flex items-center justify-center gap-2 rounded-full border border-white/10 bg-[#1b1b1b] px-4 py-2 text-xs font-medium text-neutral-200 hover:bg-[#252525]">
            <Settings2 className="h-3.5 w-3.5" /> Kelola API
          </button>
        </div>

        <div className="rounded-[26px] border border-white/[0.07] bg-[#171717] p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Panel model</h2>
              <p className="mt-1 text-xs text-neutral-500">Hanya model yang ditemukan dari API provider setelah pengujian koneksi.</p>
            </div>
            <span className="rounded-full bg-white/[0.06] px-3 py-1 text-[11px] text-neutral-400">{chosenTargets.length} provider siap</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {PROVIDERS.map((provider) => {
              const models = availableByProvider.get(provider.id) ?? [];
              const configured = providerStatuses.find((status) => status.provider === provider.id);
              const selected = selectedModels[provider.id] || models[0]?.apiModelId || '';
              return (
                <div key={provider.id} className="rounded-2xl border border-white/[0.06] bg-[#202020] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.06] text-sm font-semibold text-neutral-200">{provider.mark}</span>
                      <div>
                        <p className="text-sm font-medium text-white">{provider.name}</p>
                        <p className="text-[11px] text-neutral-500">{models.length ? 'Model API ditemukan' : configured?.configured ? 'Uji koneksi untuk menemukan model' : 'Not Configured'}</p>
                      </div>
                    </div>
                    {models.length > 0
                      ? <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      : <CircleAlert className="h-4 w-4 text-neutral-600" />}
                  </div>
                  <select
                    value={selected}
                    disabled={models.length === 0}
                    onChange={(event) => setModel(provider.id, event.target.value)}
                    className="mt-3 w-full rounded-xl border border-white/10 bg-[#151515] px-3 py-2.5 text-xs text-neutral-200 outline-none disabled:opacity-40"
                  >
                    {models.length === 0
                      ? <option value="">Belum ada model terverifikasi</option>
                      : models.map((model) => <option key={model.apiModelId} value={model.apiModelId}>{model.name}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
            <div>
              <label className="mb-2 block text-xs font-medium text-neutral-300" htmlFor="council-question">Pertanyaan untuk AI Council</label>
              <textarea
                id="council-question"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Jelaskan masalah atau pertanyaan yang ingin dianalisis bersama..."
                rows={4}
                className="w-full resize-y rounded-2xl border border-white/10 bg-[#101010] px-4 py-3 text-sm text-white placeholder:text-neutral-600 outline-none focus:border-blue-500/60"
              />
            </div>
            <div className="sm:w-56">
              <label className="mb-2 block text-xs font-medium text-neutral-300" htmlFor="council-synthesizer">Model sintesis</label>
              <select id="council-synthesizer" value={synthesizer} onChange={(event) => setSynthesizer(event.target.value as CloudProviderId)} className="w-full rounded-xl border border-white/10 bg-[#101010] px-3 py-3 text-xs text-neutral-200 outline-none">
                {PROVIDERS.filter((provider) => chosenTargets.some((target) => target.provider === provider.id)).map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
              </select>
              <button type="button" disabled={busy || prompt.trim().length === 0 || chosenTargets.length < 2} onClick={() => void runCouncil()} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-4 py-3 text-xs font-semibold text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {phase === 'comparing' ? 'Menganalisis…' : phase === 'synthesizing' ? 'Menyusun sintesis…' : 'Mulai AI Council'}
              </button>
              {chosenTargets.length < 2 && <p className="mt-2 text-[11px] leading-5 text-neutral-500">Hubungkan minimal dua provider dan uji koneksinya di Pengaturan API.</p>}
            </div>
          </div>
        </div>

        {error && <div role="alert" className="mt-4 rounded-2xl border border-rose-500/20 bg-rose-500/[0.07] p-4 text-sm text-rose-200">{error}</div>}

        {results.length > 0 && (
          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Jawaban dari model</h2>
              <span className="text-xs text-neutral-500">{results.filter((item) => !item.error).length} berhasil · {results.filter((item) => item.error).length} gagal</span>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              {results.map((item) => (
                <article key={item.provider} className="rounded-2xl border border-white/[0.07] bg-[#171717] p-4">
                  <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
                    <div>
                      <p className="text-xs font-semibold text-white">{PROVIDERS.find((provider) => provider.id === item.provider)?.name ?? item.provider}</p>
                      <p className="mt-1 text-[11px] text-neutral-500">{item.modelName}</p>
                    </div>
                    <span className={`text-[11px] ${item.error ? 'text-rose-300' : 'text-emerald-300'}`}>{item.error ? 'Error' : `${item.latencyMs} ms`}</span>
                  </div>
                  <div className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-neutral-300">{item.error || item.content}</div>
                </article>
              ))}
            </div>
          </div>
        )}

        {synthesis && (
          <article className="mt-6 rounded-[26px] border border-blue-400/20 bg-[#141a22] p-4 sm:p-6">
            <div className="mb-3 flex items-center gap-2 text-blue-200">
              <Brain className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Sintesis AI Council</h2>
            </div>
            <div className="whitespace-pre-wrap text-sm leading-7 text-neutral-200">{synthesis}</div>
          </article>
        )}

        {busy && phase === 'synthesizing' && !synthesis && (
          <div className="mt-4 flex items-center gap-2 text-xs text-neutral-500"><RefreshCw className="h-3.5 w-3.5 animate-spin" /> Menggabungkan jawaban dari provider yang berhasil.</div>
        )}
      </div>
    </section>
  );
};
