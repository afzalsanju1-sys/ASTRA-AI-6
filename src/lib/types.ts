export type ProviderId =
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'xai'
  | 'deepseek'
  | 'ollama'
  | 'webgpu';

export type CloudProviderId = 'openai' | 'gemini' | 'anthropic' | 'xai' | 'deepseek';

export type ModelStatus = 'active' | 'unavailable' | 'deprecated' | 'coming_soon';

export type AccessMode = 'free_local' | 'free_cloud' | 'personal_key';

export type ThinkingLevelOption =
  | 'auto'
  | 'standard'
  | 'deep'
  | 'advanced'
  | 'maximum';

export type ReasoningTier = 'mid' | 'medium' | 'high' | 'ultra' | 'extreme';

export type ResponseLengthOption = 'concise' | 'balanced' | 'detailed';

export type SmartRouterGoal =
  | 'auto'
  | 'fastest'
  | 'cost_efficient'
  | 'coding'
  | 'reasoning'
  | 'vision';

export type ModelModality = 'text' | 'vision' | 'audio' | 'image' | 'video' | 'music';

export interface ModelCapabilities {
  streaming: boolean;
  thinking: boolean;
  vision: boolean;
  tools: boolean;
  searchGrounding?: boolean;
  mapsGrounding?: boolean;
  supportsTemperature: boolean;
  supportsMaxOutputTokens: boolean;
  contextWindow: number;
  maxOutputTokens: number;
}

export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  freeTierAvailable: boolean;
  freeTierNote?: string;
}

export interface ModelDefinition {
  id: string;
  apiModelId: string;
  name: string;
  provider: ProviderId;
  series: string;
  status: ModelStatus;
  description: string;
  modalities: ModelModality[];
  capabilities: ModelCapabilities;
  pricing: ModelPricing;
  discoveredFromApi?: boolean;
  statusNote?: string;
}

export interface ThinkingConfig {
  level: ThinkingLevelOption;
  /** User-facing reasoning profile; shapes response strategy independently of provider effort. */
  reasoningProfile?: ReasoningTier;
  /** Requested compute/reasoning effort; mapped to the selected provider's supported levels. */
  reasoningEffort?: ReasoningTier;
  responseLength: ResponseLengthOption;
  temperature?: number;
  contextWindow?: number;
  maxOutputTokens?: number;
  streaming: boolean;
}

export interface MappedProviderParams {
  provider: ProviderId;
  modelId: string;
  appliedParams: Record<string, unknown>;
  omittedParams: string[];
  notes: string[];
  thinkingSupported: boolean;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl?: string;
  textContent?: string;
  kind: 'image' | 'document' | 'code' | 'audio' | 'video';
}

export interface GroundingSource {
  title: string;
  uri: string;
  sourceType: 'web' | 'maps';
  snippet?: string;
}

export type GpuPerformanceMode = 'fast' | 'balanced' | 'deep_thinking';

export type GpuInferenceBackend =
  | 'webgpu-mlc-worker'
  | 'webgpu-onnx-worker'
  | 'wasm-onnx-worker'
  | 'ollama-local'
  | 'cloud-failover-sse';

export interface InferenceTelemetry {
  backend: GpuInferenceBackend;
  backendLabel: string;
  gpuAccelerated: boolean;
  quantization?: string;
  ttftMs?: number;
  tokensPerSec?: number;
  performanceMode?: GpuPerformanceMode;
  failoverFrom?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  provider?: ProviderId;
  modelId?: string;
  modelName?: string;
  thinkingLevel?: ThinkingLevelOption;
  thinkingSummary?: string;
  attachments?: ChatAttachment[];
  groundingSources?: GroundingSource[];
  latencyMs?: number;
  inferenceMeta?: InferenceTelemetry;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  error?: string;
  generatedImageUrl?: string;
  generatedVideoUrl?: string;
  generatedAudioUrl?: string;
  generatedLyrics?: string;
  compareResults?: CompareResultItem[];
}

export interface CompareResultItem {
  id: string;
  provider: ProviderId;
  modelId: string;
  modelName: string;
  content: string;
  status: 'streaming' | 'completed' | 'error';
  latencyMs?: number;
  estimatedCostUsd?: number;
  tokenCount?: number;
  error?: string;
  selectedAsBest?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  projectId?: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  provider: ProviderId;
  modelId: string;
  thinkingConfig: ThinkingConfig;
  messages: ChatMessage[];
}

export interface ProjectFolder {
  id: string;
  name: string;
  description: string;
  systemInstruction: string;
  defaultProvider: ProviderId;
  defaultModelId: string;
  createdAt: number;
  updatedAt: number;
}

export interface LibraryAsset {
  id: string;
  name: string;
  kind: 'image' | 'document' | 'code' | 'audio' | 'video';
  mimeType: string;
  size: number;
  createdAt: number;
  previewUrl?: string;
  textSnippet?: string;
  conversationId?: string;
  source: 'upload' | 'generated';
}

export interface PluginDefinition {
  id: string;
  name: string;
  category: 'built-in' | 'workspace' | 'developer' | 'creative' | 'external';
  description: string;
  authType: 'none' | 'oauth' | 'token' | 'sandbox';
  permissions: string[];
  connected: boolean;
  enabled: boolean;
  requiresConfirmationForMutations: boolean;
  statusText: string;
}

export interface ProviderCredentialStatus {
  provider: CloudProviderId;
  configured: boolean;
  source: 'server_env' | 'session_key' | 'encrypted_vault' | 'none';
  maskedKey?: string;
  sessionOnly: boolean;
  lastTestedAt?: number;
  connectionOk?: boolean;
  lastError?: string;
  discoveredCount?: number;
}

export interface UsageRecord {
  id: string;
  timestamp: number;
  runtimeSessionId?: string;
  provider: ProviderId;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  mode: AccessMode;
}

export interface StandardizedChatRequest {
  provider: CloudProviderId;
  modelId: string;
  messages: Array<{
    role: 'user' | 'assistant' | 'system';
    content: string;
    attachments?: ChatAttachment[];
  }>;
  systemInstruction?: string;
  thinkingConfig: ThinkingConfig;
  tools?: {
    webSearch?: boolean;
    mapsSearch?: boolean;
    urlContext?: boolean;
    userLocation?: { latitude: number; longitude: number };
  };
}

export interface StandardizedChatResponse {
  provider: CloudProviderId;
  modelId: string;
  content: string;
  thinkingSummary?: string;
  groundingSources?: GroundingSource[];
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  latencyMs: number;
  appliedParams: MappedProviderParams;
}

export type StandardizedStreamChunk =
  | {
      type: 'status';
      message: string;
      provider: CloudProviderId;
      modelId: string;
    }
  | {
      type: 'thinking_indicator';
      active: boolean;
      summary?: string;
    }
  | {
      type: 'delta';
      text: string;
    }
  | {
      type: 'grounding';
      sources: GroundingSource[];
    }
  | {
      type: 'usage';
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
      latencyMs: number;
    }
  | {
      type: 'done';
      appliedParams: MappedProviderParams;
    }
  | {
      type: 'error';
      error: string;
      code?: string;
      retryable?: boolean;
    };
