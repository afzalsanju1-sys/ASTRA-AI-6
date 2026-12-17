import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { WebSocketServer } from 'ws';
import { GoogleGenAI, Modality, Type, type LiveServerMessage } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  aggregateInteractionOutput,
  detectDocumentMimeType,
  rankSemanticMatches,
} from './src/lib/ai/multimodalUtils';
import {
  getProviderCredentialStatus,
  removeProviderKey,
  resolveServerApiKey,
  setEncryptedProviderKey,
  updateProviderTestResult,
} from './src/lib/crypto/vault';
import {
  INITIAL_MODEL_CATALOG,
  findModelById,
  isModelCallable,
  mergeDiscoveredModels,
} from './src/lib/providers/catalog';
import { defaultProviderFactory } from './src/lib/providers/factory';
import { routeModel } from './src/lib/providers/router';
import { sanitizeProviderError } from './src/lib/providers/adapter';
import { runSandboxedJavaScript } from './src/lib/sandbox/interpreter';
import type {
  AccessMode,
  CloudProviderId,
  ModelDefinition,
  SmartRouterGoal,
  StandardizedChatRequest,
  ThinkingConfig,
} from './src/lib/types';

export const app = express();

const PORT = Number(process.env.PORT || 3000);
const CLOUD_PROVIDERS: CloudProviderId[] = ['gemini', 'openai', 'anthropic', 'xai', 'deepseek'];

let runtimeCatalog: ModelDefinition[] = [...INITIAL_MODEL_CATALOG];

// Simple in-memory sliding-window rate limiter per session
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests = 40, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = (req.headers['x-astra-session'] as string) || req.ip || 'anon';
    const now = Date.now();
    const history = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment and try again.' });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}

function getSessionId(req: Request): string {
  const raw = req.headers['x-astra-session'];
  if (typeof raw === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(raw)) {
    return raw;
  }
  return 'guest-session';
}

function createServerGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

async function startServer() {
  app.use(express.json({ limit: '45mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'astra-ai-cloud', timestamp: Date.now() });
  });

  app.get('/api/models', (_req, res) => {
    res.json({ models: runtimeCatalog });
  });

  app.get('/api/providers/status', (req, res) => {
    const sessionId = getSessionId(req);
    const statuses = CLOUD_PROVIDERS.map((p) => getProviderCredentialStatus(sessionId, p));
    res.json({ providers: statuses });
  });

  app.post('/api/providers/key', (req, res) => {
    const sessionId = getSessionId(req);
    const { provider, apiKey, sessionOnly } = req.body as {
      provider?: CloudProviderId;
      apiKey?: string;
      sessionOnly?: boolean;
    };

    if (!provider || !CLOUD_PROVIDERS.includes(provider)) {
      res.status(400).json({ error: 'Invalid provider ID.' });
      return;
    }
    if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 8) {
      res.status(400).json({ error: 'A valid API key is required.' });
      return;
    }

    const status = setEncryptedProviderKey(sessionId, provider, apiKey, Boolean(sessionOnly));
    res.json({ status });
  });

  app.delete('/api/providers/key/:provider', (req, res) => {
    const sessionId = getSessionId(req);
    const provider = req.params.provider as CloudProviderId;
    if (!CLOUD_PROVIDERS.includes(provider)) {
      res.status(400).json({ error: 'Invalid provider ID.' });
      return;
    }
    removeProviderKey(sessionId, provider);
    res.json({ status: getProviderCredentialStatus(sessionId, provider) });
  });

  app.post('/api/providers/test', async (req, res) => {
    const sessionId = getSessionId(req);
    const { provider, apiKey } = req.body as { provider?: CloudProviderId; apiKey?: string };

    if (!provider || !CLOUD_PROVIDERS.includes(provider)) {
      res.status(400).json({ error: 'Invalid provider ID.' });
      return;
    }

    const effectiveKey = apiKey?.trim() || resolveServerApiKey(sessionId, provider);
    if (!effectiveKey) {
      res.status(400).json({
        ok: false,
        provider,
        discoveredModels: [],
        error: `No API key configured for ${provider}.`,
      });
      return;
    }

    const adapter = defaultProviderFactory.getAdapter(provider);
    const result = await adapter.validateCredentials(effectiveKey);
    updateProviderTestResult(sessionId, provider, {
      ok: result.ok,
      error: result.error,
      discoveredCount: result.discoveredModels.length,
    });

    if (result.ok && result.discoveredModels.length > 0) {
      runtimeCatalog = mergeDiscoveredModels(runtimeCatalog, provider, result.discoveredModels);
    }

    res.json({
      ...result,
      catalog: runtimeCatalog,
    });
  });

  app.post('/api/chat/stream', rateLimit(45, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const body = req.body as {
      provider?: CloudProviderId | 'smart_router';
      modelId?: string;
      messages?: StandardizedChatRequest['messages'];
      systemInstruction?: string;
      thinkingConfig?: ThinkingConfig;
      tools?: StandardizedChatRequest['tools'];
      smartRouter?: {
        enabled?: boolean;
        goal?: SmartRouterGoal;
        accessMode?: AccessMode;
        allowPaidFallback?: boolean;
      };
    };

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'messages array is required.' });
      return;
    }

    const thinkingConfig: ThinkingConfig = body.thinkingConfig ?? {
      level: 'auto',
      responseLength: 'balanced',
      streaming: true,
    };

    let targetProvider: CloudProviderId;
    let targetModelId: string;
    let fallbackCandidates: Array<{ provider: CloudProviderId; modelId: string }> = [];

    const configuredCloudProviders = CLOUD_PROVIDERS.filter((p) =>
      Boolean(resolveServerApiKey(sessionId, p)),
    );

    if (body.provider === 'smart_router' || body.smartRouter?.enabled) {
      const lastUserMsg = [...body.messages].reverse().find((m) => m.role === 'user');
      const hasImages = Boolean(lastUserMsg?.attachments?.some((a) => a.kind === 'image'));
      const decision = routeModel({
        prompt: lastUserMsg?.content ?? '',
        hasImages,
        goal: body.smartRouter?.goal ?? 'auto',
        accessMode: body.smartRouter?.accessMode ?? 'free_cloud',
        allowPaidFallback: Boolean(body.smartRouter?.allowPaidFallback),
        configuredCloudProviders,
        ollamaConnected: false,
        ollamaModels: [],
        catalog: runtimeCatalog,
      });

      if (decision.provider === 'ollama' || decision.provider === 'webgpu') {
        targetProvider = 'gemini';
        targetModelId = 'gemini-4-hydrogen';
      } else {
        targetProvider = decision.provider;
        targetModelId = decision.modelId;
        fallbackCandidates = decision.fallbackChain
          .filter((f): f is { provider: CloudProviderId; modelId: string; isPaid: boolean } =>
            f.provider !== 'ollama' && f.provider !== 'webgpu',
          )
          .map((f) => ({ provider: f.provider, modelId: f.modelId }));
      }
    } else {
      if (!body.provider || !CLOUD_PROVIDERS.includes(body.provider)) {
        res.status(400).json({ error: 'Unsupported provider.' });
        return;
      }
      if (!body.modelId) {
        res.status(400).json({ error: 'modelId is required.' });
        return;
      }
      targetProvider = body.provider;
      targetModelId = body.modelId;
    }

    const chosenModel = findModelById(runtimeCatalog, targetModelId, targetProvider);
    if (chosenModel && !isModelCallable(chosenModel)) {
      res.status(400).json({
        error: `Model "${chosenModel.name}" has status "${chosenModel.status}" and is disabled.`,
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const writeEvent = (payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const candidates = [
      { provider: targetProvider, modelId: targetModelId },
      ...(body.smartRouter?.allowPaidFallback ? fallbackCandidates : []),
    ];

    let completed = false;
    for (let idx = 0; idx < candidates.length; idx++) {
      const candidate = candidates[idx];
      const apiKey = resolveServerApiKey(sessionId, candidate.provider) ?? '';
      let emittedText = false;
      let failed = false;

      const request: StandardizedChatRequest = {
        provider: candidate.provider,
        modelId: candidate.modelId,
        messages: body.messages,
        systemInstruction: body.systemInstruction,
        thinkingConfig,
        tools: body.tools,
      };

      for await (const chunk of defaultProviderFactory.streamWithRetry(
        request,
        { apiKey, signal: abortController.signal, catalog: runtimeCatalog },
        1,
      )) {
        if (abortController.signal.aborted) break;

        if (chunk.type === 'delta') {
          emittedText = true;
          writeEvent(chunk);
        } else if (chunk.type === 'error') {
          const hasNextFallback = !emittedText && idx < candidates.length - 1;
          if (hasNextFallback) {
            failed = true;
            writeEvent({
              type: 'status',
              provider: candidate.provider,
              modelId: candidate.modelId,
              message: `Switching fallback after error: ${chunk.error}`,
            });
            break;
          }
          writeEvent(chunk);
          failed = true;
          break;
        } else {
          writeEvent(chunk);
          if (chunk.type === 'done') {
            completed = true;
          }
        }
      }

      if (completed || abortController.signal.aborted || (!failed && emittedText)) {
        break;
      }
    }

    if (!res.writableEnded) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  });

  app.post('/api/chat/compare', rateLimit(20, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const { prompt, targets, thinkingConfig } = req.body as {
      prompt?: string;
      targets?: Array<{ provider: CloudProviderId; modelId: string }>;
      thinkingConfig?: ThinkingConfig;
    };

    if (!prompt?.trim() || !Array.isArray(targets) || targets.length < 2 || targets.length > 4) {
      res.status(400).json({ error: 'Provide a prompt and 2 to 4 target models.' });
      return;
    }

    const effectiveThinking: ThinkingConfig = thinkingConfig ?? {
      level: 'standard',
      responseLength: 'balanced',
      streaming: true,
    };

    const results = await Promise.all(
      targets.map(async (target) => {
        const modelDef = findModelById(runtimeCatalog, target.modelId, target.provider);
        if (modelDef && !isModelCallable(modelDef)) {
          return {
            provider: target.provider,
            modelId: target.modelId,
            modelName: modelDef.name,
            error: `Model is ${modelDef.status}.`,
            latencyMs: 0,
            estimatedCostUsd: 0,
            tokenCount: 0,
            content: '',
          };
        }

        const apiKey = resolveServerApiKey(sessionId, target.provider) ?? '';
        try {
          const response = await defaultProviderFactory.generate(
            {
              provider: target.provider,
              modelId: target.modelId,
              messages: [{ role: 'user', content: prompt }],
              thinkingConfig: effectiveThinking,
            },
            { apiKey, catalog: runtimeCatalog },
          );
          return {
            provider: target.provider,
            modelId: target.modelId,
            modelName: modelDef?.name ?? target.modelId,
            content: response.content,
            latencyMs: response.latencyMs,
            estimatedCostUsd: response.usage.estimatedCostUsd,
            tokenCount: response.usage.totalTokens,
          };
        } catch (err) {
          return {
            provider: target.provider,
            modelId: target.modelId,
            modelName: modelDef?.name ?? target.modelId,
            content: '',
            error: sanitizeProviderError(err),
            latencyMs: 0,
            estimatedCostUsd: 0,
            tokenCount: 0,
          };
        }
      }),
    );

    res.json({ results });
  });

  // Image Generation & Editing (Gemini Nano Banana 2.1 / Flash Lite Image / Pro Image)
  app.post('/api/media/image', rateLimit(15, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const { prompt, model, aspectRatio, imageSize, sourceImageBase64, sourceMimeType } = req.body as {
      prompt?: string;
      model?: string;
      aspectRatio?: string;
      imageSize?: string;
      sourceImageBase64?: string;
      sourceMimeType?: string;
    };

    if (!prompt?.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const allowedModels = [
      'gemini-3.1-flash-lite-image',
      'gemini-nano-banana-2.1',
      'gemini-3-pro-image',
      'gemini-3-pro-image-preview',
    ];
    const targetModel = allowedModels.includes(model || '')
      ? (model as string)
      : 'gemini-nano-banana-2.1';

    try {
      const ai = createServerGeminiClient(apiKey);
      const parts: Array<Record<string, unknown>> = [];
      if (sourceImageBase64) {
        parts.push({
          inlineData: {
            data: sourceImageBase64,
            mimeType: sourceMimeType || 'image/png',
          },
        });
      }
      parts.push({ text: prompt });

      const imageConfig: Record<string, string> = {
        aspectRatio: aspectRatio || '1:1',
      };
      if (
        (targetModel === 'gemini-nano-banana-2.1' || targetModel.includes('pro-image')) &&
        imageSize
      ) {
        imageConfig.imageSize = imageSize;
      }

      const response = await ai.models.generateContent({
        model: targetModel,
        contents: { parts },
        config: { imageConfig },
      });

      let imageUrl: string | undefined;
      let textOutput = '';

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          textOutput += part.text;
        }
      }

      if (!imageUrl) {
        res.status(502).json({ error: textOutput || 'No image was returned by the model.' });
        return;
      }

      res.json({ imageUrl, text: textOutput, model: targetModel });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  // Text-to-Speech (gemini-3.8-flash-lite-tts / gemini-3.8-flash-tts)
  app.post('/api/media/tts', rateLimit(20, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const { text, voiceName, model } = req.body as {
      text?: string;
      voiceName?: string;
      model?: string;
    };

    if (!text?.trim()) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const ttsModel = model === 'gemini-3.8-flash-tts' ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';

    try {
      const ai = createServerGeminiClient(apiKey);
      const response = await ai.models.generateContent({
        model: ttsModel,
        contents: [
          {
            role: 'user',
            parts: [{ text: text.slice(0, 4000) }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voiceName || 'Kore',
              },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'TTS model returned no audio payload.' });
        return;
      }

      res.json({
        audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
        model: ttsModel,
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  // Audio Transcription (gemini-3.5-transcribe)
  app.post('/api/media/transcribe', rateLimit(20, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const { audioBase64, mimeType } = req.body as {
      audioBase64?: string;
      mimeType?: string;
    };

    if (!audioBase64) {
      res.status(400).json({ error: 'audioBase64 is required.' });
      return;
    }

    try {
      const ai = createServerGeminiClient(apiKey);
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'audio/webm',
                data: audioBase64,
              },
            },
            { text: 'Transcribe this audio accurately.' },
          ],
        },
      });

      res.json({ transcript: response.text ?? '', model: 'gemini-3.5-transcribe' });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  // Music Generation (Lyria 3 Clip / Pro Preview)
  app.post('/api/media/music', rateLimit(10, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const { prompt, model } = req.body as { prompt?: string; model?: string };
    if (!prompt?.trim()) {
      res.status(400).json({ error: 'Music prompt is required.' });
      return;
    }

    const lyriaModel = model === 'lyria-3-pro-preview' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';

    try {
      const ai = createServerGeminiClient(apiKey);
      const stream = await ai.models.generateContentStream({
        model: lyriaModel,
        contents: prompt,
      });

      const chunks: Buffer[] = [];
      let lyrics = '';
      let mimeType = 'audio/mpeg';

      for await (const chunk of stream) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            if (chunks.length === 0 && part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            chunks.push(Buffer.from(part.inlineData.data, 'base64'));
          }
          if (part.text) {
            lyrics += part.text;
          }
        }
      }

      if (chunks.length === 0) {
        res.status(502).json({ error: 'Lyria returned no audio stream.' });
        return;
      }

      const audioBase64 = Buffer.concat(chunks).toString('base64');
      res.json({
        audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
        lyrics,
        model: lyriaModel,
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  // Video Generation / Image-to-Video (gemini-omni-1.2-flash via Interactions API)
  app.post('/api/media/video', rateLimit(6, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const { prompt, aspectRatio, sourceImageBase64, sourceMimeType } = req.body as {
      prompt?: string;
      aspectRatio?: '16:9' | '9:16';
      sourceImageBase64?: string;
      sourceMimeType?: string;
    };

    if (!prompt?.trim()) {
      res.status(400).json({ error: 'Video prompt is required.' });
      return;
    }

    try {
      const ai = createServerGeminiClient(apiKey);
      const input = sourceImageBase64
        ? [
            {
              type: 'image' as const,
              mime_type: sourceMimeType || 'image/png',
              data: sourceImageBase64,
            },
            {
              type: 'text' as const,
              text: prompt,
            },
          ]
        : prompt;

      const interaction = await ai.interactions.create(
        {
          model: 'gemini-omni-1.2-flash',
          input,
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: aspectRatio === '9:16' ? '9:16' : '16:9',
            duration: '5s',
            resolution: '720p',
          },
        },
        { timeout: 300000 },
      );

      const videoPart = interaction.output_video;
      if (!videoPart?.data) {
        res.status(502).json({ error: 'No video output returned by Gemini Omni Flash.' });
        return;
      }

      const mime = videoPart.mime_type || 'video/mp4';
      res.json({
        videoDataUrl: `data:${mime};base64,${videoPart.data}`,
        model: 'gemini-omni-1.2-flash',
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  // Safe Code Interpreter Sandbox Plugin
  app.post('/api/plugins/code-interpreter', rateLimit(30, 60_000), (req, res) => {
    const { code } = req.body as { code?: string };
    if (!code || typeof code !== 'string') {
      res.status(400).json({ error: 'code string is required.' });
      return;
    }
    const result = runSandboxedJavaScript(code);
    res.json(result);
  });

  // Document & File Analysis (gemini-4-hydrogen supporting .pdf, .docx, .xlsx, .pptx)
  app.post('/api/docs/analyze', rateLimit(20, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const {
      fileName,
      mimeType,
      fileBase64,
      textContent,
      mode,
      question,
      extractFocus,
    } = req.body as {
      fileName?: string;
      mimeType?: string;
      fileBase64?: string;
      textContent?: string;
      mode?: 'summary' | 'extract' | 'qa';
      question?: string;
      extractFocus?: string;
    };

    if (!fileName || (!fileBase64 && !textContent)) {
      res.status(400).json({ error: 'A document file (.pdf, .docx, .xlsx, .pptx) is required.' });
      return;
    }
    if (mode === 'qa' && !question?.trim()) {
      res.status(400).json({ error: 'Please enter a question to ask about the document.' });
      return;
    }

    const effectiveMime = detectDocumentMimeType(fileName, mimeType);
    const analysisMode = mode ?? 'summary';

    try {
      const ai = createServerGeminiClient(apiKey);
      const parts: Array<Record<string, unknown>> = [];

      if (textContent && !fileBase64) {
        parts.push({
          text: `[Document: ${fileName} (${effectiveMime})]\n\n${textContent.slice(0, 120000)}`,
        });
      } else if (fileBase64) {
        const buf = Buffer.from(fileBase64, 'base64');
        if (buf.byteLength > 15 * 1024 * 1024) {
          const uploaded = await ai.files.upload({
            file: new Blob([buf], { type: effectiveMime }),
            config: { mimeType: effectiveMime, displayName: fileName },
          });
          parts.push({
            fileData: {
              fileUri: uploaded.uri,
              mimeType: effectiveMime,
            },
          });
        } else {
          parts.push({
            inlineData: {
              data: fileBase64,
              mimeType: effectiveMime,
            },
          });
        }
      }

      if (analysisMode === 'extract') {
        parts.push({
          text: `Analyze "${fileName}" thoroughly and extract structured JSON insights, key metrics, and tabular rows.${
            extractFocus?.trim() ? ` Focus especially on: ${extractFocus.trim()}` : ''
          }`,
        });

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                documentTitle: { type: Type.STRING },
                documentType: { type: Type.STRING },
                executiveSummary: { type: Type.STRING },
                keyMetrics: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                    },
                  },
                },
                tables: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                      rows: {
                        type: Type.ARRAY,
                        items: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                    },
                  },
                },
                actionItems: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });

        let structured: unknown = null;
        try {
          structured = JSON.parse((response.text ?? '{}').trim());
        } catch {
          structured = null;
        }
        res.json({
          mode: 'extract',
          model: 'gemini-4-hydrogen',
          mimeType: effectiveMime,
          structured,
          rawText: response.text ?? '',
        });
        return;
      }

      const instruction =
        analysisMode === 'qa'
          ? `Answer the user's question strictly grounded in "${fileName}". Cite specific sections, sheets, or slides when present.\n\nQuestion: ${question}`
          : `Provide a clear, comprehensive executive summary of "${fileName}", organized with:\n1. Overview & Purpose\n2. Key Findings / Bullet Takeaways\n3. Important Numbers, Dates, or Entities\n4. Notable Risks or Action Items`;

      parts.push({ text: instruction });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
      });

      res.json({
        mode: analysisMode,
        model: 'gemini-4-hydrogen',
        mimeType: effectiveMime,
        answer: response.text ?? '',
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  // Autonomous Deep Research (deep-research-preview-04-2026 via Interactions API)
  app.post('/api/research/start', rateLimit(10, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const {
      query,
      previousInteractionId,
      collaborativePlanning,
      visualization,
      toolMode,
    } = req.body as {
      query?: string;
      previousInteractionId?: string;
      collaborativePlanning?: boolean;
      visualization?: boolean;
      toolMode?: 'default' | 'google_search' | 'url_context' | 'code_execution';
    };

    if (!query?.trim()) {
      res.status(400).json({ error: 'Research topic or instruction is required.' });
      return;
    }

    try {
      const ai = createServerGeminiClient(apiKey);
      const agentConfig: Record<string, unknown> = {
        type: 'deep-research',
        thinking_summaries: 'auto',
      };
      if (typeof collaborativePlanning === 'boolean') {
        agentConfig.collaborative_planning = collaborativePlanning;
      }
      if (visualization) {
        agentConfig.visualization = 'auto';
      }

      const tools =
        toolMode && toolMode !== 'default' ? [{ type: toolMode }] : undefined;

      const interaction = await ai.interactions.create({
        agent: 'deep-research-preview-04-2026',
        input: query.trim(),
        background: true,
        agent_config: agentConfig as never,
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        ...(tools ? { tools: tools as never } : {}),
      });

      res.json({
        interactionId: interaction.id,
        status: interaction.status ?? 'in_progress',
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  app.get('/api/research/:id', rateLimit(60, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const interactionId = req.params.id;
    if (!interactionId || interactionId.length > 200) {
      res.status(400).json({ error: 'Invalid interaction ID.' });
      return;
    }

    try {
      const ai = createServerGeminiClient(apiKey);
      const interaction = await ai.interactions.get(interactionId);
      const aggregated = aggregateInteractionOutput(interaction as never);
      res.json({
        interactionId: interaction.id,
        status: interaction.status ?? 'in_progress',
        error: (interaction as { error?: string }).error,
        ...aggregated,
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  // Multimodal Smart Search & Match (gemini-embedding-2 + cosine similarity)
  app.post('/api/embeddings/search', rateLimit(20, 60_000), async (req, res) => {
    const sessionId = getSessionId(req);
    const apiKey = resolveServerApiKey(sessionId, 'gemini');
    if (!apiKey) {
      res.status(401).json({ error: 'Gemini API key is not configured.' });
      return;
    }

    const { queryText, queryMediaBase64, queryMediaMimeType, items } = req.body as {
      queryText?: string;
      queryMediaBase64?: string;
      queryMediaMimeType?: string;
      items?: Array<{
        id: string;
        title: string;
        subtitle?: string;
        kind?: string;
        textContent?: string;
        mediaBase64?: string;
        mediaMimeType?: string;
      }>;
    };

    if (!queryText?.trim() && !queryMediaBase64) {
      res.status(400).json({ error: 'Provide a search query or upload an image/audio sample.' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'No searchable items were provided.' });
      return;
    }

    try {
      const ai = createServerGeminiClient(apiKey);
      const queryContents: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
      if (queryText?.trim()) queryContents.push(queryText.trim());
      if (queryMediaBase64) {
        queryContents.push({
          inlineData: {
            data: queryMediaBase64,
            mimeType: queryMediaMimeType || 'image/png',
          },
        });
      }

      const queryEmbeddingRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: queryContents.length === 1 ? queryContents[0] : queryContents,
      });
      const queryVector = queryEmbeddingRes.embeddings?.[0]?.values ?? [];
      if (queryVector.length === 0) {
        res.status(502).json({ error: 'gemini-embedding-2 returned an empty query vector.' });
        return;
      }

      const boundedItems = items.slice(0, 25);
      const candidateVectors: Array<{
        item: (typeof boundedItems)[number];
        vector: number[];
      }> = [];

      // Embed candidate items in bounded batches to preserve responsiveness
      for (const item of boundedItems) {
        const parts: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
        const label = [item.title, item.subtitle, item.textContent].filter(Boolean).join('\n');
        if (label) parts.push(label.slice(0, 4000));
        if (item.mediaBase64 && item.mediaMimeType) {
          parts.push({
            inlineData: {
              data: item.mediaBase64,
              mimeType: item.mediaMimeType,
            },
          });
        }
        if (parts.length === 0) continue;

        const embRes = await ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: parts.length === 1 ? parts[0] : parts,
        });
        const vec = embRes.embeddings?.[0]?.values ?? [];
        if (vec.length > 0) {
          candidateVectors.push({ item, vector: vec });
        }
      }

      const ranked = rankSemanticMatches(queryVector, candidateVectors, 25);
      res.json({
        model: 'gemini-embedding-2',
        dimensions: queryVector.length,
        results: ranked.map((r) => ({
          id: r.item.id,
          title: r.item.title,
          subtitle: r.item.subtitle,
          kind: r.item.kind,
          textContent: r.item.textContent,
          score: r.score,
        })),
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeProviderError(err) });
    }
  });

  const server = http.createServer(app);

  // WebSocket bridges with manual upgrade routing (prevents ws path collisions)
  const wssLive = new WebSocketServer({ noServer: true });
  const wssTranslate = new WebSocketServer({ noServer: true });

  wssLive.on('connection', async (clientWs) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      clientWs.send(JSON.stringify({ error: 'GEMINI_API_KEY is not configured on the server.' }));
      clientWs.close();
      return;
    }

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    try {
      const ai = createServerGeminiClient(apiKey);
      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction:
            'You are ASTRA AI 6 Voice Assistant. Be concise, natural, helpful, and responsive.',
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
          onerror: (err: unknown) => {
            clientWs.send(JSON.stringify({ error: sanitizeProviderError(err) }));
          },
        },
      });

      clientWs.send(JSON.stringify({ connected: true }));
    } catch (err) {
      clientWs.send(JSON.stringify({ error: sanitizeProviderError(err) }));
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession) return;
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
        if (msg.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text) {
          liveSession.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed WS frame
      }
    });

    clientWs.on('close', () => {
      try {
        liveSession?.close();
      } catch {
        // Ignore close error
      }
    });
  });

  // Dedicated Live Speech-to-Speech Translation bridge (gemini-3.5-live-translate-preview)
  // Per Live API rules: DO NOT pass systemInstruction, tools, or text/video inputs.
  wssTranslate.on('connection', async (clientWs, req) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      clientWs.send(JSON.stringify({ error: 'GEMINI_API_KEY is not configured on the server.' }));
      clientWs.close();
      return;
    }

    const reqUrl = new URL(req.url || '/api/live-translate', 'http://localhost');
    const targetLang = reqUrl.searchParams.get('targetLang') || 'es';

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    try {
      const ai = createServerGeminiClient(apiKey);
      liveSession = await ai.live.connect({
        model: 'gemini-3.5-live-translate-preview',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode: targetLang,
            echoTargetLanguage: false,
          },
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
          onerror: (err: unknown) => {
            clientWs.send(JSON.stringify({ error: sanitizeProviderError(err) }));
          },
        },
      });

      clientWs.send(JSON.stringify({ connected: true, targetLang }));
    } catch (err) {
      clientWs.send(JSON.stringify({ error: sanitizeProviderError(err) }));
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession) return;
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: string };
        if (msg.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      try {
        liveSession?.close();
      } catch {
        // Ignore close error
      }
    });
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/api/live') {
      wssLive.handleUpgrade(request, socket, head, (ws) => {
        wssLive.emit('connection', ws, request);
      });
    } else if (pathname === '/api/live-translate') {
      wssTranslate.handleUpgrade(request, socket, head, (ws) => {
        wssTranslate.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  if (!process.env.VERCEL) {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`ASTRA AI CLOUD server running on http://0.0.0.0:${PORT}`);
    });
  }
}

startServer();
