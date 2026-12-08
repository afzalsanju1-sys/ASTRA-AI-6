import type { GpuPerformanceMode } from '../types';
import {
  FREE_WEBGPU_CHAT_MODELS,
  WEBGPU_MODEL_PRESETS,
  type BrowserHardwareReport,
  type WebGPUPreset,
} from './presets';

export interface PerformanceModeProfile {
  mode: GpuPerformanceMode;
  label: string;
  shortDesc: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  maxHistoryTurns: number;
  contextWindowCap: number;
  preferLightweight: boolean;
  allowThinkingTags: boolean;
  systemDirective: string;
}

export const GPU_PERFORMANCE_PROFILES: Record<GpuPerformanceMode, PerformanceModeProfile> = {
  fast: {
    mode: 'fast',
    label: 'Fast Mode',
    shortDesc: 'Lowest TTFT, minimal reasoning overhead, concise direct answers',
    temperature: 0.35,
    topP: 0.88,
    maxTokens: 512,
    maxHistoryTurns: 4,
    contextWindowCap: 2048,
    preferLightweight: true,
    allowThinkingTags: false,
    systemDirective:
      'Be direct, concise, and prioritize fast, accurate answers without unnecessary preamble.',
  },
  balanced: {
    mode: 'balanced',
    label: 'Balanced Mode',
    shortDesc: 'Optimal balance of streaming speed, accuracy, and clarity (Default)',
    temperature: 0.65,
    topP: 0.92,
    maxTokens: 1536,
    maxHistoryTurns: 10,
    contextWindowCap: 4096,
    preferLightweight: false,
    allowThinkingTags: true,
    systemDirective:
      'Provide clear, well-structured, accurate responses tailored to the user prompt.',
  },
  deep_thinking: {
    mode: 'deep_thinking',
    label: 'Deep Thinking',
    shortDesc: 'Capable models and structured multi-step reasoning with live streaming',
    temperature: 0.5,
    topP: 0.95,
    maxTokens: 3072,
    maxHistoryTurns: 16,
    contextWindowCap: 8192,
    preferLightweight: false,
    allowThinkingTags: true,
    systemDirective:
      'Analyze complex aspects carefully step by step, verify edge cases, and present thorough technical reasoning.',
  },
};

export interface DynamicResourceConfig {
  batchSize: number;
  maxConcurrentLoadedModels: number;
  recommendedContextWindow: number;
  preferredWebGpuQuant: 'q4f16_1' | 'q4f32_1';
  preferredWasmDtype: 'q4' | 'q8';
  lowMemoryDevice: boolean;
}

/**
 * Computes dynamic batch size, KV-cache context cap, and quantization strategy
 * directly from real browser hardware telemetry without faking GPU capabilities.
 */
export function computeDynamicResourceConfig(
  hardware: Pick<
    BrowserHardwareReport,
    'webGpuSupported' | 'shaderF16Supported' | 'estimatedVramMb' | 'deviceMemoryGb' | 'recommendedMaxModelMb'
  >,
  mode: GpuPerformanceMode,
): DynamicResourceConfig {
  const modeProfile = GPU_PERFORMANCE_PROFILES[mode];
  const effectiveMemMb =
    hardware.estimatedVramMb ??
    (hardware.deviceMemoryGb ? hardware.deviceMemoryGb * 1024 : 2048);
  const lowMemoryDevice = !hardware.webGpuSupported || effectiveMemMb < 3500;

  let batchSize = 1;
  if (hardware.webGpuSupported) {
    if (effectiveMemMb >= 7500) batchSize = mode === 'fast' ? 8 : 6;
    else if (effectiveMemMb >= 4000) batchSize = 4;
    else batchSize = 2;
  } else {
    batchSize = 1; // WASM SIMD / single-batch keeps main & worker heap safe
  }

  const maxConcurrentLoadedModels = lowMemoryDevice ? 1 : effectiveMemMb >= 8000 ? 2 : 1;
  const hwContextCap = hardware.webGpuSupported
    ? effectiveMemMb >= 5000
      ? 8192
      : 4096
    : 2048;

  return {
    batchSize,
    maxConcurrentLoadedModels,
    recommendedContextWindow: Math.min(modeProfile.contextWindowCap, hwContextCap),
    preferredWebGpuQuant: hardware.shaderF16Supported ? 'q4f16_1' : 'q4f32_1',
    preferredWasmDtype: lowMemoryDevice ? 'q4' : 'q8',
    lowMemoryDevice,
  };
}

export type PromptComplexity = 'simple' | 'coding' | 'reasoning';

const CODE_HINT_RE =
  /\b(code|typescript|javascript|python|rust|sql|react|html|css|bug|debug|function|class|refactor|api|json|regex|algorithm)\b/i;
const REASON_HINT_RE =
  /\b(prove|theorem|architecture|compare|tradeoff|trade-off|analyze|derive|math|calculate|security|audit|strategy|explain why|step by step)\b/i;

export function classifyPromptComplexity(
  prompt: string,
  historyLength: number,
): PromptComplexity {
  const trimmed = prompt.trim();
  if (CODE_HINT_RE.test(trimmed)) return 'coding';
  if (REASON_HINT_RE.test(trimmed) || trimmed.length > 260 || historyLength > 8) {
    return 'reasoning';
  }
  return 'simple';
}

export interface GpuRoutePlan {
  primaryBackend: 'webgpu-mlc-worker' | 'wasm-onnx-worker';
  webGpuModelId: string;
  wasmFallbackModelId: string;
  cloudFailoverModelId: string;
  reason: string;
  complexity: PromptComplexity;
  resourceConfig: DynamicResourceConfig;
}

const WASM_LIGHT_ONNX_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';
const WASM_REASON_ONNX_ID = 'onnx-community/Qwen2.5-Coder-1.5B-Instruct-ONNX';

/**
 * Smart Model Router for GPUWEB AI:
 * Selects optimal model balancing speed, memory fit, warm session reuse,
 * already-cached weights, prompt complexity, and Performance Mode.
 */
export function selectOptimalGpuModel(params: {
  prompt: string;
  historyCount: number;
  requestedModelId?: string;
  mode: GpuPerformanceMode;
  hardware: BrowserHardwareReport;
  cachedModelIds: string[];
  activeWarmModelId?: string | null;
}): GpuRoutePlan {
  const complexity = classifyPromptComplexity(params.prompt, params.historyCount);
  const resourceConfig = computeDynamicResourceConfig(params.hardware, params.mode);
  const cachedSet = new Set(params.cachedModelIds);
  const maxMemMb = params.hardware.recommendedMaxModelMb || 1000;

  // Pick best WebLLM model if WebGPU is genuinely available
  const candidates = FREE_WEBGPU_CHAT_MODELS.filter((m) => {
    if (params.mode === 'fast') return m.downloadSizeMb <= Math.min(maxMemMb, 1050);
    return m.downloadSizeMb <= Math.max(maxMemMb, 450);
  });

  const pool = candidates.length > 0 ? candidates : [FREE_WEBGPU_CHAT_MODELS[0]];

  const scoreModel = (spec: (typeof FREE_WEBGPU_CHAT_MODELS)[number]): number => {
    let score = 0;

    // Strong locality & zero-TTFT-reload bonuses
    if (params.activeWarmModelId === spec.repoId) score += 140;
    if (cachedSet.has(spec.repoId)) score += 95;
    if (params.requestedModelId === spec.repoId && params.mode !== 'fast') score += 55;

    if (params.mode === 'fast') {
      // Prioritize lowest download & parameter footprint for fastest TTFT & tok/s
      score += Math.max(0, 100 - spec.downloadSizeMb / 10);
      if (complexity === 'coding' && spec.repoId.includes('Coder')) score += 20;
    } else if (params.mode === 'deep_thinking') {
      if (spec.thinking) score += 65;
      if (complexity === 'coding' && spec.repoId.includes('Coder')) score += 45;
      score += Math.min(60, spec.downloadSizeMb / 35);
    } else {
      // balanced
      if (complexity === 'simple') {
        score += spec.downloadSizeMb <= 800 ? 60 : 20;
      } else if (complexity === 'coding') {
        if (spec.repoId.includes('Coder')) score += 80;
        else if (spec.downloadSizeMb >= 700 && spec.downloadSizeMb <= 2000) score += 40;
      } else {
        if (spec.thinking) score += 55;
        if (spec.downloadSizeMb >= 400 && spec.downloadSizeMb <= 2500) score += 45;
      }
    }

    // Penalize FP16 models on hardware lacking shader-f16
    if (!params.hardware.shaderF16Supported && spec.repoId.includes('q4f16')) {
      score -= 35;
    }
    return score;
  };

  const sorted = [...pool].sort((a, b) => scoreModel(b) - scoreModel(a));
  const bestWebGpu = sorted[0];

  // Pick WASM/ONNX fallback model for non-WebGPU browsers
  let wasmFallbackModelId = WASM_LIGHT_ONNX_ID;
  if (params.requestedModelId) {
    const requestedOnnx = WEBGPU_MODEL_PRESETS.find(
      (p) =>
        p.repoId === params.requestedModelId &&
        p.runtime !== 'WebLLM' &&
        p.supportsCpuFallback &&
        p.downloadSizeMb <= 1400,
    );
    if (requestedOnnx) {
      wasmFallbackModelId = requestedOnnx.repoId;
    }
  }
  if (
    wasmFallbackModelId === WASM_LIGHT_ONNX_ID &&
    params.mode === 'deep_thinking' &&
    complexity === 'coding' &&
    !resourceConfig.lowMemoryDevice
  ) {
    wasmFallbackModelId = WASM_REASON_ONNX_ID;
  }

  const primaryBackend: GpuRoutePlan['primaryBackend'] = params.hardware.webGpuSupported
    ? 'webgpu-mlc-worker'
    : 'wasm-onnx-worker';

  const cloudFailoverModelId =
    params.mode === 'fast'
      ? 'gemini-3.1-flash-lite'
      : params.mode === 'deep_thinking'
      ? 'gemini-4-hydrogen'
      : 'gemini-4-hydrogen';

  const reason =
    primaryBackend === 'webgpu-mlc-worker'
      ? `Selected ${bestWebGpu.name} on WebGPU Worker (${params.mode}, complexity: ${complexity}${
          params.activeWarmModelId === bestWebGpu.repoId ? ', warm session reused' : ''
        }).`
      : `WebGPU unavailable; routed to ${wasmFallbackModelId} via WebAssembly Worker (${params.mode}, dtype: ${resourceConfig.preferredWasmDtype}).`;

  return {
    primaryBackend,
    webGpuModelId: bestWebGpu.repoId,
    wasmFallbackModelId,
    cloudFailoverModelId,
    reason,
    complexity,
    resourceConfig,
  };
}

/**
 * Keeps only the most recent conversational turns + character budget so local
 * WebGPU/WASM KV-cache prefill remains fast across long threads.
 */
export function trimConversationForInference(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  mode: GpuPerformanceMode,
  contextWindow: number,
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const profile = GPU_PERFORMANCE_PROFILES[mode];
  const systemMsgs = messages.filter((m) => m.role === 'system');
  const convoMsgs = messages.filter((m) => m.role !== 'system');
  const recent = convoMsgs.slice(-profile.maxHistoryTurns);

  // Approx 3.5 chars per token, reserve 35% of window for completion
  const maxPromptChars = Math.max(1200, Math.floor(contextWindow * 0.65 * 3.5));
  const kept: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  let charBudget = maxPromptChars - systemMsgs.reduce((s, m) => s + m.content.length, 0);

  for (let i = recent.length - 1; i >= 0; i--) {
    const m = recent[i];
    if (kept.length > 0 && charBudget - m.content.length < 0) {
      break;
    }
    const truncated =
      m.content.length > charBudget && kept.length === 0
        ? m.content.slice(-Math.max(400, charBudget))
        : m.content;
    kept.unshift({ role: m.role, content: truncated });
    charBudget -= truncated.length;
  }

  return [...systemMsgs, ...kept];
}

/**
 * Measures real TTFT (Time To First Token) and real Tokens-Per-Second based
 * exclusively on observed timestamps and emitted tokens. Never fabricates metrics.
 */
export function computeRealSpeedMetrics(input: {
  startedAtMs: number;
  firstTokenAtMs: number | null;
  nowMs: number;
  emittedTokens: number;
}): { ttftMs?: number; tokensPerSec?: number; elapsedMs: number } {
  const elapsedMs = Math.max(0, Math.round(input.nowMs - input.startedAtMs));
  if (input.firstTokenAtMs === null) {
    return { elapsedMs };
  }
  const ttftMs = Math.max(1, Math.round(input.firstTokenAtMs - input.startedAtMs));
  const decodeMs = Math.max(40, input.nowMs - input.firstTokenAtMs);
  const tokensPerSec =
    input.emittedTokens > 0
      ? Number(((input.emittedTokens / decodeMs) * 1000).toFixed(1))
      : undefined;

  return { ttftMs, tokensPerSec, elapsedMs };
}

export function estimateTokenIncrement(chunkText: string): number {
  const trimmed = chunkText.trim();
  if (!trimmed) return chunkText.length > 0 ? 1 : 0;
  return Math.max(1, Math.ceil(chunkText.length / 4));
}
