import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Plus,
  Mic,
  AudioLines,
  ArrowUp,
  Square,
  Copy,
  Check,
  RotateCcw,
  Pencil,
  Download,
  Volume2,
  Globe,
  MapPin,
  Columns2,
  Paperclip,
  X,
  Image as ImageIcon,
  PenLine,
  ExternalLink,
  Sparkles,
  Brain,
  FileText,
  Video,
  Music,
  Cpu,
  Zap,
  Scale,
} from 'lucide-react';
import type {
  AccessMode,
  ChatAttachment,
  ChatMessage,
  CloudProviderId,
  CompareResultItem,
  Conversation,
  GpuPerformanceMode,
  InferenceTelemetry,
  LibraryAsset,
  ModelDefinition,
  ProjectFolder,
  ProviderCredentialStatus,
  ProviderId,
  SmartRouterGoal,
  UsageRecord,
} from '../lib/types';
import { streamOllamaChat } from '../lib/ollama/client';
import { runGpuWebInference, verifyWebGPUAvailable } from '../lib/gpu/runtime';
import { detectWebGPUMediaIntent, type WebGPUMediaMode } from '../lib/gpu/multimodalLogic';
import {
  generateWebGPUImage,
  generateWebGPULyricsAndAudio,
  generateWebGPUVideo,
} from '../lib/gpu/multimodalSynth';
import { ASTRA_DEVELOPER_PROFILE, buildAstraSystemInstruction } from '../lib/platformMeta';
import { detectDocumentMimeType, isBinaryOfficeOrPdf } from '../lib/ai/multimodalUtils';
import { ThinkingMenu } from './ThinkingMenu';

interface ChatViewProps {
  sessionId: string;
  conversation: Conversation;
  catalog: ModelDefinition[];
  projects: ProjectFolder[];
  providerStatuses: ProviderCredentialStatus[];
  accessMode: AccessMode;
  allowPaidFallback: boolean;
  smartRouterEnabled: boolean;
  smartRouterGoal: SmartRouterGoal;
  ollamaEndpoint: string;
  gpuPerformanceMode: GpuPerformanceMode;
  gpuAutoFailover: boolean;
  onChangeGpuPerformanceMode: (mode: GpuPerformanceMode) => void;
  initialWebSearch?: boolean;
  onUpdateConversation: (conv: Conversation) => void;
  onAddLibraryAsset: (asset: LibraryAsset) => void;
  onRecordUsage: (record: UsageRecord) => void;
  onOpenVoiceLive: () => void;
  onOpenImagesStudio: (prefillPrompt?: string) => void;
}

const CLOUD_LIST: CloudProviderId[] = ['gemini', 'openai', 'anthropic', 'xai', 'deepseek'];

export const ChatView: React.FC<ChatViewProps> = ({
  sessionId,
  conversation,
  catalog,
  projects,
  accessMode,
  allowPaidFallback,
  smartRouterEnabled,
  smartRouterGoal,
  ollamaEndpoint,
  gpuPerformanceMode,
  gpuAutoFailover,
  onChangeGpuPerformanceMode,
  initialWebSearch,
  onUpdateConversation,
  onAddLibraryAsset,
  onRecordUsage,
  onOpenVoiceLive,
  onOpenImagesStudio,
}) => {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [webSearch, setWebSearch] = useState(Boolean(initialWebSearch));
  const [mapsSearch, setMapsSearch] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareTargets, setCompareTargets] = useState<
    Array<{ provider: CloudProviderId; modelId: string }>
  >([]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isThinkingActive, setIsThinkingActive] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<InferenceTelemetry | null>(null);
  const [webGpuHardwareSupported, setWebGpuHardwareSupported] = useState<boolean | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [webGpuMediaMode, setWebGpuMediaMode] = useState<WebGPUMediaMode>('auto');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [ttsPlayingId, setTtsPlayingId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(40);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    verifyWebGPUAvailable().then((res) => setWebGpuHardwareSupported(res.ok));
  }, []);

  useEffect(() => {
    setWebSearch(Boolean(initialWebSearch));
  }, [initialWebSearch, conversation.id]);

  // Seed Compare AI from one genuinely discovered model per connected cloud provider.
  useEffect(() => {
    const discovered = CLOUD_LIST.flatMap((provider) => {
      const model = catalog.find((item) =>
        item.provider === provider && item.status === 'active' && item.discoveredFromApi
      );
      return model ? [{ provider, modelId: model.apiModelId }] : [];
    }).slice(0, 4);
    if (discovered.length >= 2) {
      setCompareTargets((current) => current.length === 0 ? discovered : current);
    }
  }, [catalog]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.messages.length, isGenerating]);

  const activeModel = useMemo(
    () =>
      catalog.find(
        (m) =>
          m.provider === conversation.provider &&
          (m.apiModelId === conversation.modelId || m.id === conversation.modelId),
      ),
    [catalog, conversation.provider, conversation.modelId],
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.id === conversation.projectId),
    [projects, conversation.projectId],
  );

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const nextAttachments: ChatAttachment[] = [];

    for (const file of Array.from(files).slice(0, 5)) {
      const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const detectedMime = detectDocumentMimeType(file.name, file.type);
      const isImage = detectedMime.startsWith('image/');
      const isAudio = detectedMime.startsWith('audio/');
      const isVideo = detectedMime.startsWith('video/');
      const isOfficeOrPdf = isBinaryOfficeOrPdf(detectedMime, file.name);
      const isCodeOrText =
        !isOfficeOrPdf &&
        (detectedMime.startsWith('text/') ||
          /\.(ts|tsx|js|jsx|py|rs|go|java|json|md|csv|sql|yaml|yml|css|html|xml|sh)$/i.test(
            file.name,
          ));

      const kind: ChatAttachment['kind'] = isImage
        ? 'image'
        : isAudio
        ? 'audio'
        : isVideo
        ? 'video'
        : isCodeOrText
        ? 'code'
        : 'document';

      let dataUrl: string | undefined;
      let textContent: string | undefined;

      if (isCodeOrText && file.size < 400_000) {
        textContent = await file.text();
      } else {
        dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
      }

      const att: ChatAttachment = {
        id,
        name: file.name,
        mimeType: detectedMime,
        size: file.size,
        dataUrl,
        textContent,
        kind,
      };
      nextAttachments.push(att);

      onAddLibraryAsset({
        id,
        name: file.name,
        kind,
        mimeType: att.mimeType,
        size: file.size,
        createdAt: Date.now(),
        previewUrl: isImage ? dataUrl : undefined,
        textSnippet: textContent?.slice(0, 280),
        conversationId: conversation.id,
        source: 'upload',
      });
    }

    setAttachments((prev) => [...prev, ...nextAttachments]);
    setAttachMenuOpen(false);
  };

  const handleMicToggle = async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.split(',')[1];
          if (!base64) return;
          setStatusNotice('Transcribing audio with Gemini 3.5 Transcribe...');
          try {
            const res = await fetch('/api/media/transcribe', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-astra-session': sessionId,
              },
              body: JSON.stringify({ audioBase64: base64, mimeType: blob.type }),
            });
            const json = (await res.json()) as { transcript?: string; error?: string };
            if (json.transcript) {
              setInput((prev) => (prev ? `${prev} ${json.transcript}` : json.transcript!));
            } else if (json.error) {
              setStatusNotice(`Transcription error: ${json.error}`);
            }
          } catch (err) {
            setStatusNotice(
              `Transcription failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          } finally {
            setTimeout(() => setStatusNotice(null), 3000);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setIsRecording(true);
    } catch {
      setStatusNotice('Microphone access denied.');
      setTimeout(() => setStatusNotice(null), 3000);
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsGenerating(false);
    setIsThinkingActive(false);
  };

  const runPrompt = async (promptText: string, overrideHistory?: ChatMessage[]) => {
    const trimmed = promptText.trim();
    if (!trimmed && attachments.length === 0) return;

    if (compareMode) {
      await runComparePrompt(trimmed);
      return;
    }

    const userMessage: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
    };

    const assistantId = `msg_${Date.now() + 1}_a`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now() + 1,
      provider: conversation.provider,
      modelId: conversation.modelId,
      modelName: activeModel?.name ?? conversation.modelId,
      thinkingLevel: conversation.thinkingConfig.level,
    };

    const baseMessages = overrideHistory ?? conversation.messages;
    const nextTitle =
      baseMessages.length === 0
        ? trimmed.slice(0, 44) || 'New Conversation'
        : conversation.title;

    let currentConv: Conversation = {
      ...conversation,
      title: nextTitle,
      updatedAt: Date.now(),
      messages: [...baseMessages, userMessage, assistantPlaceholder],
    };
    onUpdateConversation(currentConv);

    setInput('');
    setAttachments([]);
    setIsGenerating(true);
    setIsThinkingActive(true);
    setStatusNotice(null);

    const controller = new AbortController();
    abortRef.current = controller;

    const patchAssistant = (patch: Partial<ChatMessage>) => {
      currentConv = {
        ...currentConv,
        updatedAt: Date.now(),
        messages: currentConv.messages.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)),
      };
      onUpdateConversation(currentConv);
    };

    // Handle Local Ollama directly from browser
    if (!smartRouterEnabled && conversation.provider === 'ollama') {
      const started = Date.now();
      let acc = '';
      try {
        await streamOllamaChat(
          {
            endpoint: ollamaEndpoint,
            model: conversation.modelId,
            messages: [
              {
                role: 'system' as const,
                content: buildAstraSystemInstruction(activeProject?.systemInstruction),
              },
              ...baseMessages.map((m) => ({
                role: m.role,
                content: m.content,
              })),
              { role: 'user', content: trimmed },
            ],
            options: {
              temperature: conversation.thinkingConfig.temperature,
              num_ctx: conversation.thinkingConfig.contextWindow,
              num_predict: conversation.thinkingConfig.maxOutputTokens,
            },
            think:
              activeModel?.capabilities.thinking &&
              conversation.thinkingConfig.level !== 'standard',
            signal: controller.signal,
          },
          (delta) => {
            if (delta.text) {
              setIsThinkingActive(false);
              acc += delta.text;
              patchAssistant({ content: acc });
            }
            if (delta.done) {
              const latencyMs = Date.now() - started;
              const promptTokens = delta.promptEvalCount ?? 0;
              const completionTokens = delta.evalCount ?? 0;
              patchAssistant({
                latencyMs,
                usage: {
                  promptTokens,
                  completionTokens,
                  totalTokens: promptTokens + completionTokens,
                  estimatedCostUsd: 0,
                },
              });
              onRecordUsage({
                id: `use_${Date.now()}`,
                timestamp: Date.now(),
                provider: 'ollama',
                modelId: conversation.modelId,
                promptTokens,
                completionTokens,
                estimatedCostUsd: 0,
                latencyMs,
                mode: 'free_local',
              });
            }
          },
        );
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          patchAssistant({
            error: err instanceof Error ? err.message : 'Ollama connection failed.',
          });
        }
      } finally {
        setIsGenerating(false);
        setIsThinkingActive(false);
        abortRef.current = null;
      }
      return;
    }

    // Handle Free On-Device WebGPU Multimodal Brain (Text, Image, Video, Lyrics & Audio)
    if (
      (!smartRouterEnabled && conversation.provider === 'webgpu') ||
      (smartRouterEnabled && accessMode === 'free_local') ||
      webGpuMediaMode !== 'auto'
    ) {
      const webGpuModelId =
        conversation.provider === 'webgpu'
          ? conversation.modelId
          : 'SmolLM2-360M-Instruct-q4f16_1-MLC';
      const mediaIntent = detectWebGPUMediaIntent(trimmed, webGpuMediaMode);
      const refImage = userMessage.attachments?.find((a) => a.kind === 'image' && a.dataUrl)?.dataUrl;
      const started = Date.now();
      let acc = '';

      try {
        if (mediaIntent === 'image') {
          setStatusNotice('WebGPU Brain: Synthesizing free image...');
          const imgRes = await generateWebGPUImage({
            prompt: trimmed,
            sourceImageDataUrl: refImage,
            onProgress: (p) => setStatusNotice(`WebGPU Image (${p.progress}%): ${p.status}`),
          });
          setIsThinkingActive(false);
          patchAssistant({
            provider: 'webgpu',
            modelId: webGpuModelId,
            modelName: `${activeModel?.name ?? webGpuModelId} · Image`,
            content: `**WebGPU Free Image Generated** (${imgRes.width}×${imgRes.height} · ${imgRes.backend})\n\n${imgRes.summary}`,
            generatedImageUrl: imgRes.imageDataUrl,
            latencyMs: imgRes.latencyMs,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
          });
          onAddLibraryAsset({
            id: `wgpu_img_${Date.now()}`,
            name: `${trimmed.slice(0, 28)}.png`,
            kind: 'image',
            mimeType: 'image/png',
            size: imgRes.imageDataUrl.length,
            createdAt: Date.now(),
            previewUrl: imgRes.imageDataUrl,
            conversationId: currentConv.id,
            source: 'generated',
          });
          onRecordUsage({
            id: `use_${Date.now()}`,
            timestamp: Date.now(),
            provider: 'webgpu',
            modelId: webGpuModelId,
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
            latencyMs: imgRes.latencyMs,
            mode: 'free_local',
          });
          return;
        }

        if (mediaIntent === 'video') {
          setStatusNotice('WebGPU Brain: Rendering procedural video...');
          const vidRes = await generateWebGPUVideo({
            prompt: trimmed,
            sourceImageDataUrl: refImage,
            onProgress: (p) => setStatusNotice(`WebGPU Video (${p.progress}%): ${p.status}`),
            signal: controller.signal,
          });
          setIsThinkingActive(false);
          patchAssistant({
            provider: 'webgpu',
            modelId: webGpuModelId,
            modelName: `${activeModel?.name ?? webGpuModelId} · Video`,
            content: `**WebGPU Free Video Generated** (${vidRes.width}×${vidRes.height}, ${vidRes.durationSec.toFixed(1)}s · ${vidRes.backend})\n\n${vidRes.summary}`,
            generatedVideoUrl: vidRes.videoDataUrl,
            latencyMs: vidRes.latencyMs,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
          });
          onAddLibraryAsset({
            id: `wgpu_vid_${Date.now()}`,
            name: `${trimmed.slice(0, 28)}.webm`,
            kind: 'video',
            mimeType: vidRes.mimeType,
            size: vidRes.videoDataUrl.length,
            createdAt: Date.now(),
            previewUrl: vidRes.videoDataUrl,
            conversationId: currentConv.id,
            source: 'generated',
          });
          onRecordUsage({
            id: `use_${Date.now()}`,
            timestamp: Date.now(),
            provider: 'webgpu',
            modelId: webGpuModelId,
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
            latencyMs: vidRes.latencyMs,
            mode: 'free_local',
          });
          return;
        }

        if (mediaIntent === 'audio_lyrics') {
          setStatusNotice('WebGPU Brain: Composing lyrics & synthesizing WAV audio...');
          const musRes = await generateWebGPULyricsAndAudio({
            prompt: trimmed,
            modelId: webGpuModelId,
            onProgress: (p) => setStatusNotice(`WebGPU Audio (${p.progress}%): ${p.status}`),
            signal: controller.signal,
          });
          setIsThinkingActive(false);
          patchAssistant({
            provider: 'webgpu',
            modelId: webGpuModelId,
            modelName: `${activeModel?.name ?? webGpuModelId} · Audio & Lirik`,
            content: `**${musRes.title}** — ${musRes.genre} (${musRes.bpm} BPM · ${musRes.keyLabel})\n\nEngine: ${musRes.backend}`,
            generatedAudioUrl: musRes.audioDataUrl,
            generatedLyrics: musRes.lyrics,
            latencyMs: musRes.latencyMs,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
          });
          onAddLibraryAsset({
            id: `wgpu_aud_${Date.now()}`,
            name: `${musRes.title.slice(0, 28)}.wav`,
            kind: 'audio',
            mimeType: 'audio/wav',
            size: musRes.audioDataUrl.length,
            createdAt: Date.now(),
            previewUrl: musRes.audioDataUrl,
            textSnippet: musRes.lyrics.slice(0, 220),
            conversationId: currentConv.id,
            source: 'generated',
          });
          onRecordUsage({
            id: `use_${Date.now()}`,
            timestamp: Date.now(),
            provider: 'webgpu',
            modelId: webGpuModelId,
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
            latencyMs: musRes.latencyMs,
            mode: 'free_local',
          });
          return;
        }

        setStatusNotice(`Routing GPUWEB Engine (${gpuPerformanceMode.replace('_', ' ')})...`);
        setLiveTelemetry(null);
        await runGpuWebInference(
          {
            prompt: trimmed,
            requestedModelId: webGpuModelId,
            messages: [
              {
                role: 'system' as const,
                content: buildAstraSystemInstruction(activeProject?.systemInstruction),
              },
              ...baseMessages
                .filter((m) => m.role === 'user' || m.role === 'assistant' || m.role === 'system')
                .map((m) => ({
                  role: m.role as 'user' | 'assistant' | 'system',
                  content: m.content,
                })),
              { role: 'user', content: trimmed },
            ],
            performanceMode: gpuPerformanceMode,
            allowCloudFailover: gpuAutoFailover,
            ollamaEndpoint,
            sessionId,
            temperature: conversation.thinkingConfig.temperature,
            maxTokens: conversation.thinkingConfig.maxOutputTokens,
            signal: controller.signal,
          },
          (progress) => {
            setStatusNotice(
              progress.progress < 100
                ? `${progress.progress}% · ${progress.text}`
                : 'GPUWEB engine ready · Streaming...',
            );
          },
          (delta) => {
            if (delta.telemetry) {
              setLiveTelemetry(delta.telemetry);
            }
            if (delta.text) {
              setIsThinkingActive(false);
              setStatusNotice(null);
              acc += delta.text;
              patchAssistant({
                provider: 'webgpu',
                modelId: webGpuModelId,
                content: acc,
                inferenceMeta: delta.telemetry,
              });
            }
            if (delta.done) {
              const latencyMs = Date.now() - started;
              const promptTokens = delta.promptTokens ?? 0;
              const completionTokens = delta.completionTokens ?? 0;
              patchAssistant({
                provider: 'webgpu',
                modelId: webGpuModelId,
                latencyMs,
                inferenceMeta: delta.telemetry,
                usage: {
                  promptTokens,
                  completionTokens,
                  totalTokens: promptTokens + completionTokens,
                  estimatedCostUsd: 0,
                },
              });
              onRecordUsage({
                id: `use_${Date.now()}`,
                timestamp: Date.now(),
                provider: 'webgpu',
                modelId: webGpuModelId,
                promptTokens,
                completionTokens,
                estimatedCostUsd: 0,
                latencyMs,
                mode: delta.telemetry?.backend === 'cloud-failover-sse' ? 'free_cloud' : 'free_local',
              });
            }
          },
        );
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          patchAssistant({
            error: err instanceof Error ? err.message : 'WebGPU inference failed.',
          });
        }
      } finally {
        setIsGenerating(false);
        setIsThinkingActive(false);
        setStatusNotice(null);
        setLiveTelemetry(null);
        abortRef.current = null;
      }
      return;
    }

    // Cloud Providers via Backend /api/chat/stream SSE
    try {
      let userLocation: { latitude: number; longitude: number } | undefined;
      if (mapsSearch && typeof navigator !== 'undefined' && navigator.geolocation) {
        userLocation = await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
              }),
            () => resolve(undefined),
            { timeout: 2500 },
          );
        });
      }

      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          provider: smartRouterEnabled ? 'smart_router' : conversation.provider,
          modelId: conversation.modelId,
          messages: [...baseMessages, userMessage].map((m) => ({
            role: m.role,
            content: m.content,
            attachments: m.attachments,
          })),
          systemInstruction: buildAstraSystemInstruction(activeProject?.systemInstruction),
          thinkingConfig: conversation.thinkingConfig,
          tools: {
            webSearch,
            mapsSearch,
            userLocation,
          },
          smartRouter: {
            enabled: smartRouterEnabled,
            goal: smartRouterGoal,
            accessMode,
            allowPaidFallback,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => ({ error: res.statusText }));
        patchAssistant({ error: errJson.error || `HTTP ${res.status}` });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let contentAcc = '';
      let streamErrorReceived = false;
      let streamProvider: ProviderId = conversation.provider;
      let streamModelId = conversation.modelId;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const event = JSON.parse(payload) as
              | { type: 'status'; message: string; provider: ProviderId; modelId: string }
              | { type: 'thinking_indicator'; active: boolean }
              | { type: 'delta'; text: string }
              | { type: 'grounding'; sources: ChatMessage['groundingSources'] }
              | {
                  type: 'usage';
                  promptTokens: number;
                  completionTokens: number;
                  totalTokens: number;
                  estimatedCostUsd: number;
                  latencyMs: number;
                }
              | { type: 'error'; error: string };

            if (event.type === 'status') {
              setStatusNotice(event.message);
              streamProvider = event.provider;
              streamModelId = event.modelId;
              const matched = catalog.find((m) => m.apiModelId === event.modelId);
              patchAssistant({
                provider: event.provider,
                modelId: event.modelId,
                modelName: matched?.name ?? event.modelId,
              });
            } else if (event.type === 'thinking_indicator') {
              setIsThinkingActive(event.active);
            } else if (event.type === 'delta') {
              setIsThinkingActive(false);
              contentAcc += event.text;
              patchAssistant({ content: contentAcc });
            } else if (event.type === 'grounding') {
              patchAssistant({ groundingSources: event.sources });
            } else if (event.type === 'usage') {
              patchAssistant({
                latencyMs: event.latencyMs,
                usage: {
                  promptTokens: event.promptTokens,
                  completionTokens: event.completionTokens,
                  totalTokens: event.totalTokens,
                  estimatedCostUsd: event.estimatedCostUsd,
                },
              });
              onRecordUsage({
                id: `use_${Date.now()}`,
                timestamp: Date.now(),
                provider: streamProvider,
                modelId: streamModelId,
                promptTokens: event.promptTokens,
                completionTokens: event.completionTokens,
                estimatedCostUsd: event.estimatedCostUsd,
                latencyMs: event.latencyMs,
                mode: accessMode,
              });
            } else if (event.type === 'error') {
              streamErrorReceived = true;
              patchAssistant({ error: event.error });
            }
          } catch {
            // ignore keepalive
          }
        }
      }

      if (!contentAcc && !streamErrorReceived && !controller.signal.aborted) {
        patchAssistant({
          error: 'No response text was returned by the provider. Please check your API key or try again.',
        });
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        patchAssistant({
          error: err instanceof Error ? err.message : 'Network error occurred.',
        });
      }
    } finally {
      setIsGenerating(false);
      setIsThinkingActive(false);
      setStatusNotice(null);
      abortRef.current = null;
    }
  };

  const runComparePrompt = async (promptText: string) => {
    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: promptText,
      createdAt: Date.now(),
    };
    const compareMsgId = `msg_${Date.now() + 1}_cmp`;
    const initialResults: CompareResultItem[] = compareTargets.map((t, idx) => ({
      id: `cmp_${idx}`,
      provider: t.provider,
      modelId: t.modelId,
      modelName: catalog.find((m) => m.apiModelId === t.modelId)?.name ?? t.modelId,
      content: '',
      status: 'streaming',
    }));

    const nextConv: Conversation = {
      ...conversation,
      title: conversation.messages.length === 0 ? `Compare: ${promptText.slice(0, 32)}` : conversation.title,
      updatedAt: Date.now(),
      messages: [
        ...conversation.messages,
        userMsg,
        {
          id: compareMsgId,
          role: 'assistant',
          content: `Multi-AI Comparison across ${compareTargets.length} models`,
          createdAt: Date.now() + 1,
          compareResults: initialResults,
        },
      ],
    };
    onUpdateConversation(nextConv);
    setInput('');
    setIsGenerating(true);

    try {
      const res = await fetch('/api/chat/compare', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({
          prompt: promptText,
          targets: compareTargets,
          thinkingConfig: conversation.thinkingConfig,
        }),
      });
      const json = (await res.json()) as {
        results?: Array<{
          provider: CloudProviderId;
          modelId: string;
          modelName: string;
          content: string;
          latencyMs: number;
          estimatedCostUsd: number;
          tokenCount: number;
          error?: string;
        }>;
        error?: string;
      };

      const mapped: CompareResultItem[] = (json.results ?? []).map((r, idx) => ({
        id: `cmp_${idx}`,
        provider: r.provider,
        modelId: r.modelId,
        modelName: r.modelName,
        content: r.content,
        latencyMs: r.latencyMs,
        estimatedCostUsd: r.estimatedCostUsd,
        tokenCount: r.tokenCount,
        error: r.error,
        status: r.error ? 'error' : 'completed',
      }));

      onUpdateConversation({
        ...nextConv,
        updatedAt: Date.now(),
        messages: nextConv.messages.map((m) =>
          m.id === compareMsgId ? { ...m, compareResults: mapped } : m,
        ),
      });
    } catch (err) {
      onUpdateConversation({
        ...nextConv,
        messages: nextConv.messages.map((m) =>
          m.id === compareMsgId
            ? { ...m, error: err instanceof Error ? err.message : 'Comparison failed.' }
            : m,
        ),
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const selectBestCompareResult = (msgId: string, cmpId: string) => {
    onUpdateConversation({
      ...conversation,
      messages: conversation.messages.map((m) =>
        m.id === msgId && m.compareResults
          ? {
              ...m,
              compareResults: m.compareResults.map((c) => ({
                ...c,
                selectedAsBest: c.id === cmpId,
              })),
            }
          : m,
      ),
    });
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleRegenerate = (assistantMsgIndex: number) => {
    const historyUpToPrompt = conversation.messages.slice(0, assistantMsgIndex);
    const lastUser = [...historyUpToPrompt].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    const withoutLastUser = historyUpToPrompt.slice(0, historyUpToPrompt.lastIndexOf(lastUser));
    runPrompt(lastUser.content, withoutLastUser);
  };

  const handleSaveEditPrompt = (msgIndex: number) => {
    if (!editingText.trim()) return;
    const historyBefore = conversation.messages.slice(0, msgIndex);
    setEditingMsgId(null);
    runPrompt(editingText, historyBefore);
  };

  const handleSpeakAnswer = async (msg: ChatMessage) => {
    if (!msg.content.trim()) return;
    setTtsPlayingId(msg.id);
    try {
      const res = await fetch('/api/media/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-astra-session': sessionId,
        },
        body: JSON.stringify({ text: msg.content, voiceName: 'Kore' }),
      });
      const json = (await res.json()) as { audioDataUrl?: string; error?: string };
      if (json.audioDataUrl) {
        const audio = new Audio(json.audioDataUrl);
        audio.onended = () => setTtsPlayingId(null);
        await audio.play();
      } else {
        setStatusNotice(json.error || 'TTS failed.');
        setTtsPlayingId(null);
      }
    } catch {
      setTtsPlayingId(null);
    }
  };

  const handleExportConversation = (format: 'md' | 'json') => {
    const content =
      format === 'json'
        ? JSON.stringify(conversation, null, 2)
        : `# ${conversation.title}\n\n` +
          conversation.messages
            .map(
              (m) =>
                `### ${m.role === 'user' ? 'User' : `ASTRA (${m.modelName ?? m.modelId ?? 'AI'})`}\n\n${m.content}`,
            )
            .join('\n\n---\n\n');

    const blob = new Blob([content], {
      type: format === 'json' ? 'application/json' : 'text/markdown',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conversation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'astra-chat'}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isEmpty = conversation.messages.length === 0;
  const hiddenCount = Math.max(0, conversation.messages.length - visibleLimit);
  const visibleMessages = conversation.messages.slice(-visibleLimit);

  const cloudActiveModels = catalog.filter(
    (m) => m.status === 'active' && CLOUD_LIST.includes(m.provider as CloudProviderId),
  );

  const isGpuWebActive =
    conversation.provider === 'webgpu' || (smartRouterEnabled && accessMode === 'free_local');

  const composerElement = (
    <div className="w-full max-w-[780px] mx-auto">
      {/* GPUWEB Ultra-Fast Engine Controls & Real-Time Metrics Bar */}
      {isGpuWebActive && (
        <div className="mb-2.5 px-3 py-2 rounded-2xl bg-[#141414] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5" role="group" aria-label="GPUWEB Performance Mode">
            {(
              [
                { id: 'fast' as const, label: 'Fast', icon: Zap },
                { id: 'balanced' as const, label: 'Balanced', icon: Scale },
                { id: 'deep_thinking' as const, label: 'Deep Thinking', icon: Brain },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = gpuPerformanceMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeGpuPerformanceMode(opt.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-neutral-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-neutral-300">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
                webGpuHardwareSupported
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              }`}
            >
              <Cpu className="w-3 h-3" />
              <span>
                {webGpuHardwareSupported === null
                  ? 'Probing GPU...'
                  : webGpuHardwareSupported
                  ? 'WebGPU Active'
                  : 'WASM / Failover Ready'}
              </span>
            </span>
            {liveTelemetry?.ttftMs !== undefined && (
              <span className="text-blue-300">TTFT {liveTelemetry.ttftMs}ms</span>
            )}
            {liveTelemetry?.tokensPerSec !== undefined && (
              <span className="text-cyan-300">{liveTelemetry.tokensPerSec} tok/s</span>
            )}
          </div>
        </div>
      )}

      {/* Multi-AI Compare Model Bar */}
      {compareMode && (
        <div className="mb-3 p-3 rounded-2xl bg-[#161616] border border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-neutral-300">
              Multi-AI Compare ({compareTargets.length} models selected)
            </span>
            <div className="flex items-center gap-2">
              {compareTargets.length < 4 && (
                <button
                  type="button"
                  onClick={() =>
                    setCompareTargets((prev) => {
                      const nextModel = CLOUD_LIST
                        .map((provider) => catalog.find((model) =>
                          model.provider === provider &&
                          model.status === 'active' &&
                          model.discoveredFromApi &&
                          !prev.some((target) => target.provider === model.provider && target.modelId === model.apiModelId)
                        ))
                        .find(Boolean);
                      return nextModel
                        ? [...prev, { provider: nextModel.provider as CloudProviderId, modelId: nextModel.apiModelId }]
                        : prev;
                    })
                  }
                  className="text-xs text-blue-400 hover:text-blue-300"
                >
                  + Add Model
                </button>
              )}
              <button
                type="button"
                onClick={() => setCompareMode(false)}
                className="text-xs text-neutral-400 hover:text-white"
              >
                Exit Compare
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {compareTargets.map((t, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <select
                  aria-label={`Compare Model ${idx + 1}`}
                  value={`${t.provider}::${t.modelId}`}
                  onChange={(e) => {
                    const [provider, modelId] = e.target.value.split('::');
                    setCompareTargets((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { provider: provider as CloudProviderId, modelId }
                          : item,
                      ),
                    );
                  }}
                  className="flex-1 bg-[#101010] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-200"
                >
                  {cloudActiveModels.map((m) => (
                    <option key={`${m.provider}::${m.apiModelId}`} value={`${m.provider}::${m.apiModelId}`}>
                      {m.provider.toUpperCase()} · {m.name}
                    </option>
                  ))}
                </select>
                {compareTargets.length > 2 && (
                  <button
                    type="button"
                    aria-label={`Remove Compare Model ${idx + 1}`}
                    onClick={() =>
                      setCompareTargets((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-white/5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Composer Box matching reference pill geometry */}
      <div className="relative bg-[#1b1b1b] border border-white/10 rounded-[26px] shadow-xl transition-colors focus-within:border-white/20">
        {/* Active Attachment / Tool Indicators */}
        {(attachments.length > 0 || webSearch || mapsSearch || webGpuMediaMode !== 'auto') && (
          <div className="px-4 pt-3 pb-1 flex flex-wrap items-center gap-2">
            {webGpuMediaMode !== 'auto' && (
              <button
                type="button"
                onClick={() => setWebGpuMediaMode('auto')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-600/20 text-cyan-300 text-xs font-medium"
              >
                {webGpuMediaMode === 'image' ? (
                  <ImageIcon className="w-3.5 h-3.5" />
                ) : webGpuMediaMode === 'video' ? (
                  <Video className="w-3.5 h-3.5" />
                ) : (
                  <Music className="w-3.5 h-3.5" />
                )}
                <span>
                  {webGpuMediaMode === 'image'
                    ? 'WebGPU Free: Image'
                    : webGpuMediaMode === 'video'
                    ? 'WebGPU Free: Video'
                    : 'WebGPU Free: Lirik & Audio'}
                </span>
                <X className="w-3 h-3" />
              </button>
            )}
            {webSearch && (
              <button
                type="button"
                onClick={() => setWebSearch(false)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600/20 text-blue-300 text-xs font-medium"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Web Search</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {mapsSearch && (
              <button
                type="button"
                onClick={() => setMapsSearch(false)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/20 text-emerald-300 text-xs font-medium"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Google Maps</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {attachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-xs text-neutral-200"
              >
                {att.kind === 'image' && att.dataUrl ? (
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="w-5 h-5 rounded object-cover"
                  />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-neutral-400" />
                )}
                <span className="truncate max-w-[140px]">{att.name}</span>
                <button
                  type="button"
                  onClick={() =>
                    setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                  }
                  aria-label={`Remove ${att.name}`}
                  className="text-neutral-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 sm:py-2.5">
          {/* + Attach & Tools Menu */}
          <div className="relative" ref={attachMenuRef}>
            <button
              type="button"
              onClick={() => setAttachMenuOpen((v) => !v)}
              aria-label="Attach files or enable tools"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            >
              <Plus className="w-5 h-5" />
            </button>

            {attachMenuOpen && (
              <div className="absolute left-0 bottom-full mb-2 w-60 bg-[#1e1e1e] border border-white/10 rounded-2xl shadow-2xl p-1.5 z-40 space-y-0.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-neutral-200 hover:bg-white/10 text-left"
                >
                  <Paperclip className="w-4 h-4 text-neutral-400" />
                  <span>Upload Image, PDF, or Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWebSearch((v) => !v);
                    setMapsSearch(false);
                    setAttachMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-neutral-200 hover:bg-white/10 text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <Globe className="w-4 h-4 text-blue-400" />
                    <span>Google Search Grounding</span>
                  </span>
                  {webSearch && <Check className="w-3.5 h-3.5 text-blue-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMapsSearch((v) => !v);
                    setWebSearch(false);
                    setAttachMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-neutral-200 hover:bg-white/10 text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <MapPin className="w-4 h-4 text-emerald-400" />
                    <span>Google Maps Grounding</span>
                  </span>
                  {mapsSearch && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompareMode((v) => !v);
                    setAttachMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-neutral-200 hover:bg-white/10 text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <Columns2 className="w-4 h-4 text-purple-400" />
                    <span>Multi-AI Compare (2–4)</span>
                  </span>
                  {compareMode && <Check className="w-3.5 h-3.5 text-purple-400" />}
                </button>
                <div className="my-1 border-t border-white/10" />
                <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                  WebGPU Free Brain
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWebGpuMediaMode((m) => (m === 'image' ? 'auto' : 'image'));
                    setAttachMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-neutral-200 hover:bg-white/10 text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <ImageIcon className="w-4 h-4 text-cyan-400" />
                    <span>Generate Image (Free)</span>
                  </span>
                  {webGpuMediaMode === 'image' && <Check className="w-3.5 h-3.5 text-cyan-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWebGpuMediaMode((m) => (m === 'video' ? 'auto' : 'video'));
                    setAttachMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-neutral-200 hover:bg-white/10 text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <Video className="w-4 h-4 text-cyan-400" />
                    <span>Generate Video (Free)</span>
                  </span>
                  {webGpuMediaMode === 'video' && <Check className="w-3.5 h-3.5 text-cyan-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWebGpuMediaMode((m) => (m === 'audio_lyrics' ? 'auto' : 'audio_lyrics'));
                    setAttachMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-neutral-200 hover:bg-white/10 text-left"
                >
                  <span className="flex items-center gap-2.5">
                    <Music className="w-4 h-4 text-cyan-400" />
                    <span>Lirik &amp; Audio (Free)</span>
                  </span>
                  {webGpuMediaMode === 'audio_lyrics' && (
                    <Check className="w-3.5 h-3.5 text-cyan-400" />
                  )}
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,audio/*,.pdf,.docx,.xlsx,.pptx,.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.html,.css,.sql"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files)}
            />
          </div>

          {/* Prompt Textarea */}
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!isGenerating) runPrompt(input);
              }
            }}
            placeholder={
              compareMode
                ? 'Send a prompt to compare 2–4 AI models side by side...'
                : 'Ask ASTRA AI 6'
            }
            aria-label="Message ASTRA AI 6"
            className="flex-1 min-w-0 bg-transparent text-sm sm:text-[15px] text-white placeholder-neutral-400 resize-none focus:outline-none py-1.5 max-h-40 leading-relaxed"
          />

          {/* Right Controls: Thinking + Mic + Voice/Send/Stop */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <ThinkingMenu
              config={conversation.thinkingConfig}
              activeModel={activeModel}
              onChange={(next) =>
                onUpdateConversation({
                  ...conversation,
                  thinkingConfig: next,
                })
              }
            />

            <button
              type="button"
              onClick={handleMicToggle}
              aria-label={isRecording ? 'Stop Recording' : 'Voice Input'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                isRecording
                  ? 'bg-red-600 text-white'
                  : 'text-neutral-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Mic className="w-4 h-4" />
            </button>

            {isGenerating ? (
              <button
                type="button"
                onClick={stopGeneration}
                aria-label="Stop Generation"
                className="w-9 h-9 rounded-full bg-white text-[#090909] hover:bg-neutral-200 flex items-center justify-center transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : input.trim().length > 0 || attachments.length > 0 ? (
              <button
                type="button"
                onClick={() => runPrompt(input)}
                aria-label="Send Message"
                className="w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenVoiceLive}
                aria-label="Start Voice Conversation"
                className="w-9 h-9 rounded-full bg-[#2563eb] hover:bg-blue-500 text-white flex items-center justify-center transition-colors"
              >
                <AudioLines className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {statusNotice && (
        <div className="mt-2 text-center text-xs text-neutral-400">{statusNotice}</div>
      )}
    </div>
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#090909]">
      {/* Empty Welcome Screen matching reference */}
      {isEmpty ? (
        <div className="flex-1 flex flex-col items-center justify-center px-4 pb-12">
          <div className="w-full max-w-[780px] space-y-7">
            <div className="text-center space-y-2">
              <p className="text-xs font-medium tracking-wide text-neutral-400">
                {ASTRA_DEVELOPER_PROFILE.platformName} · {ASTRA_DEVELOPER_PROFILE.tagline}
              </p>
              <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-tight text-white text-balance">
                What&apos;s on your mind today?
              </h1>
              <p className="text-[11px] text-neutral-500">
                Developed by <span className="text-neutral-300">{ASTRA_DEVELOPER_PROFILE.name}</span>{' '}
                ({ASTRA_DEVELOPER_PROFILE.ageLabel}) · {ASTRA_DEVELOPER_PROFILE.role} of{' '}
                <span className="text-neutral-300">{ASTRA_DEVELOPER_PROFILE.company}</span>
              </p>
            </div>

            {composerElement}

            {/* Clean Quick-Action Rows matching screenshot */}
            <div className="max-w-[540px] mx-auto pt-1 space-y-2">
              <button
                type="button"
                onClick={() => onOpenImagesStudio()}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm text-neutral-300 hover:text-white hover:bg-white/[0.04] transition-colors text-left"
              >
                <ImageIcon className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Create image, edit visuals, or generate music &amp; video</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setInput(
                    'Design a TypeScript module with clean interfaces, error handling, and unit tests for ',
                  )
                }
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm text-neutral-300 hover:text-white hover:bg-white/[0.04] transition-colors text-left"
              >
                <PenLine className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Write or edit architecture, code, and technical documents</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWebSearch(true);
                  setInput('Search the web for the latest updates on ');
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm text-neutral-300 hover:text-white hover:bg-white/[0.04] transition-colors text-left"
              >
                <Globe className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Search the web with verifiable Google Search citations</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareMode(true)}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm text-neutral-300 hover:text-white hover:bg-white/[0.04] transition-colors text-left"
              >
                <Columns2 className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Compare 2–4 AI models side by side on the same prompt</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Thread Header Actions */}
          <div className="px-3 sm:px-6 py-2 border-b border-white/[0.05] flex items-center justify-between gap-2 text-xs text-neutral-400 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
              <span className="text-neutral-200 font-medium truncate">{conversation.title}</span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline tabular-nums shrink-0">{conversation.messages.length} messages</span>
            </div>
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCompareMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg transition-colors ${
                  compareMode ? 'bg-blue-600/20 text-blue-300' : 'hover:bg-white/5 text-neutral-300'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Compare</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportConversation('md')}
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg hover:bg-white/5 text-neutral-300 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Export</span>
                <span>MD</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportConversation('json')}
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg hover:bg-white/5 text-neutral-300 transition-colors"
              >
                <span>JSON</span>
              </button>
            </div>
          </div>

          {/* Virtualized Message Stream */}
          <div className="flex-1 overflow-y-auto px-4 py-6">
            <div className="max-w-[780px] mx-auto space-y-6">
              {hiddenCount > 0 && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((v) => v + 40)}
                    className="px-4 py-1.5 rounded-full bg-[#1a1a1a] border border-white/10 text-xs text-neutral-300 hover:text-white"
                  >
                    Load {Math.min(40, hiddenCount)} earlier messages ({hiddenCount} hidden)
                  </button>
                </div>
              )}

              {visibleMessages.map((msg, idx) => {
                const absoluteIndex = conversation.messages.length - visibleMessages.length + idx;
                const isLast = absoluteIndex === conversation.messages.length - 1;

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end group">
                      <div className="max-w-[85%] space-y-1.5">
                        {editingMsgId === msg.id ? (
                          <div className="bg-[#1b1b1b] border border-white/15 rounded-2xl p-3 space-y-2 min-w-[280px] sm:min-w-[420px]">
                            <textarea
                              rows={3}
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              className="w-full bg-[#101010] border border-white/10 rounded-xl p-2.5 text-sm text-white focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="px-3 py-1 rounded-lg text-xs text-neutral-300 hover:bg-white/10"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveEditPrompt(absoluteIndex)}
                                className="px-3 py-1 rounded-lg bg-blue-600 text-xs font-medium text-white hover:bg-blue-500"
                              >
                                Save &amp; Resend
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="bg-[#212121] text-neutral-100 rounded-2xl px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap">
                              {msg.attachments && msg.attachments.length > 0 && (
                                <div className="flex flex-wrap gap-2 mb-2">
                                  {msg.attachments.map((att) => (
                                    <div
                                      key={att.id}
                                      className="text-xs bg-black/30 rounded-lg px-2 py-1 flex items-center gap-1.5"
                                    >
                                      {att.kind === 'image' && att.dataUrl ? (
                                        <img
                                          src={att.dataUrl}
                                          alt={att.name}
                                          className="w-16 h-16 object-cover rounded"
                                        />
                                      ) : (
                                        <span>{att.name}</span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                              {msg.content}
                            </div>
                            <div className="flex justify-end opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditingText(msg.content);
                                }}
                                aria-label="Edit prompt"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-neutral-400 hover:text-white hover:bg-white/5"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                }

                // Assistant or Compare Result Message
                return (
                  <div key={msg.id} className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                      <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="font-medium text-neutral-200">
                        {msg.modelName ?? msg.modelId ?? 'ASTRA AI 6'}
                      </span>
                      {msg.provider && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="uppercase text-[11px]">{msg.provider}</span>
                        </>
                      )}
                      {msg.inferenceMeta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`text-[11px] ${
                              msg.inferenceMeta.gpuAccelerated ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            {msg.inferenceMeta.backendLabel}
                          </span>
                          {msg.inferenceMeta.ttftMs !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-blue-300">
                                TTFT {msg.inferenceMeta.ttftMs}ms
                              </span>
                            </>
                          )}
                          {msg.inferenceMeta.tokensPerSec !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-cyan-300">
                                {msg.inferenceMeta.tokensPerSec} tok/s
                              </span>
                            </>
                          )}
                        </>
                      )}
                      {msg.latencyMs !== undefined && msg.latencyMs > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{msg.latencyMs}ms</span>
                        </>
                      )}
                      {msg.usage && msg.usage.totalTokens > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {msg.usage.totalTokens} tok
                          </span>
                        </>
                      )}
                    </div>

                    {/* Thinking Indicator */}
                    {isLast && isGenerating && isThinkingActive && !msg.content && (
                      <div className="inline-flex items-center gap-2 text-sm text-blue-300 py-2">
                        <Brain className="w-4 h-4 animate-pulse" />
                        <span>ASTRA sedang berpikir...</span>
                      </div>
                    )}

                    {/* Compare Grid */}
                    {msg.compareResults && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                        {msg.compareResults.map((item) => (
                          <div
                            key={item.id}
                            className={`rounded-2xl border p-4 space-y-3 bg-[#141414] ${
                              item.selectedAsBest
                                ? 'border-blue-500/60'
                                : 'border-white/10'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs">
                              <div>
                                <div className="font-semibold text-white">{item.modelName}</div>
                                <div className="text-neutral-400 font-mono tabular-nums">
                                  {item.provider} · {item.latencyMs ?? 0}ms · $
                                  {(item.estimatedCostUsd ?? 0).toFixed(5)}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => selectBestCompareResult(msg.id, item.id)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                                  item.selectedAsBest
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                                }`}
                              >
                                {item.selectedAsBest ? 'Selected Best' : 'Pick Best'}
                              </button>
                            </div>
                            {item.error ? (
                              <div className="text-xs text-red-400">{item.error}</div>
                            ) : item.status === 'streaming' ? (
                              <div className="text-xs text-neutral-400">
                                Generating comparison response...
                              </div>
                            ) : (
                              <div className="prose prose-invert prose-sm max-w-none text-neutral-200">
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                  {item.content}
                                </ReactMarkdown>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Standard Markdown Answer */}
                    {!msg.compareResults && msg.content && (
                      <div className="prose prose-invert prose-neutral max-w-none text-[15px] leading-relaxed text-neutral-100 prose-pre:bg-[#141414] prose-pre:border prose-pre:border-white/10 prose-pre:rounded-xl prose-code:text-blue-300">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    )}

                    {/* Generated Image Output */}
                    {msg.generatedImageUrl && (
                      <div className="bg-[#141414] border border-white/10 rounded-2xl p-3 space-y-2.5">
                        <img
                          src={msg.generatedImageUrl}
                          alt="Generated WebGPU visual"
                          className="w-full max-h-[460px] rounded-xl object-contain bg-black/40"
                        />
                        <div className="flex justify-end">
                          <a
                            href={msg.generatedImageUrl}
                            download={`astra-webgpu-image-${msg.id}.png`}
                            className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download PNG</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Generated Video Output */}
                    {msg.generatedVideoUrl && (
                      <div className="bg-[#141414] border border-white/10 rounded-2xl p-3 space-y-2.5">
                        <video
                          controls
                          playsInline
                          src={msg.generatedVideoUrl}
                          className="w-full max-h-[460px] rounded-xl bg-black"
                        />
                        <div className="flex justify-end">
                          <a
                            href={msg.generatedVideoUrl}
                            download={`astra-webgpu-video-${msg.id}.webm`}
                            className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download WebM</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Generated Audio & Lyrics Output */}
                    {(msg.generatedAudioUrl || msg.generatedLyrics) && (
                      <div className="bg-[#141414] border border-white/10 rounded-2xl p-4 space-y-3">
                        {msg.generatedAudioUrl && (
                          <div className="space-y-2">
                            <audio controls src={msg.generatedAudioUrl} className="w-full" />
                            <div className="flex justify-end">
                              <a
                                href={msg.generatedAudioUrl}
                                download={`astra-webgpu-audio-${msg.id}.wav`}
                                className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download WAV</span>
                              </a>
                            </div>
                          </div>
                        )}
                        {msg.generatedLyrics && (
                          <pre className="p-3.5 rounded-xl bg-[#0c0c0c] border border-white/[0.07] text-xs text-neutral-200 whitespace-pre-wrap leading-relaxed font-sans">
                            {msg.generatedLyrics}
                          </pre>
                        )}
                      </div>
                    )}

                    {/* Error */}
                    {msg.error && (
                      <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
                        {msg.error}
                      </div>
                    )}

                    {/* Grounding Citations */}
                    {msg.groundingSources && msg.groundingSources.length > 0 && (
                      <div className="pt-2 space-y-1.5">
                        <div className="text-xs font-medium text-neutral-400">
                          Verified Sources
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {msg.groundingSources.map((src, i) => (
                            <a
                              key={i}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#161616] border border-white/10 text-xs text-blue-300 hover:text-blue-200 hover:border-blue-500/40"
                            >
                              {src.sourceType === 'maps' ? (
                                <MapPin className="w-3 h-3 shrink-0" />
                              ) : (
                                <Globe className="w-3 h-3 shrink-0" />
                              )}
                              <span className="truncate max-w-[220px]">{src.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Message Action Bar */}
                    {!msg.compareResults && (msg.content || msg.error) && !isGenerating && (
                      <div className="flex items-center gap-1 pt-1">
                        {msg.content && (
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.content)}
                            aria-label="Copy answer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-neutral-400 hover:text-white hover:bg-white/5 transition-colors"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRegenerate(absoluteIndex)}
                          aria-label="Regenerate response"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-neutral-400 hover:text-white hover:bg-white/5 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Regenerate</span>
                        </button>
                        {msg.content && (
                          <button
                            type="button"
                            onClick={() => handleSpeakAnswer(msg)}
                            aria-label="Read answer aloud"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-neutral-400 hover:text-white hover:bg-white/5 transition-colors"
                          >
                            <Volume2
                              className={`w-3.5 h-3.5 ${
                                ttsPlayingId === msg.id ? 'text-blue-400 animate-pulse' : ''
                              }`}
                            />
                            <span>{ttsPlayingId === msg.id ? 'Speaking...' : 'Speak'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Sticky Bottom Composer */}
          <div className="px-4 pb-4 pt-2 bg-gradient-to-t from-[#090909] via-[#090909] to-transparent shrink-0">
            {composerElement}
          </div>
        </>
      )}
    </div>
  );
};
