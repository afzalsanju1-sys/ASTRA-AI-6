import type {
  AccessMode,
  ModelDefinition,
  ProviderId,
  SmartRouterGoal,
} from '../types';
import { isModelCallable } from './catalog';

export interface RouterContext {
  prompt: string;
  hasImages: boolean;
  goal: SmartRouterGoal;
  accessMode: AccessMode;
  allowPaidFallback: boolean;
  configuredCloudProviders: ProviderId[];
  ollamaConnected: boolean;
  ollamaModels: string[];
  catalog: ModelDefinition[];
}

export interface RouterDecision {
  provider: ProviderId;
  modelId: string;
  modelName: string;
  reason: string;
  isPaid: boolean;
  fallbackChain: Array<{ provider: ProviderId; modelId: string; isPaid: boolean }>;
}

const CODING_REGEX =
  /\b(code|typescript|javascript|python|rust|react|next\.js|sql|debug|refactor|bug|stacktrace|function|api|regex|dockerfile|kubernetes)\b/i;
const REASONING_REGEX =
  /\b(prove|theorem|math|architecture|compare|tradeoff|trade-off|analyze|root cause|security|audit|strategy|complex|derive)\b/i;

export function inferSmartRouterGoal(prompt: string, hasImages: boolean): Exclude<SmartRouterGoal, 'auto'> {
  if (hasImages) return 'vision';
  if (CODING_REGEX.test(prompt)) return 'coding';
  if (REASONING_REGEX.test(prompt)) return 'reasoning';
  if (prompt.trim().length < 80) return 'fastest';
  return 'cost_efficient';
}

export function routeModel(ctx: RouterContext): RouterDecision {
  const effectiveGoal =
    ctx.goal === 'auto' ? inferSmartRouterGoal(ctx.prompt, ctx.hasImages) : ctx.goal;

  const activeModels = ctx.catalog.filter((m) => isModelCallable(m));

  const isEligible = (m: ModelDefinition): boolean => {
    if (ctx.hasImages && !m.capabilities.vision) return false;

    if (ctx.accessMode === 'free_local') {
      return (m.provider === 'ollama' && ctx.ollamaConnected) || m.provider === 'webgpu';
    }

    if (m.provider === 'ollama') {
      return ctx.ollamaConnected && (ctx.ollamaModels.length === 0 || ctx.ollamaModels.includes(m.apiModelId));
    }

    if (m.provider === 'webgpu') {
      return false; // In cloud modes, WebGPU is selected explicitly via ModelSelector
    }

    const isConfigured = ctx.configuredCloudProviders.includes(m.provider);
    if (!isConfigured) return false;

    if (ctx.accessMode === 'free_cloud') {
      return m.pricing.freeTierAvailable;
    }

    // personal_key mode allows both free-tier and configured paid models
    return true;
  };

  const candidates = activeModels.filter(isEligible);

  const scoreModel = (m: ModelDefinition): number => {
    let score = 0;
    const id = m.apiModelId.toLowerCase();

    if (effectiveGoal === 'fastest') {
      if (id.includes('flash-lite')) score += 100;
      else if (id.includes('haiku') || id.includes('mini')) score += 85;
      else if (id.includes('hydrogen')) score += 80;
      else if (id.includes('chat')) score += 70;
      score -= m.pricing.outputPerMillionUsd * 2;
    } else if (effectiveGoal === 'cost_efficient') {
      if (m.pricing.freeTierAvailable) score += 90;
      score += Math.max(0, 50 - m.pricing.outputPerMillionUsd * 5);
      if (id.includes('hydrogen') || id.includes('deepseek-chat') || id.includes('mini')) score += 25;
    } else if (effectiveGoal === 'coding') {
      if (id.includes('claude-sonnet-4') || id.includes('claude-opus-4')) score += 95;
      if (id.includes('gpt-4.1') || id.includes('gpt-5')) score += 90;
      if (id.includes('gemini-4-neon')) score += 88;
      if (id.includes('qwen2.5-coder')) score += 82;
      if (id.includes('gemini-4-hydrogen')) score += 75;
    } else if (effectiveGoal === 'reasoning') {
      if (m.capabilities.thinking) score += 40;
      if (id.includes('gemini-4-carbon') || id.includes('gemini-4-neon')) score += 85;
      if (id.includes('deepseek-reasoner') || id.includes('o4-mini') || id.includes('gpt-5')) score += 82;
      if (id.includes('claude-opus-4') || id.includes('grok-4')) score += 80;
      if (id.includes('gemini-4-hydrogen')) score += 65;
    } else if (effectiveGoal === 'vision') {
      if (m.capabilities.vision) score += 60;
      if (id.includes('gemini-4-neon') || id.includes('gemini-4-hydrogen')) score += 40;
      if (id.includes('gpt-4.1') || id.includes('claude-sonnet-4')) score += 35;
    }

    if (m.pricing.freeTierAvailable && ctx.accessMode === 'free_cloud') {
      score += 20;
    }
    return score;
  };

  const sorted = [...candidates].sort((a, b) => scoreModel(b) - scoreModel(a));

  if (sorted.length === 0) {
    // Graceful deterministic fallback to Gemini 4 Hydrogen if configured, or first active local/cloud
    const defaultGemini = activeModels.find((m) => m.apiModelId === 'gemini-4-hydrogen');
    const fallbackModel = defaultGemini ?? activeModels[0];
    return {
      provider: fallbackModel.provider,
      modelId: fallbackModel.apiModelId,
      modelName: fallbackModel.name,
      reason: `No ${ctx.accessMode.replace('_', ' ')} candidate matched all filters; routed to ${fallbackModel.name}.`,
      isPaid: !fallbackModel.pricing.freeTierAvailable,
      fallbackChain: [],
    };
  }

  const chosen = sorted[0];
  const fallbackChain = sorted
    .slice(1, 4)
    .filter((m) => ctx.allowPaidFallback || m.pricing.freeTierAvailable)
    .map((m) => ({
      provider: m.provider,
      modelId: m.apiModelId,
      isPaid: !m.pricing.freeTierAvailable,
    }));

  return {
    provider: chosen.provider,
    modelId: chosen.apiModelId,
    modelName: chosen.name,
    reason: `Selected ${chosen.name} for "${effectiveGoal}" (${ctx.accessMode.replace('_', ' ')}).`,
    isPaid: !chosen.pricing.freeTierAvailable,
    fallbackChain,
  };
}
