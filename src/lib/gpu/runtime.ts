import {
  CreateWebWorkerMLCEngine,
  deleteModelAllInfoInCache,
  hasModelInCache,
  prebuiltAppConfig,
  type InitProgressReport,
  type WebWorkerMLCEngine,
} from '@mlc-ai/web-llm';
import {
  computeDynamicResourceConfig,
  computeRealSpeedMetrics,
  estimateTokenIncrement,
  GPU_PERFORMANCE_PROFILES,
  selectOptimalGpuModel,
  trimConversationForInference,
} from './enginePolicy';
import {
  inspectBrowserHardware,
  type BrowserHardwareReport,
  type WebGPUPreset,
} from './presets';
import { checkOllamaConnection, streamOllamaChat } from '../ollama/client';
import type {
  GpuInferenceBackend,
  GpuPerformanceMode,
  InferenceTelemetry,
} from '../types';

export interface WebGPUProgressUpdate {
  progress: number;
  text: string;
}

export interface WebGPUStreamDelta {
  text?: string;
  done?: boolean;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  telemetry?: InferenceTelemetry;
}

export interface GpuWebRunRequest {
  prompt: string;
  requestedModelId?: string;
  messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string;
  }>;
  performanceMode: GpuPerformanceMode;
  allowCloudFailover: boolean;
  ollamaEndpoint?: string;
  sessionId?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface GpuRuntimeStatusSnapshot {
  activeBackend: GpuInferenceBackend | 'idle';
  activeModelId: string | null;
  workerActive: boolean;
  warmInMemory: boolean;
  deviceLostCount: number;
  lastError: string | null;
}

let activeWebLlmEngine: WebWorkerMLCEngine | null = null;
let activeWebLlmWorker: Worker | null = null;
let activeWebLlmModelId: string | null = null;
let webLlmLoadPromise: Promise<WebWorkerMLCEngine> | null = null;

let transformersWorker: Worker | null = null;
let activeOnnxModelKey: string | null = null;

let deviceLostCount = 0;
let lastRuntimeError: string | null = null;
let lastActiveBackend: GpuInferenceBackend | 'idle' = 'idle';

export function getSupportedWebLLMModelIds(): Set<string> {
  return new Set(prebuiltAppConfig.model_list.map((m) => m.model_id));
}

export function getGpuRuntimeSnapshot(): GpuRuntimeStatusSnapshot {
  return {
    activeBackend: lastActiveBackend,
    activeModelId: activeWebLlmModelId ?? (activeOnnxModelKey?.split('::')[0] || null),
    workerActive: Boolean(activeWebLlmWorker || transformersWorker),
    warmInMemory: Boolean(activeWebLlmEngine || activeOnnxModelKey),
    deviceLostCount,
    lastError: lastRuntimeError,
  };
}

export async function verifyWebGPUAvailable(): Promise<{
  ok: boolean;
  reason?: string;
  hardware?: BrowserHardwareReport;
}> {
  const hardware = await inspectBrowserHardware();
  if (!hardware.webGpuSupported) {
    return {
      ok: false,
      hardware,
      reason: hardware.adapterName,
    };
  }
  return { ok: true, hardware };
}

export async function isWebGPUModelCached(modelId: string): Promise<boolean> {
  try {
    if (getSupportedWebLLMModelIds().has(modelId)) {
      return await hasModelInCache(modelId, prebuiltAppConfig);
    }
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      for (const name of names) {
        if (name.includes('transformers') || name.includes('onnx') || name.includes('webllm')) {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          if (keys.some((req) => req.url.includes(modelId))) {
            return true;
          }
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function inspectCachedPresetIds(presets: WebGPUPreset[]): Promise<string[]> {
  const hits: string[] = [];
  await Promise.all(
    presets.map(async (preset) => {
      if (await isWebGPUModelCached(preset.repoId)) {
        hits.push(preset.id);
      }
    }),
  );
  return hits;
}

export async function deleteWebGPUModel(modelId: string): Promise<void> {
  if (activeWebLlmEngine && activeWebLlmModelId === modelId) {
    try {
      await activeWebLlmEngine.unload();
    } catch {
      // ignore unload race
    }
    activeWebLlmWorker?.terminate();
    activeWebLlmWorker = null;
    activeWebLlmEngine = null;
    activeWebLlmModelId = null;
  }
  if (activeOnnxModelKey?.startsWith(`${modelId}::`)) {
    transformersWorker?.postMessage({ type: 'dispose' });
    activeOnnxModelKey = null;
  }
  try {
    await deleteModelAllInfoInCache(modelId, prebuiltAppConfig);
  } catch {
    // Non-MLC model; clean matching cache entries below
  }
  if (typeof caches !== 'undefined') {
    const names = await caches.keys();
    for (const name of names) {
      if (name.includes('transformers') || name.includes('onnx')) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        await Promise.all(
          keys
            .filter((req) => req.url.includes(modelId))
            .map((req) => cache.delete(req)),
        );
      }
    }
  }
}

export async function releaseUnusedGpuResources(): Promise<void> {
  if (activeWebLlmEngine) {
    try {
      await activeWebLlmEngine.unload();
    } catch {
      // ignore
    }
    activeWebLlmEngine = null;
    activeWebLlmModelId = null;
  }
  if (activeWebLlmWorker) {
    activeWebLlmWorker.terminate();
    activeWebLlmWorker = null;
  }
  if (transformersWorker) {
    transformersWorker.postMessage({ type: 'dispose' });
    transformersWorker.terminate();
    transformersWorker = null;
    activeOnnxModelKey = null;
  }
  lastActiveBackend = 'idle';
}

function attachWebGpuDeviceLossMonitor(onLost: () => void) {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & { gpu?: { requestAdapter: () => Promise<any> } };
  if (!nav.gpu) return;
  void nav.gpu
    .requestAdapter()
    .then((adapter) => adapter?.requestDevice?.())
    .then((probeDevice) => {
      if (!probeDevice?.lost) return;
      void probeDevice.lost.then(() => {
        deviceLostCount += 1;
        onLost();
      });
    })
    .catch(() => {
      // Ignore probe error
    });
}

export async function ensureWebGPUEngine(
  modelId: string,
  onProgress?: (update: WebGPUProgressUpdate) => void,
): Promise<WebWorkerMLCEngine> {
  const gpuCheck = await verifyWebGPUAvailable();
  if (!gpuCheck.ok) {
    throw new Error(gpuCheck.reason || 'WebGPU unavailable.');
  }

  const supportedIds = getSupportedWebLLMModelIds();
  if (!supportedIds.has(modelId)) {
    throw new Error(
      `Model "${modelId}" is not in the bundled WebLLM prebuilt catalog.`,
    );
  }

  if (activeWebLlmEngine && activeWebLlmModelId === modelId) {
    return activeWebLlmEngine;
  }

  if (webLlmLoadPromise && activeWebLlmModelId === modelId) {
    return webLlmLoadPromise;
  }

  // Reclaim previous engine on single-model memory constraint before spawning next
  if (activeWebLlmEngine) {
    try {
      await activeWebLlmEngine.unload();
    } catch {
      // ignore unload error
    }
    activeWebLlmEngine = null;
  }
  if (activeWebLlmWorker) {
    activeWebLlmWorker.terminate();
    activeWebLlmWorker = null;
  }

  activeWebLlmModelId = modelId;
  const worker = new Worker(new URL('./webllm.worker.ts', import.meta.url), {
    type: 'module',
  });
  activeWebLlmWorker = worker;

  attachWebGpuDeviceLossMonitor(() => {
    activeWebLlmEngine = null;
    activeWebLlmModelId = null;
    activeWebLlmWorker?.terminate();
    activeWebLlmWorker = null;
    lastRuntimeError = 'WebGPU device lost — session reset for clean recovery.';
  });

  webLlmLoadPromise = CreateWebWorkerMLCEngine(worker, modelId, {
    appConfig: prebuiltAppConfig,
    initProgressCallback: (report: InitProgressReport) => {
      onProgress?.({
        progress: Math.round((report.progress ?? 0) * 100),
        text: report.text || 'Loading quantized WebGPU shards in worker...',
      });
    },
  })
    .then((engine) => {
      activeWebLlmEngine = engine;
      activeWebLlmModelId = modelId;
      lastActiveBackend = 'webgpu-mlc-worker';
      lastRuntimeError = null;
      return engine;
    })
    .catch((err) => {
      activeWebLlmEngine = null;
      activeWebLlmModelId = null;
      activeWebLlmWorker?.terminate();
      activeWebLlmWorker = null;
      lastRuntimeError = err instanceof Error ? err.message : String(err);
      throw err;
    })
    .finally(() => {
      webLlmLoadPromise = null;
    });

  return webLlmLoadPromise;
}

function getOrCreateTransformersWorker(): Worker {
  if (!transformersWorker) {
    transformersWorker = new Worker(new URL('./transformers.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return transformersWorker;
}

async function runTransformersWorkerInference(params: {
  modelId: string;
  device: 'webgpu' | 'wasm';
  dtype: 'q4' | 'q8';
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxNewTokens: number;
  temperature: number;
  topP: number;
  signal?: AbortSignal;
  onProgress: (update: WebGPUProgressUpdate) => void;
  onToken: (chunk: string) => void;
}): Promise<void> {
  const worker = getOrCreateTransformersWorker();
  const requestId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      params.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      worker.postMessage({ type: 'interrupt' });
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const onErr = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'ONNX/WASM worker error'));
    };

    const onMsg = (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        requestId?: string;
        progress?: number;
        text?: string;
        error?: string;
      };
      if (data.requestId && data.requestId !== requestId) return;

      if (data.type === 'progress') {
        params.onProgress({
          progress: data.progress ?? 0,
          text: data.text ?? 'Preparing quantized ONNX session...',
        });
      } else if (data.type === 'delta' && data.text) {
        activeOnnxModelKey = `${params.modelId}::${params.device}::${params.dtype}`;
        params.onToken(data.text);
      } else if (data.type === 'done') {
        activeOnnxModelKey = `${params.modelId}::${params.device}::${params.dtype}`;
        cleanup();
        resolve();
      } else if (data.type === 'error') {
        cleanup();
        reject(new Error(data.error || 'WASM/ONNX inference failed.'));
      }
    };

    if (params.signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);
    params.signal?.addEventListener('abort', onAbort, { once: true });

    worker.postMessage({
      type: 'generate',
      requestId,
      modelId: params.modelId,
      device: params.device,
      dtype: params.dtype,
      messages: params.messages,
      maxNewTokens: params.maxNewTokens,
      temperature: params.temperature,
      topP: params.topP,
    });
  });
}

/**
 * Genuinely downloads and warms a preset model in its respective browser Worker
 * (WebLLM CacheStorage/IndexedDB or Transformers.js Cache API). Zero fake timers.
 */
export async function downloadAndCachePreset(
  preset: WebGPUPreset,
  onProgress: (update: WebGPUProgressUpdate) => void,
): Promise<{ backend: string; cached: boolean }> {
  const hw = await inspectBrowserHardware();

  if (preset.runtime === 'WebLLM') {
    if (!hw.webGpuSupported) {
      throw new Error(
        `WebGPU hardware unavailable (${hw.adapterName}). Select an ONNX/Transformers.js model for CPU WebAssembly execution or enable Cloud Failover.`,
      );
    }
    await ensureWebGPUEngine(preset.repoId, onProgress);
    return { backend: `WebGPU Worker (${preset.quantization})`, cached: true };
  }

  const worker = getOrCreateTransformersWorker();
  const device: 'webgpu' | 'wasm' = hw.webGpuSupported ? 'webgpu' : 'wasm';
  const dtype: 'q4' | 'q8' = preset.quantization.includes('8') ? 'q8' : 'q4';
  const requestId = `load_${Date.now()}`;

  await new Promise<void>((resolve, reject) => {
    const onMsg = (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        requestId?: string;
        progress?: number;
        text?: string;
        error?: string;
      };
      if (data.requestId !== requestId) return;
      if (data.type === 'progress') {
        onProgress({ progress: data.progress ?? 0, text: data.text ?? 'Downloading ONNX shards...' });
      } else if (data.type === 'loaded') {
        activeOnnxModelKey = `${preset.repoId}::${device}::${dtype}`;
        worker.removeEventListener('message', onMsg);
        resolve();
      } else if (data.type === 'error') {
        worker.removeEventListener('message', onMsg);
        reject(new Error(data.error || 'Failed to cache ONNX weights.'));
      }
    };
    worker.addEventListener('message', onMsg);
    worker.postMessage({
      type: 'load',
      requestId,
      modelId: preset.repoId,
      device,
      dtype,
    });
  });

  return {
    backend: `${device === 'webgpu' ? 'WebGPU ONNX' : 'WebAssembly INT4/INT8'} Worker`,
    cached: true,
  };
}

/**
 * Legacy helper kept compatible for callers needing direct WebGPU MLC chat.
 */
export async function streamWebGPUChat(
  request: {
    modelId: string;
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
  },
  onProgress: (update: WebGPUProgressUpdate) => void,
  onDelta: (delta: WebGPUStreamDelta) => void,
): Promise<void> {
  const startedAtMs = performance.now();
  let firstTokenAtMs: number | null = null;
  let emittedTokens = 0;

  const engine = await ensureWebGPUEngine(request.modelId, onProgress);
  if (request.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const abortListener = () => {
    try {
      engine.interruptGenerate();
    } catch {
      // ignore
    }
  };
  request.signal?.addEventListener('abort', abortListener, { once: true });

  try {
    const completion = await engine.chat.completions.create({
      messages: request.messages,
      stream: true,
      stream_options: { include_usage: true },
      temperature: request.temperature,
      max_tokens: request.maxTokens,
    });

    let promptTokens = 0;
    let completionTokens = 0;

    for await (const chunk of completion) {
      if (request.signal?.aborted) break;
      const content = chunk.choices?.[0]?.delta?.content;
      if (content) {
        const nowMs = performance.now();
        if (firstTokenAtMs === null) firstTokenAtMs = nowMs;
        emittedTokens += estimateTokenIncrement(content);
        const metrics = computeRealSpeedMetrics({
          startedAtMs,
          firstTokenAtMs,
          nowMs,
          emittedTokens,
        });
        onDelta({
          text: content,
          telemetry: {
            backend: 'webgpu-mlc-worker',
            backendLabel: 'WebGPU Worker (MLC)',
            gpuAccelerated: true,
            ttftMs: metrics.ttftMs,
            tokensPerSec: metrics.tokensPerSec,
          },
        });
      }
      if (chunk.usage) {
        promptTokens = chunk.usage.prompt_tokens ?? promptTokens;
        completionTokens = chunk.usage.completion_tokens ?? completionTokens;
      }
    }

    const finalTokens = completionTokens > 0 ? completionTokens : emittedTokens;
    const finalMetrics = computeRealSpeedMetrics({
      startedAtMs,
      firstTokenAtMs,
      nowMs: performance.now(),
      emittedTokens: finalTokens,
    });

    onDelta({
      done: true,
      promptTokens,
      completionTokens: finalTokens,
      totalTokens: promptTokens + finalTokens,
      telemetry: {
        backend: 'webgpu-mlc-worker',
        backendLabel: 'WebGPU Worker (MLC)',
        gpuAccelerated: true,
        ttftMs: finalMetrics.ttftMs,
        tokensPerSec: finalMetrics.tokensPerSec,
      },
    });
  } finally {
    request.signal?.removeEventListener('abort', abortListener);
  }
}

/**
 * Primary Ultra-Fast GPUWEB AI execution entrypoint with:
 * - Off-main-thread Web Workers (WebGPU MLC / ONNX WebAssembly)
 * - Smart Performance Mode tuning (Fast / Balanced / Deep Thinking)
 * - Dynamic batch & context sizing
 * - Warm session reuse & GPU loss recovery
 * - Real TTFT & tok/s measurement
 * - Multi-tier automatic failover (WebGPU -> WASM Worker -> Ollama Local -> Cloud SSE)
 */
export async function runGpuWebInference(
  request: GpuWebRunRequest,
  onProgress: (update: WebGPUProgressUpdate) => void,
  onDelta: (delta: WebGPUStreamDelta) => void,
): Promise<void> {
  const hardware = await inspectBrowserHardware();
  const profile = GPU_PERFORMANCE_PROFILES[request.performanceMode];
  const cachedIds = await Promise.all(
    prebuiltAppConfig.model_list.slice(0, 20).map(async (m) =>
      (await isWebGPUModelCached(m.model_id)) ? m.model_id : null,
    ),
  );

  const plan = selectOptimalGpuModel({
    prompt: request.prompt,
    historyCount: request.messages.length,
    requestedModelId: request.requestedModelId,
    mode: request.performanceMode,
    hardware,
    cachedModelIds: cachedIds.filter((id): id is string => Boolean(id)),
    activeWarmModelId: activeWebLlmModelId,
  });

  const resourceCfg = computeDynamicResourceConfig(hardware, request.performanceMode);
  const trimmedMessages = trimConversationForInference(
    [
      {
        role: 'system',
        content: `${request.messages.find((m) => m.role === 'system')?.content || 'You are ASTRA AI 6.'}\n${profile.systemDirective}`,
      },
      ...request.messages.filter((m) => m.role !== 'system'),
    ],
    request.performanceMode,
    resourceCfg.recommendedContextWindow,
  );

  const startedAtMs = performance.now();
  let firstTokenAtMs: number | null = null;
  let emittedTokens = 0;
  let failoverFrom: string | undefined;

  const makeTelemetry = (
    backend: GpuInferenceBackend,
    backendLabel: string,
    gpuAccelerated: boolean,
    quantization?: string,
    overrideTokens?: number,
  ): InferenceTelemetry => {
    const metrics = computeRealSpeedMetrics({
      startedAtMs,
      firstTokenAtMs,
      nowMs: performance.now(),
      emittedTokens: overrideTokens ?? emittedTokens,
    });
    return {
      backend,
      backendLabel,
      gpuAccelerated,
      quantization,
      ttftMs: metrics.ttftMs,
      tokensPerSec: metrics.tokensPerSec,
      performanceMode: request.performanceMode,
      failoverFrom,
    };
  };

  // Tier 1: WebGPU Worker (only when browser genuinely exposes a WebGPU adapter)
  if (hardware.webGpuSupported && getSupportedWebLLMModelIds().has(plan.webGpuModelId)) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let emittedInAttempt = false;
      try {
        onProgress({
          progress: 5,
          text:
            activeWebLlmModelId === plan.webGpuModelId
              ? `Reusing warm WebGPU session (${plan.webGpuModelId})...`
              : `Initializing WebGPU Worker (${plan.webGpuModelId}, ${resourceCfg.preferredWebGpuQuant})...`,
        });

        await streamWebGPUChat(
          {
            modelId: plan.webGpuModelId,
            messages: trimmedMessages,
            temperature: request.temperature ?? profile.temperature,
            maxTokens: request.maxTokens ?? profile.maxTokens,
            signal: request.signal,
          },
          onProgress,
          (d) => {
            if (d.text) {
              emittedInAttempt = true;
              if (firstTokenAtMs === null) firstTokenAtMs = performance.now();
              emittedTokens += estimateTokenIncrement(d.text);
              onDelta({
                text: d.text,
                telemetry: makeTelemetry(
                  'webgpu-mlc-worker',
                  `WebGPU Worker (${plan.webGpuModelId})`,
                  true,
                  resourceCfg.preferredWebGpuQuant,
                ),
              });
            }
            if (d.done) {
              lastActiveBackend = 'webgpu-mlc-worker';
              const finalTok = d.completionTokens ?? emittedTokens;
              onDelta({
                done: true,
                promptTokens: d.promptTokens,
                completionTokens: finalTok,
                totalTokens: (d.promptTokens ?? 0) + finalTok,
                telemetry: makeTelemetry(
                  'webgpu-mlc-worker',
                  `WebGPU Worker (${plan.webGpuModelId})`,
                  true,
                  resourceCfg.preferredWebGpuQuant,
                  finalTok,
                ),
              });
            }
          },
        );
        return;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        lastRuntimeError = err instanceof Error ? err.message : String(err);
        // Reset worker once on transient/device-loss failure if no tokens were emitted
        if (attempt === 0 && !emittedInAttempt) {
          await releaseUnusedGpuResources();
          continue;
        }
        failoverFrom = `WebGPU Worker (${lastRuntimeError})`;
        break;
      }
    }
  } else {
    failoverFrom = hardware.webGpuSupported
      ? `Unsupported WebLLM preset`
      : 'WebGPU unavailable on this browser';
  }

  // Tier 2: WebAssembly Worker (Real INT4/INT8 ONNX quantized execution off main thread)
  try {
    onProgress({
      progress: 12,
      text: `Starting WebAssembly Worker (${plan.wasmFallbackModelId}, ${resourceCfg.preferredWasmDtype})...`,
    });

    await runTransformersWorkerInference({
      modelId: plan.wasmFallbackModelId,
      device: 'wasm',
      dtype: resourceCfg.preferredWasmDtype,
      messages: trimmedMessages,
      maxNewTokens: Math.min(profile.maxTokens, 768),
      temperature: request.temperature ?? profile.temperature,
      topP: profile.topP,
      signal: request.signal,
      onProgress,
      onToken: (text) => {
        if (firstTokenAtMs === null) firstTokenAtMs = performance.now();
        emittedTokens += estimateTokenIncrement(text);
        onDelta({
          text,
          telemetry: makeTelemetry(
            'wasm-onnx-worker',
            `WebAssembly Worker (${plan.wasmFallbackModelId.split('/').pop()})`,
            false,
            resourceCfg.preferredWasmDtype,
          ),
        });
      },
    });

    lastActiveBackend = 'wasm-onnx-worker';
    onDelta({
      done: true,
      completionTokens: emittedTokens,
      totalTokens: emittedTokens,
      telemetry: makeTelemetry(
        'wasm-onnx-worker',
        `WebAssembly Worker (${plan.wasmFallbackModelId.split('/').pop()})`,
        false,
        resourceCfg.preferredWasmDtype,
      ),
    });
    return;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    const wasmErr = err instanceof Error ? err.message : String(err);
    lastRuntimeError = wasmErr;
    failoverFrom = `${failoverFrom ? `${failoverFrom} -> ` : ''}WASM Worker (${wasmErr})`;
  }

  // Tier 3: Lightweight Local Ollama Auto-Failover (browser -> user's 127.0.0.1:11434 if live)
  if (request.ollamaEndpoint) {
    try {
      const ollamaStatus = await checkOllamaConnection(request.ollamaEndpoint);
      if (ollamaStatus.connected && ollamaStatus.installedModels.length > 0) {
        const localModel = ollamaStatus.installedModels[0].name;
        onProgress({
          progress: 25,
          text: `Failing over to Ollama Local (${localModel})...`,
        });

        await streamOllamaChat(
          {
            endpoint: request.ollamaEndpoint,
            model: localModel,
            messages: trimmedMessages,
            options: {
              temperature: request.temperature ?? profile.temperature,
              num_ctx: resourceCfg.recommendedContextWindow,
              num_predict: request.maxTokens ?? profile.maxTokens,
            },
            think: request.performanceMode === 'deep_thinking',
            signal: request.signal,
          },
          (delta) => {
            if (delta.text) {
              if (firstTokenAtMs === null) firstTokenAtMs = performance.now();
              emittedTokens += estimateTokenIncrement(delta.text);
              onDelta({
                text: delta.text,
                telemetry: makeTelemetry(
                  'ollama-local',
                  `Ollama Local (${localModel})`,
                  false,
                  'local-gguf',
                ),
              });
            }
            if (delta.done) {
              lastActiveBackend = 'ollama-local';
              const finalTok = delta.evalCount ?? emittedTokens;
              onDelta({
                done: true,
                promptTokens: delta.promptEvalCount ?? 0,
                completionTokens: finalTok,
                totalTokens: (delta.promptEvalCount ?? 0) + finalTok,
                telemetry: makeTelemetry(
                  'ollama-local',
                  `Ollama Local (${localModel})`,
                  false,
                  'local-gguf',
                  finalTok,
                ),
              });
            }
          },
        );
        return;
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
    }
  }

  // Tier 4: Automatic Cloud Failover SSE via Backend Server Proxy (zero frontend API keys)
  if (request.allowCloudFailover) {
    onProgress({
      progress: 40,
      text: `Automatic Failover -> Cloud SSE (${plan.cloudFailoverModelId})...`,
    });

    const thinkingLevel =
      request.performanceMode === 'fast'
        ? 'standard'
        : request.performanceMode === 'deep_thinking'
        ? 'advanced'
        : 'auto';

    const res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(request.sessionId ? { 'x-astra-session': request.sessionId } : {}),
      },
      body: JSON.stringify({
        provider: 'gemini',
        modelId: plan.cloudFailoverModelId,
        messages: trimmedMessages,
        thinkingConfig: {
          level: thinkingLevel,
          responseLength: request.performanceMode === 'fast' ? 'concise' : 'balanced',
          streaming: true,
          temperature: request.temperature ?? profile.temperature,
          maxOutputTokens: request.maxTokens ?? profile.maxTokens,
        },
      }),
      signal: request.signal,
    });

    if (!res.ok || !res.body) {
      const errBody = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(
        `GPUWEB Auto-Failover failed across WebGPU, WASM, and Cloud: ${errBody.error || `HTTP ${res.status}`}`,
      );
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let promptTokens = 0;
    let completionTokens = 0;

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const evt = JSON.parse(payload) as {
              type: string;
              text?: string;
              error?: string;
              promptTokens?: number;
              completionTokens?: number;
            };
            if (evt.type === 'delta' && evt.text) {
              if (firstTokenAtMs === null) firstTokenAtMs = performance.now();
              emittedTokens += estimateTokenIncrement(evt.text);
              onDelta({
                text: evt.text,
                telemetry: makeTelemetry(
                  'cloud-failover-sse',
                  `Cloud Auto-Failover (${plan.cloudFailoverModelId})`,
                  false,
                  'cloud-sse',
                ),
              });
            } else if (evt.type === 'usage') {
              promptTokens = evt.promptTokens ?? promptTokens;
              completionTokens = evt.completionTokens ?? completionTokens;
            } else if (evt.type === 'error' && evt.error) {
              throw new Error(evt.error);
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
              throw parseErr;
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    lastActiveBackend = 'cloud-failover-sse';
    const finalTok = completionTokens > 0 ? completionTokens : emittedTokens;
    onDelta({
      done: true,
      promptTokens,
      completionTokens: finalTok,
      totalTokens: promptTokens + finalTok,
      telemetry: makeTelemetry(
        'cloud-failover-sse',
        `Cloud Auto-Failover (${plan.cloudFailoverModelId})`,
        false,
        'cloud-sse',
        finalTok,
      ),
    });
    return;
  }

  // Tier 5: Clear honest status when no backend is available or failover is disabled
  throw new Error(
    `GPUWEB local inference unavailable (${failoverFrom || 'No adapter/weights cached'}). Enable Automatic Cloud Failover or connect Ollama Local in Settings.`,
  );
}
