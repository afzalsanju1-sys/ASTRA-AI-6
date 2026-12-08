import React, { useRef, useState } from 'react';
import {
  Server,
  RefreshCw,
  Download,
  Trash2,
  Play,
  Square,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import {
  checkOllamaConnection,
  DEFAULT_OLLAMA_ENDPOINT,
  deleteOllamaModel,
  pullOllamaModel,
  streamOllamaChat,
  type OllamaStatusResult,
} from '../lib/ollama/client';
import type { ProviderId } from '../lib/types';

interface OllamaLocalViewProps {
  endpoint: string;
  onChangeEndpoint: (ep: string) => void;
  onSyncOllamaModels: (models: string[]) => void;
  onUseInChat: (provider: ProviderId, modelId: string) => void;
}

const RECOMMENDED_TAGS = ['llama3.2:3b', 'qwen2.5-coder:7b', 'gemma3:4b', 'deepseek-r1:8b', 'mistral:7b'];

export const OllamaLocalView: React.FC<OllamaLocalViewProps> = ({
  endpoint,
  onChangeEndpoint,
  onSyncOllamaModels,
  onUseInChat,
}) => {
  const [status, setStatus] = useState<OllamaStatusResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [pullName, setPullName] = useState('llama3.2:3b');
  const [pullProgress, setPullProgress] = useState<string | null>(null);
  const [selectedRunModel, setSelectedRunModel] = useState('');
  const [prompt, setPrompt] = useState('Write a quick health-check greeting and confirm local inference.');
  const [output, setOutput] = useState('');
  const [streaming, setStreaming] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const handleCheck = async () => {
    setChecking(true);
    const res = await checkOllamaConnection(endpoint);
    setStatus(res);
    onSyncOllamaModels(res.installedModels.map((m) => m.name));
    if (res.installedModels.length > 0 && !selectedRunModel) {
      setSelectedRunModel(res.installedModels[0].name);
    }
    setChecking(false);
  };

  // Probing is user-initiated via Connect Ollama to avoid spurious localhost errors on load.

  const handlePull = async () => {
    if (!pullName.trim()) return;
    setPullProgress(`Starting pull for ${pullName}...`);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await pullOllamaModel(
        pullName.trim(),
        endpoint,
        (info) => {
          if (info.total && info.completed) {
            const pct = Math.round((info.completed / info.total) * 100);
            setPullProgress(`${info.status} (${pct}%)`);
          } else {
            setPullProgress(info.status);
          }
        },
        controller.signal,
      );
      setPullProgress(`Successfully pulled ${pullName}`);
      await handleCheck();
    } catch (err) {
      setPullProgress(`Pull failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      abortRef.current = null;
    }
  };

  const handleDelete = async (name: string) => {
    try {
      await deleteOllamaModel(name, endpoint);
      await handleCheck();
    } catch (err) {
      setStatus((prev) =>
        prev
          ? { ...prev, error: err instanceof Error ? err.message : 'Delete failed' }
          : prev,
      );
    }
  };

  const handleRunTest = async () => {
    if (!selectedRunModel || !prompt.trim()) return;
    setStreaming(true);
    setOutput('');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamOllamaChat(
        {
          endpoint,
          model: selectedRunModel,
          messages: [{ role: 'user', content: prompt }],
          signal: controller.signal,
        },
        (chunk) => {
          if (chunk.text) setOutput((prev) => prev + chunk.text);
        },
      );
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setOutput(`Error: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-white">Ollama Local AI</h1>
          <p className="text-sm text-neutral-400 mt-1">
            Connect directly from your browser to your machine&apos;s local Ollama daemon (default{' '}
            <code className="font-mono text-neutral-200">{DEFAULT_OLLAMA_ENDPOINT}</code>).
          </p>
        </div>

        {/* Browser-to-Localhost Notice */}
        <div className="rounded-2xl bg-[#141414] border border-white/10 p-4 flex items-start gap-3 text-xs text-neutral-300">
          <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-medium text-white">Direct Client-to-Localhost Architecture</div>
            <p className="text-neutral-400 leading-relaxed">
              ASTRA AI 6 never proxies local Ollama requests through a cloud server. Your browser
              talks directly to <span className="font-mono text-neutral-200">{endpoint}</span>. If
              using ASTRA from a hosted HTTPS domain, launch Ollama with{' '}
              <code className="font-mono text-neutral-200">OLLAMA_ORIGINS=&quot;*&quot; ollama serve</code>.
            </p>
          </div>
        </div>

        {/* Connection Bar */}
        <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="url"
              aria-label="Ollama Endpoint URL"
              value={endpoint}
              onChange={(e) => onChangeEndpoint(e.target.value)}
              className="flex-1 bg-[#0b0b0b] border border-white/10 rounded-xl px-4 py-2.5 text-sm font-mono text-white"
            />
            <button
              type="button"
              onClick={handleCheck}
              disabled={checking}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center justify-center gap-2 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Connecting...' : 'Connect Ollama'}</span>
            </button>
          </div>

          {!status && (
            <div className="text-xs text-neutral-400 pt-1">
              Ready to connect. Click <span className="text-neutral-200 font-medium">Connect Ollama</span> to inspect installed local models directly from your browser.
            </div>
          )}

          {status && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
              <div className="flex items-center gap-2">
                {status.connected ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-400 font-medium">
                      Connected · Ollama v{status.version || 'local'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-amber-400" />
                    <span className="text-amber-300">Disconnected</span>
                  </>
                )}
              </div>
              {status.runningModels.length > 0 && (
                <div className="text-neutral-400 font-mono tabular-nums">
                  Loaded VRAM: {status.runningModels.map((r) => r.name).join(', ')}
                </div>
              )}
            </div>
          )}

          {status?.error && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-xs text-amber-200">
              {status.error}
            </div>
          )}
        </div>

        {/* Pull Model Section */}
        <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-3">
          <div className="text-sm font-semibold text-white">Pull Local Model</div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={pullName}
              onChange={(e) => setPullName(e.target.value)}
              placeholder="e.g. llama3.2:3b, qwen2.5-coder:7b, deepseek-r1:8b"
              className="flex-1 bg-[#0b0b0b] border border-white/10 rounded-xl px-4 py-2 text-sm font-mono text-white"
            />
            <button
              type="button"
              onClick={handlePull}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Pull Model</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {RECOMMENDED_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setPullName(tag)}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-mono text-neutral-300"
              >
                {tag}
              </button>
            ))}
          </div>
          {pullProgress && (
            <div className="text-xs font-mono text-blue-300 pt-1">{pullProgress}</div>
          )}
        </div>

        {/* Installed Models List */}
        <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Installed Models ({status?.installedModels.length ?? 0})
            </h2>
          </div>

          {!status?.installedModels.length ? (
            <div className="py-8 text-center text-xs text-neutral-500">
              No local models detected. Start your Ollama daemon and click Connect Ollama.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {status.installedModels.map((m) => (
                <div
                  key={m.name}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-medium text-white font-mono flex items-center gap-2">
                      <Server className="w-3.5 h-3.5 text-neutral-400" />
                      <span>{m.name}</span>
                    </div>
                    <div className="text-xs text-neutral-400 font-mono tabular-nums mt-0.5">
                      {(m.sizeBytes / (1024 * 1024 * 1024)).toFixed(2)} GB
                      {m.details?.parameterSize ? ` · ${m.details.parameterSize}` : ''}
                      {m.details?.quantizationLevel ? ` · ${m.details.quantizationLevel}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUseInChat('ollama', m.name)}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                    >
                      Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRunModel(m.name)}
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-neutral-200"
                    >
                      Select Runner
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m.name)}
                      aria-label={`Delete ${m.name}`}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-white/5"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Direct Streaming Runner */}
        <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-3">
          <div className="text-sm font-semibold text-white">Local Inference Test</div>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              aria-label="Select Ollama model to run"
              value={selectedRunModel}
              onChange={(e) => setSelectedRunModel(e.target.value)}
              className="sm:w-56 bg-[#0b0b0b] border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white"
            >
              {status?.installedModels.length ? (
                status.installedModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))
              ) : (
                <option value="">No installed models</option>
              )}
            </select>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="flex-1 bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
            />
            {streaming ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-4 py-2 rounded-xl bg-red-600 text-xs font-medium text-white inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!selectedRunModel}
                onClick={handleRunTest}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run</span>
              </button>
            )}
          </div>
          {output && (
            <div className="p-4 rounded-xl bg-[#0b0b0b] border border-white/10 text-sm text-neutral-200 whitespace-pre-wrap">
              {output}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
