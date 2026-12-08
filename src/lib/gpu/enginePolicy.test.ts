import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPromptComplexity,
  computeDynamicResourceConfig,
  computeRealSpeedMetrics,
  GPU_PERFORMANCE_PROFILES,
  selectOptimalGpuModel,
  trimConversationForInference,
} from './enginePolicy';
import type { BrowserHardwareReport } from './presets';

const HIGH_END_GPU: BrowserHardwareReport = {
  webGpuSupported: true,
  adapterName: 'Apple M3 Max WebGPU',
  shaderF16Supported: true,
  estimatedVramMb: 12288,
  deviceMemoryGb: 16,
  wasmFallbackAvailable: true,
  recommendedMaxModelMb: 9216,
};

const NO_GPU_MOBILE: BrowserHardwareReport = {
  webGpuSupported: false,
  adapterName: 'No WebGPU Adapter (CPU/WASM Fallback Ready)',
  shaderF16Supported: false,
  estimatedVramMb: null,
  deviceMemoryGb: 4,
  wasmFallbackAvailable: true,
  recommendedMaxModelMb: 1000,
};

test('Dynamic resource config scales batch size and quantization honestly from hardware', () => {
  const gpuCfg = computeDynamicResourceConfig(HIGH_END_GPU, 'balanced');
  assert.equal(gpuCfg.lowMemoryDevice, false);
  assert.equal(gpuCfg.preferredWebGpuQuant, 'q4f16_1');
  assert.ok(gpuCfg.batchSize >= 4);

  const cpuCfg = computeDynamicResourceConfig(NO_GPU_MOBILE, 'fast');
  assert.equal(cpuCfg.lowMemoryDevice, true);
  assert.equal(cpuCfg.batchSize, 1);
  assert.equal(cpuCfg.maxConcurrentLoadedModels, 1);
  assert.equal(cpuCfg.preferredWasmDtype, 'q4');
  assert.ok(cpuCfg.recommendedContextWindow <= 2048);

  const cpu8GbCfg = computeDynamicResourceConfig({ ...NO_GPU_MOBILE, deviceMemoryGb: 8 }, 'balanced');
  assert.equal(cpu8GbCfg.lowMemoryDevice, true);
  assert.equal(cpu8GbCfg.maxConcurrentLoadedModels, 1);
});

test('Smart GPUWEB Model Router chooses lightweight models in Fast mode and thinking models in Deep Thinking', () => {
  const fastPlan = selectOptimalGpuModel({
    prompt: 'Apa ibu kota Indonesia?',
    historyCount: 0,
    mode: 'fast',
    hardware: HIGH_END_GPU,
    cachedModelIds: [],
  });
  assert.equal(fastPlan.primaryBackend, 'webgpu-mlc-worker');
  assert.equal(fastPlan.webGpuModelId, 'SmolLM2-135M-Instruct-q0f16-MLC');

  const deepPlan = selectOptimalGpuModel({
    prompt: 'Analyze distributed consensus safety and prove step by step why Raft avoids split brain.',
    historyCount: 2,
    mode: 'deep_thinking',
    hardware: HIGH_END_GPU,
    cachedModelIds: ['Qwen3-1.7B-q4f16_1-MLC'],
  });
  assert.equal(deepPlan.complexity, 'reasoning');
  assert.ok(
    deepPlan.webGpuModelId.includes('Qwen3') || deepPlan.webGpuModelId.includes('DeepSeek-R1'),
  );
});

test('Smart GPUWEB Model Router falls back to WASM Worker when WebGPU is unavailable', () => {
  const cpuPlan = selectOptimalGpuModel({
    prompt: 'Write a quick React TypeScript debounce hook',
    historyCount: 1,
    mode: 'balanced',
    hardware: NO_GPU_MOBILE,
    cachedModelIds: [],
  });
  assert.equal(cpuPlan.primaryBackend, 'wasm-onnx-worker');
  assert.equal(cpuPlan.complexity, 'coding');
  assert.equal(classifyPromptComplexity('Hello!', 0), 'simple');
});

test('Context trimmer preserves system prompt and bounds history for fast KV prefill', () => {
  const msgs = [
    { role: 'system' as const, content: 'You are ASTRA AI 6.' },
    ...Array.from({ length: 20 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Turn ${i}: ` + 'x'.repeat(250),
    })),
  ];

  const fastTrimmed = trimConversationForInference(
    msgs,
    'fast',
    GPU_PERFORMANCE_PROFILES.fast.contextWindowCap,
  );
  assert.equal(fastTrimmed[0].role, 'system');
  assert.ok(fastTrimmed.length <= GPU_PERFORMANCE_PROFILES.fast.maxHistoryTurns + 1);
});

test('Real speed metrics calculator computes exact TTFT and tok/s without fabrication', () => {
  const preToken = computeRealSpeedMetrics({
    startedAtMs: 1000,
    firstTokenAtMs: null,
    nowMs: 1250,
    emittedTokens: 0,
  });
  assert.equal(preToken.ttftMs, undefined);
  assert.equal(preToken.tokensPerSec, undefined);
  assert.equal(preToken.elapsedMs, 250);

  const streaming = computeRealSpeedMetrics({
    startedAtMs: 1000,
    firstTokenAtMs: 1200,
    nowMs: 2200,
    emittedTokens: 50,
  });
  assert.equal(streaming.ttftMs, 200);
  assert.equal(streaming.tokensPerSec, 50);
  assert.equal(streaming.elapsedMs, 1200);
});
