import type {
  CloudProviderId,
  MappedProviderParams,
  ModelDefinition,
  StandardizedChatRequest,
  StandardizedChatResponse,
  StandardizedStreamChunk,
  ThinkingConfig,
} from '../types';
import { mapThinkingToProviderParams } from './thinking';

export interface AdapterExecutionContext {
  apiKey: string;
  signal?: AbortSignal;
  catalog: ModelDefinition[];
}

export interface ProviderValidationResult {
  ok: boolean;
  provider: CloudProviderId;
  discoveredModels: string[];
  error?: string;
  latencyMs: number;
}

export class ProviderAdapterError extends Error {
  readonly provider: CloudProviderId;
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    provider: CloudProviderId,
    message: string,
    options?: { status?: number; code?: string; retryable?: boolean },
  ) {
    super(message);
    this.name = 'ProviderAdapterError';
    this.provider = provider;
    this.status = options?.status ?? 500;
    this.code = options?.code ?? 'PROVIDER_ERROR';
    this.retryable = options?.retryable ?? (this.status === 429 || this.status >= 500);
  }
}

/**
 * Standardized ProviderAdapter interface implemented by all cloud AI adapters.
 */
export interface ProviderAdapter {
  readonly providerId: CloudProviderId;
  readonly displayName: string;

  listModels(apiKey: string, signal?: AbortSignal): Promise<string[]>;

  validateCredentials(apiKey: string, signal?: AbortSignal): Promise<ProviderValidationResult>;

  mapThinkingConfig(model: ModelDefinition, thinking: ThinkingConfig): MappedProviderParams;

  generate(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
  ): Promise<StandardizedChatResponse>;

  stream(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
  ): AsyncGenerator<StandardizedStreamChunk, void, unknown>;
}

export abstract class BaseProviderAdapter implements ProviderAdapter {
  abstract readonly providerId: CloudProviderId;
  abstract readonly displayName: string;

  abstract listModels(apiKey: string, signal?: AbortSignal): Promise<string[]>;

  abstract stream(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
  ): AsyncGenerator<StandardizedStreamChunk, void, unknown>;

  mapThinkingConfig(model: ModelDefinition, thinking: ThinkingConfig): MappedProviderParams {
    return mapThinkingToProviderParams(model, thinking);
  }

  async validateCredentials(
    apiKey: string,
    signal?: AbortSignal,
  ): Promise<ProviderValidationResult> {
    const started = Date.now();
    try {
      const models = await this.listModels(apiKey, signal);
      return {
        ok: true,
        provider: this.providerId,
        discoveredModels: models,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      return {
        ok: false,
        provider: this.providerId,
        discoveredModels: [],
        error: sanitizeProviderError(err),
        latencyMs: Date.now() - started,
      };
    }
  }

  async generate(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
  ): Promise<StandardizedChatResponse> {
    const started = Date.now();
    let content = '';
    let thinkingSummary = '';
    let groundingSources: StandardizedChatResponse['groundingSources'];
    let usage = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    let appliedParams: MappedProviderParams | undefined;

    for await (const chunk of this.stream(request, context)) {
      if (chunk.type === 'delta') {
        content += chunk.text;
      } else if (chunk.type === 'thinking_indicator' && chunk.summary) {
        thinkingSummary += chunk.summary;
      } else if (chunk.type === 'grounding') {
        groundingSources = chunk.sources;
      } else if (chunk.type === 'usage') {
        usage = {
          promptTokens: chunk.promptTokens,
          completionTokens: chunk.completionTokens,
          totalTokens: chunk.totalTokens,
          estimatedCostUsd: chunk.estimatedCostUsd,
        };
      } else if (chunk.type === 'done') {
        appliedParams = chunk.appliedParams;
      } else if (chunk.type === 'error') {
        throw new ProviderAdapterError(this.providerId, chunk.error, {
          code: chunk.code,
          retryable: chunk.retryable,
        });
      }
    }

    const fallbackModel = context.catalog.find((m) => m.apiModelId === request.modelId);
    return {
      provider: this.providerId,
      modelId: request.modelId,
      content,
      thinkingSummary: thinkingSummary || undefined,
      groundingSources,
      usage,
      latencyMs: Date.now() - started,
      appliedParams:
        appliedParams ??
        this.mapThinkingConfig(
          fallbackModel ?? {
            id: request.modelId,
            apiModelId: request.modelId,
            name: request.modelId,
            provider: this.providerId,
            series: 'Runtime',
            status: 'active',
            description: '',
            modalities: ['text'],
            capabilities: {
              streaming: true,
              thinking: false,
              vision: false,
              tools: false,
              supportsTemperature: true,
              supportsMaxOutputTokens: true,
              contextWindow: 128000,
              maxOutputTokens: 8192,
            },
            pricing: { inputPerMillionUsd: 0, outputPerMillionUsd: 0, freeTierAvailable: false },
          },
          request.thinkingConfig,
        ),
    };
  }
}

export function sanitizeProviderError(err: unknown): string {
  let msg = err instanceof Error ? err.message : String(err);

  // Unwrap nested JSON error strings (e.g., GoogleGenAI / OpenAI JSON error blobs)
  for (let depth = 0; depth < 3; depth++) {
    const trimmed = msg.trim();
    if (!trimmed.startsWith('{')) break;
    try {
      const parsed = JSON.parse(trimmed) as {
        message?: string;
        error?: string | { message?: string; code?: number; status?: string };
      };
      if (typeof parsed.error === 'string') {
        msg = parsed.error;
      } else if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
        msg = parsed.error.message;
      } else if (typeof parsed.message === 'string') {
        msg = parsed.message;
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  // Redact any accidental bearer/key tokens
  return msg
    .replace(/(sk-[a-zA-Z0-9_-]{8,})/g, 'sk-***REDACTED***')
    .replace(/(AIza[a-zA-Z0-9_-]{8,})/g, 'AIza***REDACTED***')
    .replace(/(xai-[a-zA-Z0-9_-]{8,})/g, 'xai-***REDACTED***')
    .replace(/(Bearer\s+)[a-zA-Z0-9._-]+/gi, '$1***REDACTED***');
}

export function estimateCostUsd(
  model: ModelDefinition | undefined,
  promptTokens: number,
  completionTokens: number,
): number {
  if (!model) return 0;
  const inputCost = (promptTokens / 1_000_000) * model.pricing.inputPerMillionUsd;
  const outputCost = (completionTokens / 1_000_000) * model.pricing.outputPerMillionUsd;
  return Number((inputCost + outputCost).toFixed(6));
}

export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<{ event?: string; data: string }, void, unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      let currentEvent: string | undefined;
      for (const line of lines) {
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const data = line.slice(5).trim();
          if (data) {
            yield { event: currentEvent, data };
          }
          currentEvent = undefined;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
