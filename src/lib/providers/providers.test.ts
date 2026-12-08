import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BaseProviderAdapter,
  sanitizeProviderError,
  type AdapterExecutionContext,
} from './adapter';
import { INITIAL_MODEL_CATALOG, isModelCallable, mergeDiscoveredModels } from './catalog';
import { ProviderAdapterFactory } from './factory';
import { routeModel } from './router';
import { mapThinkingToProviderParams } from './thinking';
import type { StandardizedChatRequest, StandardizedStreamChunk } from '../types';

class MockOpenAIAdapter extends BaseProviderAdapter {
  readonly providerId = 'openai' as const;
  readonly displayName = 'Mock OpenAI';

  async listModels(): Promise<string[]> {
    return ['gpt-4.1', 'gpt-4.1-mini'];
  }

  async *stream(
    request: StandardizedChatRequest,
  ): AsyncGenerator<StandardizedStreamChunk, void, unknown> {
    yield { type: 'status', message: 'Connected', provider: 'openai', modelId: request.modelId };
    yield { type: 'delta', text: 'Hello ' };
    yield { type: 'delta', text: 'from Astra' };
    yield {
      type: 'usage',
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      estimatedCostUsd: 0.0001,
      latencyMs: 42,
    };
    const model = INITIAL_MODEL_CATALOG.find((m) => m.apiModelId === 'gpt-4.1')!;
    yield { type: 'done', appliedParams: this.mapThinkingConfig(model, request.thinkingConfig) };
  }
}

test('ProviderAdapterFactory switches between all 5 cloud adapters and supports custom registration', async () => {
  const factory = new ProviderAdapterFactory();
  const providers = factory.listSupportedProviders();

  assert.deepEqual(providers.sort(), ['anthropic', 'deepseek', 'gemini', 'openai', 'xai']);

  for (const p of providers) {
    const adapter = factory.getAdapter(p);
    assert.equal(adapter.providerId, p);
  }

  factory.register('openai', () => new MockOpenAIAdapter());
  const response = await factory.generate(
    {
      provider: 'openai',
      modelId: 'gpt-4.1',
      messages: [{ role: 'user', content: 'Hi' }],
      thinkingConfig: { level: 'standard', responseLength: 'balanced', streaming: true },
    },
    { apiKey: 'test-key', catalog: INITIAL_MODEL_CATALOG } as AdapterExecutionContext,
  );

  assert.equal(response.content, 'Hello from Astra');
  assert.equal(response.usage.totalTokens, 15);
  assert.equal(response.provider, 'openai');
});

test('Model catalog strictly blocks coming_soon reserved models and merges live discoveries', () => {
  const reserved = INITIAL_MODEL_CATALOG.find((m) => m.id === 'claude-opus-6');
  assert.ok(reserved);
  assert.equal(reserved.status, 'coming_soon');
  assert.equal(isModelCallable(reserved), false);

  const hydrogen = INITIAL_MODEL_CATALOG.find((m) => m.id === 'gemini-4-hydrogen');
  assert.ok(hydrogen);
  assert.equal(isModelCallable(hydrogen), true);

  const merged = mergeDiscoveredModels(INITIAL_MODEL_CATALOG, 'openai', ['gpt-6.2-astra', 'gpt-4.5-preview']);
  const activated = merged.find((m) => m.apiModelId === 'gpt-6.2-astra');
  assert.equal(activated?.status, 'active');
  assert.equal(activated?.discoveredFromApi, true);
  assert.ok(merged.some((m) => m.apiModelId === 'gpt-4.5-preview' && m.provider === 'openai'));
});

test('Thinking Engine maps official parameters without sending unsupported parameters', () => {
  const hydrogen = INITIAL_MODEL_CATALOG.find((m) => m.apiModelId === 'gemini-4-hydrogen')!;
  const mappedGemini = mapThinkingToProviderParams(hydrogen, {
    level: 'maximum',
    responseLength: 'concise',
    temperature: 0.7,
    maxOutputTokens: 2048,
    streaming: true,
  });

  assert.equal(mappedGemini.appliedParams.thinkingLevel, 'XHIGH');
  assert.equal(mappedGemini.appliedParams.temperature, undefined);
  assert.equal(mappedGemini.appliedParams.maxOutputTokens, undefined);
  assert.ok(mappedGemini.omittedParams.includes('temperature'));
  assert.ok(mappedGemini.omittedParams.includes('maxOutputTokens'));

  const carbon = INITIAL_MODEL_CATALOG.find((m) => m.apiModelId === 'gemini-4-carbon')!;
  const mappedCarbon = mapThinkingToProviderParams(carbon, {
    level: 'maximum',
    responseLength: 'detailed',
    streaming: true,
  });
  assert.equal(mappedCarbon.appliedParams.thinkingLevel, 'HIGH');

  const claudeOpus = INITIAL_MODEL_CATALOG.find((m) => m.id === 'claude-opus-4-20250514')!;
  const mappedClaude = mapThinkingToProviderParams(claudeOpus, {
    level: 'deep',
    responseLength: 'balanced',
    temperature: 0.5,
    streaming: true,
  });
  assert.deepEqual(mappedClaude.appliedParams.thinking, { type: 'enabled', budget_tokens: 4096 });
  assert.ok(mappedClaude.omittedParams.includes('temperature'));
});

test('AstraSmartRouter respects free_cloud boundaries and paid fallback consent', () => {
  const freeDecision = routeModel({
    prompt: 'Analyze complex distributed systems architecture and prove consensus safety.',
    hasImages: false,
    goal: 'reasoning',
    accessMode: 'free_cloud',
    allowPaidFallback: false,
    configuredCloudProviders: ['gemini', 'openai', 'anthropic'],
    ollamaConnected: false,
    ollamaModels: [],
    catalog: INITIAL_MODEL_CATALOG,
  });

  assert.equal(freeDecision.provider, 'gemini');
  assert.equal(freeDecision.isPaid, false);
  assert.ok(freeDecision.fallbackChain.every((item) => !item.isPaid));

  const paidDecision = routeModel({
    prompt: 'Refactor this TypeScript generic repository pattern',
    hasImages: false,
    goal: 'coding',
    accessMode: 'personal_key',
    allowPaidFallback: true,
    configuredCloudProviders: ['gemini', 'anthropic', 'openai'],
    ollamaConnected: false,
    ollamaModels: [],
    catalog: INITIAL_MODEL_CATALOG,
  });

  assert.ok(['anthropic', 'openai', 'gemini'].includes(paidDecision.provider));
});

test('Error sanitizer redacts API keys before returning or logging', () => {
  const msg = sanitizeProviderError(
    new Error('Auth failed with key sk-proj-abc1234567890xyz and AIzaSyD1234567890'),
  );
  assert.equal(msg.includes('abc1234567890xyz'), false);
  assert.equal(msg.includes('AIzaSyD1234567890'), false);
  assert.ok(msg.includes('REDACTED'));
});
