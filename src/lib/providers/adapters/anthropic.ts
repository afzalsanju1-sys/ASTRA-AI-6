import type {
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

export class AnthropicAdapter extends BaseProviderAdapter {
  readonly providerId = 'anthropic' as const;
  readonly displayName = 'Anthropic (Claude)';

  async listModels(apiKey: string, signal?: AbortSignal): Promise<string[]> {
    if (!apiKey) {
      throw new ProviderAdapterError('anthropic', 'Missing Anthropic API key.', {
        status: 401,
        code: 'MISSING_API_KEY',
        retryable: false,
      });
    }

    const res = await fetch('https://api.anthropic.com/v1/models', {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new ProviderAdapterError(
        'anthropic',
        sanitizeProviderError(`Anthropic API (${res.status}): ${text}`),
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
        error: 'Anthropic API key is required. Add your key in Settings -> Providers.',
        code: 'MISSING_API_KEY',
        retryable: false,
      };
      return;
    }

    const modelDef: ModelDefinition | undefined = findModelById(
      context.catalog,
      request.modelId,
      'anthropic',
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
      provider: 'anthropic' as const,
      series: 'Claude',
      status: 'active' as const,
      description: '',
      modalities: ['text' as const],
      capabilities: {
        streaming: true,
        thinking: request.modelId.includes('opus-4') || request.modelId.includes('sonnet-4') || request.modelId.includes('3-7'),
        vision: true,
        tools: true,
        supportsTemperature: true,
        supportsMaxOutputTokens: true,
        contextWindow: 200000,
        maxOutputTokens: 32000,
      },
      pricing: { inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0, freeTierAvailable: false },
    };

    const mapped = this.mapThinkingConfig(effectiveModel, request.thinkingConfig);
    const startedAt = Date.now();

    yield {
      type: 'status',
      message: `Connected to Anthropic (${effectiveModel.apiModelId})`,
      provider: 'anthropic',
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

    const messages = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        const blocks: Array<Record<string, unknown>> = [];
        for (const att of m.attachments ?? []) {
          if (att.textContent) {
            blocks.push({
              type: 'text',
              text: `[Attached file: ${att.name}]\n\`\`\`\n${att.textContent}\n\`\`\``,
            });
          } else if (att.kind === 'image' && att.dataUrl && att.dataUrl.includes(',')) {
            blocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: att.mimeType || 'image/png',
                data: att.dataUrl.split(',')[1],
              },
            });
          }
        }
        blocks.push({ type: 'text', text: m.content });
        return {
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: blocks,
        };
      });

    const payload: Record<string, unknown> = {
      model: effectiveModel.apiModelId,
      messages,
      stream: true,
      ...mapped.appliedParams,
    };
    if (systemContent) {
      payload.system = systemContent;
    }

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': context.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(payload),
        signal: context.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => res.statusText);
        yield {
          type: 'error',
          error: sanitizeProviderError(`Anthropic (${res.status}): ${errText}`),
          code: `HTTP_${res.status}`,
          retryable: res.status === 429 || res.status >= 500,
        };
        return;
      }

      let promptTokens = 0;
      let completionTokens = 0;
      let stoppedThinking = false;

      for await (const { event, data } of parseSseStream(res.body, context.signal)) {
        try {
          const parsed = JSON.parse(data) as {
            type?: string;
            message?: { usage?: { input_tokens?: number } };
            delta?: { type?: string; text?: string };
            usage?: { output_tokens?: number };
          };

          if (parsed.type === 'message_start' && parsed.message?.usage?.input_tokens) {
            promptTokens = parsed.message.usage.input_tokens;
          } else if (
            (event === 'content_block_delta' || parsed.type === 'content_block_delta') &&
            parsed.delta?.type === 'text_delta' &&
            parsed.delta.text
          ) {
            if (!stoppedThinking && mapped.thinkingSupported) {
              stoppedThinking = true;
              yield { type: 'thinking_indicator', active: false };
            }
            yield { type: 'delta', text: parsed.delta.text };
          } else if (parsed.type === 'message_delta' && parsed.usage?.output_tokens) {
            completionTokens = parsed.usage.output_tokens;
          }
        } catch {
          // Ignore unparsable SSE ping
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
        code: 'ANTHROPIC_STREAM_ERROR',
        retryable: true,
      };
    }
  }
}
