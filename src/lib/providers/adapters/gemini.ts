import { GoogleGenAI, ThinkingLevel, type Content, type Part } from '@google/genai';
import type {
  GroundingSource,
  ModelDefinition,
  StandardizedChatRequest,
  StandardizedStreamChunk,
} from '../../types';
import {
  BaseProviderAdapter,
  estimateCostUsd,
  ProviderAdapterError,
  sanitizeProviderError,
  type AdapterExecutionContext,
} from '../adapter';
import { findModelById, isModelCallable } from '../catalog';
import { buildLengthInstruction } from '../thinking';

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function toThinkingLevelEnum(value: unknown): ThinkingLevel | undefined {
  switch (value) {
    case 'MINIMAL':
      return ThinkingLevel.MINIMAL;
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'MEDIUM':
      return ThinkingLevel.MEDIUM;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    case 'XHIGH':
      return ThinkingLevel.XHIGH;
    default:
      return undefined;
  }
}

function buildGeminiParts(
  text: string,
  attachments?: StandardizedChatRequest['messages'][number]['attachments'],
): Part[] {
  const parts: Part[] = [];
  if (attachments) {
    for (const att of attachments) {
      if (att.textContent) {
        parts.push({
          text: `[Attached file: ${att.name} (${att.mimeType})]\n\`\`\`\n${att.textContent}\n\`\`\``,
        });
      } else if (att.dataUrl && att.dataUrl.includes(',')) {
        const base64 = att.dataUrl.split(',')[1];
        if (base64) {
          parts.push({
            inlineData: {
              mimeType: att.mimeType || 'application/octet-stream',
              data: base64,
            },
          });
        }
      }
    }
  }
  if (text.trim().length > 0 || parts.length === 0) {
    parts.push({ text });
  }
  return parts;
}

export class GeminiAdapter extends BaseProviderAdapter {
  readonly providerId = 'gemini' as const;
  readonly displayName = 'Google Gemini';

  async listModels(apiKey: string): Promise<string[]> {
    if (!apiKey) {
      throw new ProviderAdapterError('gemini', 'Missing GEMINI_API_KEY.', {
        status: 401,
        code: 'MISSING_API_KEY',
        retryable: false,
      });
    }
    try {
      const ai = createGeminiClient(apiKey);
      const pager = await ai.models.list();
      const ids: string[] = [];
      for await (const m of pager) {
        if (m.name) {
          ids.push(m.name.replace(/^models\//, ''));
        }
        if (ids.length >= 60) break;
      }
      return ids;
    } catch (err) {
      throw new ProviderAdapterError('gemini', sanitizeProviderError(err), {
        status: 502,
        code: 'DISCOVERY_FAILED',
      });
    }
  }

  async *stream(
    request: StandardizedChatRequest,
    context: AdapterExecutionContext,
  ): AsyncGenerator<StandardizedStreamChunk, void, unknown> {
    if (!context.apiKey) {
      yield {
        type: 'error',
        error: 'Gemini API key is not configured on the server.',
        code: 'MISSING_API_KEY',
        retryable: false,
      };
      return;
    }

    const modelDef: ModelDefinition | undefined = findModelById(
      context.catalog,
      request.modelId,
      'gemini',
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
      provider: 'gemini' as const,
      series: 'Gemini',
      status: 'active' as const,
      description: '',
      modalities: ['text' as const],
      capabilities: {
        streaming: true,
        thinking: request.modelId.includes('gemini-4') || request.modelId.includes('gemini-3'),
        vision: true,
        tools: true,
        supportsTemperature: !request.modelId.includes('gemini-4'),
        supportsMaxOutputTokens: !request.modelId.includes('gemini-4'),
        contextWindow: 1000000,
        maxOutputTokens: 65536,
      },
      pricing: { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6, freeTierAvailable: true },
    };

    const mapped = this.mapThinkingConfig(effectiveModel, request.thinkingConfig);
    const startedAt = Date.now();

    yield {
      type: 'status',
      message: `Connected to Google Gemini (${effectiveModel.apiModelId})`,
      provider: 'gemini',
      modelId: effectiveModel.apiModelId,
    };

    if (mapped.thinkingSupported) {
      yield {
        type: 'thinking_indicator',
        active: true,
      };
    }

    const ai = createGeminiClient(context.apiKey);

    const contents: Content[] = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: buildGeminiParts(m.content, m.attachments),
      }));

    const lengthNote = buildLengthInstruction(request.thinkingConfig.responseLength);
    const systemInstruction = [request.systemInstruction, lengthNote]
      .filter(Boolean)
      .join('\n\n');

    const config: Record<string, unknown> = {
      systemInstruction,
    };

    const thinkingEnum = toThinkingLevelEnum(mapped.appliedParams.thinkingLevel);
    if (thinkingEnum) {
      config.thinkingConfig = { thinkingLevel: thinkingEnum };
    }
    if (typeof mapped.appliedParams.temperature === 'number') {
      config.temperature = mapped.appliedParams.temperature;
    }
    if (typeof mapped.appliedParams.maxOutputTokens === 'number') {
      config.maxOutputTokens = mapped.appliedParams.maxOutputTokens;
    }

    // Grounding tools (Maps cannot be combined with googleSearch or urlContext)
    const tools: Array<Record<string, unknown>> = [];
    if (request.tools?.mapsSearch) {
      tools.push({ googleMaps: {} });
      if (request.tools.userLocation) {
        config.toolConfig = {
          retrievalConfig: {
            latLng: request.tools.userLocation,
          },
        };
      }
    } else {
      if (request.tools?.webSearch) {
        tools.push({ googleSearch: {} });
      }
      if (request.tools?.urlContext) {
        tools.push({ urlContext: {} });
      }
    }
    if (tools.length > 0) {
      config.tools = tools;
    }

    try {
      const stream = await ai.models.generateContentStream({
        model: effectiveModel.apiModelId,
        contents,
        config,
      });

      let promptTokens = 0;
      let completionTokens = 0;
      const collectedSources = new Map<string, GroundingSource>();

      for await (const chunk of stream) {
        if (context.signal?.aborted) break;

        if (chunk.text) {
          yield { type: 'delta', text: chunk.text };
        }

        const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(groundingChunks)) {
          for (const g of groundingChunks) {
            if (g.web?.uri) {
              collectedSources.set(g.web.uri, {
                title: g.web.title || g.web.uri,
                uri: g.web.uri,
                sourceType: 'web',
              });
            }
            if (g.maps?.uri) {
              collectedSources.set(g.maps.uri, {
                title: g.maps.title || 'Google Maps Location',
                uri: g.maps.uri,
                sourceType: 'maps',
              });
            }
          }
        }

        if (chunk.usageMetadata) {
          promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
          completionTokens = chunk.usageMetadata.candidatesTokenCount ?? completionTokens;
        }
      }

      if (collectedSources.size > 0) {
        yield {
          type: 'grounding',
          sources: Array.from(collectedSources.values()),
        };
      }

      yield {
        type: 'thinking_indicator',
        active: false,
      };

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
        code: 'GEMINI_EXECUTION_ERROR',
        retryable: true,
      };
    }
  }
}
