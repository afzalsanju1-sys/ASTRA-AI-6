import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Download,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Play,
  HardDrive,
  Search,
  Square,
  RotateCcw,
  Zap,
  Scale,
  Brain,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import {
  inspectBrowserHardware,
  requiresLargeDownloadWarning,
  WEBGPU_CATEGORIES,
  WEBGPU_MODEL_PRESETS,
  type BrowserHardwareReport,
  type WebGPUCategory,
  type WebGPUPreset,
} from '../lib/gpu/presets';
import {
  computeDynamicResourceConfig,
  GPU_PERFORMANCE_PROFILES,
} from '../lib/gpu/enginePolicy';
import {
  deleteWebGPUModel,
  downloadAndCachePreset,
  getGpuRuntimeSnapshot,
  getSupportedWebLLMModelIds,
  inspectCachedPresetIds,
  releaseUnusedGpuResources,
  runGpuWebInference,
} from '../lib/gpu/runtime';
import type { GpuPerformanceMode, InferenceTelemetry, ProviderId } from '../lib/types';

interface WebGPULabViewProps {
  performanceMode?: GpuPerformanceMode;
  autoFailover?: boolean;
  ollamaEndpoint?: string;
  sessionId?: string;
  onChangePerformanceMode?: (mode: GpuPerformanceMode) => void;
  onChangeAutoFailover?: (enabled: boolean) => void;
  onUseInChat?: (provider: ProviderId, modelId: string) => void;
}

const CACHE_KEY = 'astra_webgpu_cached_models_v2';

interface CachedPresetState {
  id: string;
  cachedAt: number;
  sizeMb: number;
  runtimeMode: string;
}

export const WebGPULabView: React.FC<WebGPULabViewProps> = ({
  performanceMode: externalMode,
  autoFailover: externalFailover,
  ollamaEndpoint,
  sessionId,
  onChangePerformanceMode,
  onChangeAutoFailover,
  onUseInChat,
}) => {
  const supportedWebLLMIds = useMemo(() => getSupportedWebLLMModelIds(), []);
  const [localMode, setLocalMode] = useState<GpuPerformanceMode>('balanced');
  const [localFailover, setLocalFailover] = useState(true);
  const mode = externalMode ?? localMode;
  const autoFailover = externalFailover ?? localFailover;

  const setMode = (next: GpuPerformanceMode) => {
    setLocalMode(next);
    onChangePerformanceMode?.(next);
  };
  const setFailover = (next: boolean) => {
    setLocalFailover(next);
    onChangeAutoFailover?.(next);
  };

  const [hardware, setHardware] = useState<BrowserHardwareReport | null>(null);
  const [runtimeSnap, setRuntimeSnap] = useState(() => getGpuRuntimeSnapshot());
  const [category, setCategory] = useState<WebGPUCategory | 'All'>('All');
  const [query, setQuery] = useState('');
  const [cached, setCached] = useState<Record<string, CachedPresetState>>(() => {
    try {
      const raw = window.localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadStatus, setDownloadStatus] = useState('');
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [confirmLargeModel, setConfirmLargeModel] = useState<WebGPUPreset | null>(null);

  const [activeTestPreset, setActiveTestPreset] = useState<WebGPUPreset>(
    WEBGPU_MODEL_PRESETS.find((p) => p.id === 'smollm2-360m-onnx') ?? WEBGPU_MODEL_PRESETS[0],
  );
  const [testPrompt, setTestPrompt] = useState('Explain WebGPU vs WebAssembly SIMD inference in 3 crisp points.');
  const [testOutput, setTestOutput] = useState('');
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [testTelemetry, setTestTelemetry] = useState<InferenceTelemetry | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const refreshRuntimeState = async () => {
    const hw = await inspectBrowserHardware();
    setHardware(hw);
    setRuntimeSnap(getGpuRuntimeSnapshot());
    const verifiedIds = await inspectCachedPresetIds(WEBGPU_MODEL_PRESETS);
    setCached((prev) => {
      const next: Record<string, CachedPresetState> = {};
      for (const id of verifiedIds) {
        const preset = WEBGPU_MODEL_PRESETS.find((p) => p.id === id);
        if (preset) {
          next[id] = prev[id] ?? {
            id,
            cachedAt: Date.now(),
            sizeMb: preset.downloadSizeMb,
            runtimeMode: hw.webGpuSupported ? 'webgpu' : 'wasm-fallback',
          };
        }
      }
      try {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage limit
      }
      return next;
    });
  };

  useEffect(() => {
    void refreshRuntimeState();
  }, []);

  const persistCached = (next: Record<string, CachedPresetState>) => {
    setCached(next);
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const resourceCfg = useMemo(
    () =>
      hardware
        ? computeDynamicResourceConfig(hardware, mode)
        : computeDynamicResourceConfig(
            {
              webGpuSupported: false,
              shaderF16Supported: false,
              estimatedVramMb: null,
              deviceMemoryGb: null,
              recommendedMaxModelMb: 1000,
            },
            mode,
          ),
    [hardware, mode],
  );

  const filteredPresets = useMemo(() => {
    return WEBGPU_MODEL_PRESETS.filter((p) => {
      if (category !== 'All' && p.category !== category) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.repoId.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [category, query]);

  const initiateDownload = (preset: WebGPUPreset) => {
    setDownloadError(null);
    if (requiresLargeDownloadWarning(preset)) {
      setConfirmLargeModel(preset);
      return;
    }
    void runModelDownload(preset);
  };

  const runModelDownload = async (preset: WebGPUPreset) => {
    setConfirmLargeModel(null);
    setDownloadError(null);
    setDownloadingId(preset.id);
    setDownloadProgress(0);
    setDownloadStatus(`Initializing ${preset.runtime} worker for ${preset.repoId}...`);

    try {
      const res = await downloadAndCachePreset(preset, (update) => {
        setDownloadProgress(Math.max(0, Math.min(100, update.progress)));
        setDownloadStatus(update.text);
      });

      const next: Record<string, CachedPresetState> = {
        ...cached,
        [preset.id]: {
          id: preset.id,
          cachedAt: Date.now(),
          sizeMb: preset.downloadSizeMb,
          runtimeMode: res.backend,
        },
      };
      persistCached(next);
      setActiveTestPreset(preset);
      setRuntimeSnap(getGpuRuntimeSnapshot());
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteCached = async (id: string) => {
    const preset = WEBGPU_MODEL_PRESETS.find((p) => p.id === id);
    if (preset) {
      await deleteWebGPUModel(preset.repoId).catch(() => undefined);
    }
    const next = { ...cached };
    delete next[id];
    persistCached(next);
    setRuntimeSnap(getGpuRuntimeSnapshot());
  };

  const handleReleaseMemory = async () => {
    await releaseUnusedGpuResources();
    setRuntimeSnap(getGpuRuntimeSnapshot());
    setTestStatus('Released GPU buffers and worker sessions.');
    setTimeout(() => setTestStatus(null), 2500);
  };

  const handleStopWorkerTest = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsTesting(false);
    setTestStatus('Generation stopped by user.');
  };

  const handleRunRealInference = async () => {
    if (!testPrompt.trim()) return;
    setIsTesting(true);
    setTestOutput('');
    setTestError(null);
    setTestTelemetry(null);
    setTestStatus(`Routing ${activeTestPreset.name} (${GPU_PERFORMANCE_PROFILES[mode].label})...`);

    const controller = new AbortController();
    abortRef.current = controller;
    let acc = '';

    try {
      await runGpuWebInference(
        {
          prompt: testPrompt,
          requestedModelId: activeTestPreset.repoId,
          messages: [{ role: 'user', content: testPrompt }],
          performanceMode: mode,
          allowCloudFailover: autoFailover,
          ollamaEndpoint,
          sessionId,
          signal: controller.signal,
        },
        (progress) => {
          setTestStatus(`${progress.progress}% · ${progress.text}`);
        },
        (delta) => {
          if (delta.text) {
            acc += delta.text;
            setTestOutput(acc);
            setTestStatus(null);
          }
          if (delta.telemetry) {
            setTestTelemetry(delta.telemetry);
          }
          if (delta.done) {
            setRuntimeSnap(getGpuRuntimeSnapshot());
          }
        },
      );
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setTestError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setIsTesting(false);
      setTestStatus(null);
      abortRef.current = null;
      setRuntimeSnap(getGpuRuntimeSnapshot());
    }
  };

  const totalCachedMb = Object.values(cached).reduce((acc, c) => acc + c.sizeMb, 0);

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">
              GPUWEB AI Engine — Ultra-Fast Worker Lab
            </h1>
            <p className="text-sm text-neutral-400 mt-1">
              Off-main-thread WebGPU &amp; WebAssembly workers, quantized weights, dynamic batching,
              session reuse, and automatic failover across {WEBGPU_MODEL_PRESETS.length} presets.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleReleaseMemory}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#151515] hover:bg-[#1f1f1f] border border-white/10 text-xs font-medium text-neutral-200 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-neutral-400" />
              <span>Release GPU Memory</span>
            </button>
            <div className="text-xs font-mono text-neutral-300 bg-[#151515] border border-white/10 rounded-xl px-4 py-2 tabular-nums">
              Cached: {Object.keys(cached).length} · {(totalCachedMb / 1024).toFixed(2)} GB
            </div>
          </div>
        </div>

        {/* Real Hardware & Dynamic Resource Banner */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
            <div className="text-xs text-neutral-400">Hardware Acceleration</div>
            <div className="text-sm font-semibold text-white mt-1 flex items-center gap-2">
              <Cpu
                className={`w-4 h-4 ${
                  hardware?.webGpuSupported ? 'text-emerald-400' : 'text-amber-400'
                }`}
              />
              <span>
                {hardware
                  ? hardware.webGpuSupported
                    ? 'WebGPU Active'
                    : 'CPU / WASM Fallback'
                  : 'Probing GPU...'}
              </span>
            </div>
            <div className="text-[11px] text-neutral-400 mt-1 truncate">
              {hardware?.adapterName ?? 'Inspecting navigator.gpu'}
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
            <div className="text-xs text-neutral-400">Dynamic Batch &amp; Context</div>
            <div className="text-sm font-semibold text-white mt-1 font-mono tabular-nums">
              Batch {resourceCfg.batchSize} · {(resourceCfg.recommendedContextWindow / 1024).toFixed(0)}K ctx
            </div>
            <div className="text-[11px] text-neutral-400 mt-1">
              Max {resourceCfg.maxConcurrentLoadedModels} active model{resourceCfg.maxConcurrentLoadedModels > 1 ? 's' : ''} ({resourceCfg.lowMemoryDevice ? 'Low-Mem Guard' : 'High-VRAM'})
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
            <div className="text-xs text-neutral-400">Quantization &amp; Session</div>
            <div className="text-sm font-semibold text-white mt-1 font-mono">
              {hardware?.webGpuSupported
                ? `${resourceCfg.preferredWebGpuQuant} (WebGPU)`
                : `${resourceCfg.preferredWasmDtype} (WASM ONNX)`}
            </div>
            <div className="text-[11px] text-neutral-400 mt-1 truncate">
              {runtimeSnap.warmInMemory
                ? `Warm Worker: ${runtimeSnap.activeModelId}`
                : 'Worker Standby (Cold)'}
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-2xl p-4">
            <div className="text-xs text-neutral-400">Automatic Failover</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck
                  className={`w-4 h-4 ${autoFailover ? 'text-blue-400' : 'text-neutral-500'}`}
                />
                <span>{autoFailover ? 'Enabled' : 'Local Only'}</span>
              </span>
              <input
                type="checkbox"
                aria-label="Enable Automatic Cloud and Ollama Failover"
                checked={autoFailover}
                onChange={(e) => setFailover(e.target.checked)}
                className="w-4 h-4 accent-blue-600 cursor-pointer"
              />
            </div>
            <div className="text-[11px] text-neutral-400 mt-1">
              WebGPU → WASM → Ollama → Cloud SSE
            </div>
          </div>
        </div>

        {/* Performance Modes + Live Streaming Bench */}
        <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="text-xs text-blue-400 font-medium">
                Active Target: {activeTestPreset.name} ({activeTestPreset.runtime} · {activeTestPreset.quantization})
              </div>
              <h2 className="text-base font-semibold text-white mt-0.5">
                Real-Time Streaming Worker Runner
              </h2>
            </div>

            {/* 3 Performance Modes */}
            <div
              role="group"
              aria-label="GPUWEB Performance Mode"
              className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#0b0b0b] border border-white/10"
            >
              {(
                [
                  { id: 'fast' as const, label: 'Fast', icon: Zap },
                  { id: 'balanced' as const, label: 'Balanced', icon: Scale },
                  { id: 'deep_thinking' as const, label: 'Deep Thinking', icon: Brain },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMode(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-neutral-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-neutral-400">
            {GPU_PERFORMANCE_PROFILES[mode].shortDesc} · Max {GPU_PERFORMANCE_PROFILES[mode].maxTokens} tok · Window {resourceCfg.recommendedContextWindow}
          </p>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              aria-label="GPUWEB Inference Prompt"
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isTesting) void handleRunRealInference();
              }}
              className="flex-1 bg-[#0b0b0b] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-white/25"
            />
            <div className="flex items-center gap-2 shrink-0">
              {isTesting ? (
                <button
                  type="button"
                  onClick={handleStopWorkerTest}
                  className="px-4 py-2 rounded-xl bg-white text-[#090909] hover:bg-neutral-200 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRunRealInference()}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Stream</span>
                </button>
              )}
              {!isTesting && testOutput && (
                <button
                  type="button"
                  onClick={() => void handleRunRealInference()}
                  aria-label="Regenerate worker test"
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Regenerate</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Telemetry Strip */}
          {(testStatus || testTelemetry || testError) && (
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums pt-1">
              {testTelemetry && (
                <>
                  <span className="px-2.5 py-1 rounded-lg bg-[#0b0b0b] border border-white/10 text-neutral-200">
                    Backend: {testTelemetry.backendLabel}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-lg border ${
                      testTelemetry.gpuAccelerated
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    {testTelemetry.gpuAccelerated ? 'GPU Accelerated' : 'CPU / Failover Path'}
                  </span>
                  {testTelemetry.ttftMs !== undefined && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#0b0b0b] border border-white/10 text-blue-300">
                      TTFT: {testTelemetry.ttftMs}ms
                    </span>
                  )}
                  {testTelemetry.tokensPerSec !== undefined && (
                    <span className="px-2.5 py-1 rounded-lg bg-[#0b0b0b] border border-white/10 text-cyan-300">
                      Speed: {testTelemetry.tokensPerSec} tok/s
                    </span>
                  )}
                </>
              )}
              {testStatus && <span className="text-neutral-400 font-sans">{testStatus}</span>}
            </div>
          )}

          {testError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {testError}
            </div>
          )}

          {testOutput && (
            <div className="p-4 rounded-xl bg-[#0b0b0b] border border-white/10 text-sm text-neutral-100 whitespace-pre-wrap leading-relaxed">
              {testOutput}
            </div>
          )}
        </div>

        {downloadError && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
            {downloadError}
          </div>
        )}

        {/* Search & Category Tabs */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter 45 open-source presets by model family, repo ID, or quantization..."
              className="w-full bg-[#141414] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-neutral-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCategory('All')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                category === 'All'
                  ? 'bg-white text-[#090909]'
                  : 'bg-[#151515] text-neutral-300 hover:bg-[#202020]'
              }`}
            >
              All ({WEBGPU_MODEL_PRESETS.length})
            </button>
            {WEBGPU_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  category === cat
                    ? 'bg-white text-[#090909]'
                    : 'bg-[#151515] text-neutral-300 hover:bg-[#202020]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Presets Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPresets.map((preset) => {
            const isCached = Boolean(cached[preset.id]);
            const isDownloading = downloadingId === preset.id;
            const exceedsMem =
              hardware?.recommendedMaxModelMb !== undefined &&
              preset.vramRequiredMb > hardware.recommendedMaxModelMb;

            return (
              <div
                key={preset.id}
                className="bg-[#131313] border border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-neutral-400">
                        {preset.category} · {preset.runtime}
                      </div>
                      <h3 className="text-sm font-semibold text-white mt-0.5">{preset.name}</h3>
                    </div>
                    {isCached && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Cached
                      </span>
                    )}
                  </div>

                  <div className="font-mono text-[11px] text-neutral-400 truncate">
                    {preset.repoId}
                  </div>
                  <p className="text-xs text-neutral-300 leading-relaxed">{preset.description}</p>

                  <div className="text-[11px] text-neutral-400 flex flex-wrap gap-x-2 gap-y-1 font-mono tabular-nums pt-1">
                    <span>{preset.parameters}</span>
                    <span>·</span>
                    <span>{preset.quantization}</span>
                    <span>·</span>
                    <span>Download: {preset.downloadSizeMb} MB</span>
                    <span>·</span>
                    <span>VRAM: {preset.vramRequiredMb} MB</span>
                  </div>

                  {exceedsMem && (
                    <div className="flex items-center gap-1.5 text-[11px] text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Exceeds estimated device memory ({preset.supportsCpuFallback ? 'CPU fallback supported' : 'May OOM'})
                      </span>
                    </div>
                  )}
                </div>

                {isDownloading ? (
                  <div className="space-y-1.5 pt-2 border-t border-white/5">
                    <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all"
                        style={{ width: `${downloadProgress}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-neutral-400 truncate">{downloadStatus}</div>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-2">
                    {isCached ? (
                      <>
                        {onUseInChat && supportedWebLLMIds.has(preset.repoId) && (
                          <button
                            type="button"
                            onClick={() => onUseInChat('webgpu', preset.repoId)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
                          >
                            <span>Chat Free</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTestPreset(preset)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Run Stream</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCached(preset.id)}
                          aria-label={`Delete cached ${preset.name}`}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/20 text-neutral-300 hover:text-red-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => initiateDownload(preset)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-neutral-200 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Cache ({preset.downloadSizeMb} MB)</span>
                        </button>
                        {onUseInChat && supportedWebLLMIds.has(preset.repoId) && (
                          <button
                            type="button"
                            onClick={() => onUseInChat('webgpu', preset.repoId)}
                            className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-xs font-medium text-blue-300 transition-colors whitespace-nowrap"
                          >
                            Chat Free
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Large Model Download Warning Modal */}
        {confirmLargeModel && (
          <div
            role="dialog"
            aria-label="Large Model Download Warning"
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          >
            <div className="max-w-md w-full bg-[#181818] border border-white/15 rounded-2xl p-6 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3 text-amber-400">
                <HardDrive className="w-5 h-5 shrink-0" />
                <h2 className="text-base font-semibold text-white">Large Model Download Warning</h2>
              </div>
              <p className="text-xs text-neutral-300 leading-relaxed">
                <strong>{confirmLargeModel.name}</strong> requires{' '}
                <strong className="font-mono">{confirmLargeModel.downloadSizeMb} MB</strong> of
                download bandwidth and approximately{' '}
                <strong className="font-mono">{confirmLargeModel.vramRequiredMb} MB</strong> of
                GPU/RAM memory. Proceed only on a stable connection.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmLargeModel(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => runModelDownload(confirmLargeModel)}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                >
                  Confirm &amp; Download
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
