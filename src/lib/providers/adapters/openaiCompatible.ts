import type {
  CloudProviderId,
  ModelDefinition,
  StandardizedChatRequest,
  StandardizedStreamChunk,
} from '../../types';
import {
  BaseProviderAdapter,
  estimateCostUsd,
  parseSseStream,
  ProviderAdapterError,
  sanitizeProviderError,
  type AdapterExecutionContext,
} from '../adapter';
import { findModelById, isModelCallable } from '../catalog';
import { buildLengthInstruction } from '../thinking';

export interface OpenAICompatibleConfig {
  providerId: CloudProviderId;
  displayName: string;
  baseUrl: string;
  modelsPath?: string;
  chatPath?: string;
  extraHeaders?: Record<string, string>;
}

export abstract class OpenAICompatibleAdapter extends BaseProviderAdapter {
  protected abstract readonly config: OpenAICompatibleConfig;

  async listModels(apiKey: string, signal?: AbortSignal): Promise<string[]> {
    if (!apiKey) {
      throw new ProviderAdapterError(this.providerId, `Missing ${this.displayName} API key.`, {
        status: 401,
        code: 'MISSING_API_KEY',
        retryable: false,
      });
    }

    const url = `${this.config.baseUrl}${this.config.modelsPath ?? '/models'}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(this.config.extraHeaders ?? {}),
      },
      signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new ProviderAdapterError(
        this.providerId,
        sanitizeProviderError(`${this.displayName} API (${res.status}): ${text}`),
        { status: res.status, code: 'AUTH_OR_DISCOVERY_ERROR', retryable: res.status >= 500 },
      );
    }

    const json = (await res.json()) as { data?: Array<{ id: string }> };
    return (json.data ?? []).map((item) => item.id).filter(Boolean);
  }

  async *stream(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
  ): AsyncGenerator<StandardizedStreamChunk, void, unknown> {
    if (!context.apiKey) {
      yield {
        type: 'error',
        error: `${this.displayName} API key is required. Add your key in Settings -> Providers.`,
        code: 'MISSING_API_KEY',
        retryable: false,
      };
      return;
    }

    const modelDef: ModelDefinition | undefined = findModelById(
      context.catalog,
      request.modelId,
      this.providerId,
    );

    if (modelDef && !isModelCallable(modelDef)) {
      yield {
        type: 'error',
        error: `Model ${modelDef.name} is ${modelDef.status} and cannot be invoked.`,
        code: 'MODEL_UNAVAILABLE',
        retryable: false,
      };
      return;
    }

    const effectiveModel = modelDef ?? {
      id: request.modelId,
      apiModelId: request.modelId,
      name: request.modelId,
      provider: this.providerId,
      series: 'Runtime',
      status: 'active' as const,
      description: '',
      modalities: ['text' as const],
      capabilities: {
        streaming: true,
        thinking: false,
        vision: false,
        tools: true,
        supportsTemperature: true,
        supportsMaxOutputTokens: true,
        contextWindow: 128000,
        maxOutputTokens: 16384,
      },
      pricing: { inputPerMillionUsd: 0, outputPerMillionUsd: 0, freeTierAvailable: false },
    };

    const mapped = this.mapThinkingConfig(effectiveModel, request.thinkingConfig);
    const startedAt = Date.now();

    yield {
      type: 'status',
      message: `Connected to ${this.displayName} (${effectiveModel.apiModelId})`,
      provider: this.providerId,
      modelId: effectiveModel.apiModelId,
    };

    if (mapped.thinkingSupported) {
      yield { type: 'thinking_indicator', active: true };
    }

    const systemContent = [
      request.systemInstruction,
      buildLengthInstruction(request.thinkingConfig.responseLength),
    ]
      .filter(Boolean)
      .join('\n\n');

    const messages = [
      ...(systemContent ? [{ role: 'system' as const, content: systemContent }] : []),
      ...request.messages.map((m) => {
        const attachmentTexts = (m.attachments ?? [])
          .filter((a) => a.textContent)
          .map((a) => `\n\n[Attached file: ${a.name}]\n\`\`\`\n${a.textContent}\n\`\`\``)
          .join('');

        const imageAtts = (m.attachments ?? []).filter(
          (a) => a.kind === 'image' && a.dataUrl && effectiveModel.capabilities.vision,
        );

        if (imageAtts.length > 0) {
          return {
            role: m.role,
            content: [
              { type: 'text', text: m.content + attachmentTexts },
              ...imageAtts.map((img) => ({
                type: 'image_url',
                image_url: { url: img.dataUrl! },
              })),
            ],
          };
        }

        return {
          role: m.role,
          content: m.content + attachmentTexts,
        };
      }),
    ];

    const payload: Record<string, unknown> = {
      model: effectiveModel.apiModelId,
      messages,
      stream: true,
      ...mapped.appliedParams,
    };

    if (this.providerId === 'openai') {
      payload.stream_options = { include_usage: true };
    }

    try {
      const res = await fetch(`${this.config.baseUrl}${this.config.chatPath ?? '/chat/completions'}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${context.apiKey}`,
          ...(this.config.extraHeaders ?? {}),
        },
        body: JSON.stringify(payload),
        signal: context.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => res.statusText);
        yield {
          type: 'error',
          error: sanitizeProviderError(`${this.displayName} (${res.status}): ${errText}`),
          code: `HTTP_${res.status}`,
          retryable: res.status === 429 || res.status >= 500,
        };
        return;
      }

      let promptTokens = 0;
      let completionTokens = 0;
      let stoppedThinking = false;

      for await (const { data } of parseSseStream(res.body, context.signal)) {
        if (data === '[DONE]') break;
        try {
          const parsed = JSON.parse(data) as {
            choices?: Array<{
              delta?: { content?: string; reasoning_content?: string };
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };

          const delta = parsed.choices?.[0]?.delta;
          if (delta?.content) {
            if (!stoppedThinking && mapped.thinkingSupported) {
              stoppedThinking = true;
              yield { type: 'thinking_indicator', active: false };
            }
            yield { type: 'delta', text: delta.content };
          }
          if (parsed.usage) {
            promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
            completionTokens = parsed.usage.completion_tokens ?? completionTokens;
          }
        } catch {
          // Ignore malformed keepalive chunk
        }
      }

      if (!stoppedThinking && mapped.thinkingSupported) {
        yield { type: 'thinking_indicator', active: false };
      }

      const latencyMs = Date.now() - startedAt;
      yield {
        type: 'usage',
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        estimatedCostUsd: estimateCostUsd(effectiveModel, promptTokens, completionTokens),
        latencyMs,
      };

      yield {
        type: 'done',
        appliedParams: mapped,
      };
    } catch (err) {
      yield {
        type: 'error',
        error: sanitizeProviderError(err),
        code: `${this.providerId.toUpperCase()}_STREAM_ERROR`,
        retryable: true,
      };
    }
  }
}
