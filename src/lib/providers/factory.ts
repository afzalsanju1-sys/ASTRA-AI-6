import type {
  CloudProviderId,
  StandardizedChatRequest,
  StandardizedChatResponse,
  StandardizedStreamChunk,
} from '../types';
import {
  ProviderAdapterError,
  sanitizeProviderError,
  type AdapterExecutionContext,
  type ProviderAdapter,
} from './adapter';
import { AnthropicAdapter } from './adapters/anthropic';
import { DeepSeekAdapter } from './adapters/deepseek';
import { GeminiAdapter } from './adapters/gemini';
import { OpenAIAdapter } from './adapters/openai';
import { XAIAdapter } from './adapters/xai';

export type AdapterCreator = () => ProviderAdapter;

/**
 * ProviderAdapterFactory implements the Factory Pattern for ASTRA AI 6.
 * Allows seamless runtime switching between OpenAI, Anthropic, Gemini, xAI, and DeepSeek
 * with standardized streaming/non-streaming outputs and retry-with-backoff support.
 */
export class ProviderAdapterFactory {
  private readonly registry = new Map<CloudProviderId, AdapterCreator>();
  private readonly instances = new Map<CloudProviderId, ProviderAdapter>();

  constructor(customRegistry?: Partial<Record<CloudProviderId, AdapterCreator>>) {
    this.register('gemini', () => new GeminiAdapter());
    this.register('openai', () => new OpenAIAdapter());
    this.register('anthropic', () => new AnthropicAdapter());
    this.register('xai', () => new XAIAdapter());
    this.register('deepseek', () => new DeepSeekAdapter());

    if (customRegistry) {
      for (const [key, creator] of Object.entries(customRegistry)) {
        if (creator) {
          this.register(key as CloudProviderId, creator);
        }
      }
    }
  }

  register(providerId: CloudProviderId, creator: AdapterCreator): void {
    this.registry.set(providerId, creator);
    this.instances.delete(providerId);
  }

  getAdapter(providerId: CloudProviderId): ProviderAdapter {
    const existing = this.instances.get(providerId);
    if (existing) return existing;

    const creator = this.registry.get(providerId);
    if (!creator) {
      throw new ProviderAdapterError(
        providerId,
        `No ProviderAdapter registered for "${providerId}".`,
        { status: 400, code: 'UNSUPPORTED_PROVIDER', retryable: false },
      );
    }

    const instance = creator();
    this.instances.set(providerId, instance);
    return instance;
  }

  listSupportedProviders(): CloudProviderId[] {
    return Array.from(this.registry.keys());
  }

  async *streamWithRetry(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
    maxRetries = 1,
  ): AsyncGenerator<StandardizedStreamChunk, void, unknown> {
    const adapter = this.getAdapter(request.provider);
    let attempt = 0;

    while (attempt <= maxRetries) {
      let emittedDelta = false;
      let retryRequested = false;

      for await (const chunk of adapter.stream(request, context)) {
        if (chunk.type === 'delta') {
          emittedDelta = true;
          yield chunk;
        } else if (chunk.type === 'error') {
          if (!emittedDelta && chunk.retryable && attempt < maxRetries && !context.signal?.aborted) {
            retryRequested = true;
            break;
          }
          yield chunk;
          return;
        } else {
          yield chunk;
        }
      }

      if (!retryRequested) return;
      attempt += 1;
      const delayMs = 350 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  async generate(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
  ): Promise<StandardizedChatResponse> {
    const adapter = this.getAdapter(request.provider);
    try {
      return await adapter.generate(request, context);
    } catch (err) {
      if (err instanceof ProviderAdapterError) throw err;
      throw new ProviderAdapterError(request.provider, sanitizeProviderError(err));
    }
  }
}

export const defaultProviderFactory = new ProviderAdapterFactory();
