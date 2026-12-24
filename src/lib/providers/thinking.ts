import type {
  MappedProviderParams,
  ModelDefinition,
  ResponseLengthOption,
  ThinkingConfig,
  ThinkingLevelOption,
  ReasoningTier,
} from '../types';

const REASONING_EFFORT_TO_PROVIDER_LEVEL: Record<ReasoningTier, ThinkingLevelOption> = {
  mid: 'standard',
  medium: 'deep',
  high: 'advanced',
  ultra: 'maximum',
  extreme: 'maximum',
};

/** Map the five UI effort tiers to the closest supported provider level. */
export function mapReasoningEffortToThinkingLevel(effort: ReasoningTier): ThinkingLevelOption {
  return REASONING_EFFORT_TO_PROVIDER_LEVEL[effort];
}

/** Profile guides answer style; effort separately controls provider compute parameters. */
export function buildReasoningProfileInstruction(profile: ReasoningTier): string {
  const instructions: Record<ReasoningTier, string> = {
    mid: 'Prioritize speed and direct answers. Avoid unnecessary elaboration; state uncertainty briefly.',
    medium: 'Use balanced analysis, clear structure, and enough explanation to make the answer useful.',
    high: 'Analyze assumptions, compare relevant alternatives, and explain important trade-offs before concluding.',
    ultra: 'For complex tasks, break the problem into clear stages, check edge cases, and validate the result before answering.',
    extreme: 'Use the most thorough response strategy appropriate to the task, examine edge cases, and clearly distinguish verified facts from assumptions. Do not add unnecessary verbosity to simple tasks.',
  };
  return instructions[profile];
}

export function buildLengthInstruction(length: ResponseLengthOption): string {
  switch (length) {
    case 'concise':
      return 'Keep your response concise, direct, and under 180 words unless code requires more detail.';
    case 'detailed':
      return 'Provide a thorough, structured, and comprehensive response covering edge cases and examples.';
    default:
      return 'Provide a clear, well-balanced response.';
  }
}

/**
 * Maps ASTRA AI 6 ThinkingConfig into official provider parameters.
 * Strictly avoids sending unsupported parameters or fabricating reasoning claims.
 */
export function mapThinkingToProviderParams(
  model: ModelDefinition,
  config: ThinkingConfig,
): MappedProviderParams {
  const appliedParams: Record<string, unknown> = {};
  const omittedParams: string[] = [];
  const notes: string[] = [];

  const level: ThinkingLevelOption = config.reasoningEffort
    ? mapReasoningEffortToThinkingLevel(config.reasoningEffort)
    : (config.level ?? 'auto');
  const provider = model.provider;

  if (provider === 'gemini') {
    const id = model.apiModelId;
    const isGemini4Core =
      id === 'gemini-4-hydrogen' ||
      id === 'gemini-4-neon' ||
      id === 'gemini-4-carbon' ||
      id === 'gemini-4-argon';
    const supportsXhigh = id === 'gemini-4-hydrogen' || id === 'gemini-4-neon';
    const isFlashLite = id === 'gemini-3.1-flash-lite';

    if (level !== 'auto') {
      if (isGemini4Core) {
        if (level === 'standard') {
          appliedParams.thinkingLevel = 'LOW';
        } else if (level === 'deep') {
          appliedParams.thinkingLevel = 'MEDIUM';
        } else if (level === 'advanced') {
          appliedParams.thinkingLevel = 'HIGH';
        } else if (level === 'maximum') {
          appliedParams.thinkingLevel = supportsXhigh ? 'XHIGH' : 'HIGH';
          if (!supportsXhigh) {
            notes.push(`${id} caps thinkingLevel at HIGH (XHIGH is exclusive to Hydrogen/Neon).`);
          }
        }
      } else if (isFlashLite) {
        const map: Record<ThinkingLevelOption, string> = {
          auto: 'MINIMAL',
          standard: 'MINIMAL',
          deep: 'LOW',
          advanced: 'MEDIUM',
          maximum: 'HIGH',
        };
        appliedParams.thinkingLevel = map[level];
      } else if (id.includes('gemini-3')) {
        const map: Record<ThinkingLevelOption, string> = {
          auto: 'MEDIUM',
          standard: 'LOW',
          deep: 'MEDIUM',
          advanced: 'HIGH',
          maximum: 'HIGH',
        };
        appliedParams.thinkingLevel = map[level];
      }
    } else {
      notes.push('Auto Thinking lets Gemini dynamically calibrate reasoning depth.');
    }

    if (config.temperature !== undefined) {
      if (model.capabilities.supportsTemperature) {
        appliedParams.temperature = config.temperature;
      } else {
        omittedParams.push('temperature');
        notes.push(`Gemini 4 models (${id}) omit deprecated sampling parameters (temperature).`);
      }
    }

    if (config.maxOutputTokens !== undefined) {
      if (model.capabilities.supportsMaxOutputTokens) {
        appliedParams.maxOutputTokens = Math.min(
          config.maxOutputTokens,
          model.capabilities.maxOutputTokens,
        );
      } else {
        omittedParams.push('maxOutputTokens');
        notes.push('Response size is guided via systemInstruction instead of maxOutputTokens on Gemini 4.');
      }
    }

    return {
      provider,
      modelId: id,
      appliedParams,
      omittedParams,
      notes,
      thinkingSupported: model.capabilities.thinking,
    };
  }

  if (provider === 'openai') {
    const id = model.apiModelId;
    if (model.capabilities.thinking) {
      if (level !== 'auto') {
        const effortMap: Record<Exclude<ThinkingLevelOption, 'auto'>, 'low' | 'medium' | 'high'> = {
          standard: 'low',
          deep: 'medium',
          advanced: 'high',
          maximum: 'high',
        };
        appliedParams.reasoning_effort = effortMap[level];
      }
    } else if (level !== 'auto' && level !== 'standard') {
      omittedParams.push('reasoning_effort');
      notes.push(`${id} does not support OpenAI reasoning_effort; running standard completion.`);
    }

    if (config.temperature !== undefined) {
      if (model.capabilities.supportsTemperature) {
        appliedParams.temperature = config.temperature;
      } else {
        omittedParams.push('temperature');
        notes.push(`Reasoning model ${id} ignores temperature.`);
      }
    }

    if (config.maxOutputTokens !== undefined) {
      appliedParams.max_completion_tokens = Math.min(
        config.maxOutputTokens,
        model.capabilities.maxOutputTokens,
      );
    }

    return {
      provider,
      modelId: id,
      appliedParams,
      omittedParams,
      notes,
      thinkingSupported: model.capabilities.thinking,
    };
  }

  if (provider === 'anthropic') {
    const id = model.apiModelId;
    const budgetMap: Record<Exclude<ThinkingLevelOption, 'auto' | 'standard'>, number> = {
      deep: 4096,
      advanced: 10000,
      maximum: 16384,
    };

    if (model.capabilities.thinking && (level === 'deep' || level === 'advanced' || level === 'maximum')) {
      const budget = budgetMap[level];
      appliedParams.thinking = { type: 'enabled', budget_tokens: budget };
      if (config.temperature !== undefined) {
        omittedParams.push('temperature');
        notes.push('Anthropic disables custom temperature when extended thinking is enabled.');
      }
      const baseMax = config.maxOutputTokens ?? 4096;
      appliedParams.max_tokens = Math.min(
        Math.max(baseMax, budget + 2048),
        model.capabilities.maxOutputTokens,
      );
    } else {
      if (!model.capabilities.thinking && level !== 'auto' && level !== 'standard') {
        omittedParams.push('thinking');
        notes.push(`${id} does not support extended thinking.`);
      }
      if (config.temperature !== undefined) {
        appliedParams.temperature = config.temperature;
      }
      appliedParams.max_tokens = Math.min(
        config.maxOutputTokens ?? 4096,
        model.capabilities.maxOutputTokens,
      );
    }

    return {
      provider,
      modelId: id,
      appliedParams,
      omittedParams,
      notes,
      thinkingSupported: model.capabilities.thinking,
    };
  }

  if (provider === 'xai') {
    const id = model.apiModelId;
    if (model.capabilities.thinking && level !== 'auto') {
      appliedParams.reasoning_effort = level === 'standard' ? 'low' : 'high';
    } else if (!model.capabilities.thinking && level !== 'auto' && level !== 'standard') {
      omittedParams.push('reasoning_effort');
      notes.push(`${id} does not expose reasoning_effort.`);
    }
    if (config.temperature !== undefined) {
      appliedParams.temperature = config.temperature;
    }
    if (config.maxOutputTokens !== undefined) {
      appliedParams.max_tokens = Math.min(
        config.maxOutputTokens,
        model.capabilities.maxOutputTokens,
      );
    }
    return {
      provider,
      modelId: id,
      appliedParams,
      omittedParams,
      notes,
      thinkingSupported: model.capabilities.thinking,
    };
  }

  if (provider === 'deepseek') {
    const id = model.apiModelId;
    if (!model.capabilities.thinking && level !== 'auto' && level !== 'standard') {
      omittedParams.push('thinking');
      notes.push(`${id} runs standard generation; switch to deepseek-reasoner for native Thinking Mode.`);
    }
    if (config.temperature !== undefined) {
      if (model.capabilities.supportsTemperature) {
        appliedParams.temperature = config.temperature;
      } else {
        omittedParams.push('temperature');
        notes.push('deepseek-reasoner ignores temperature.');
      }
    }
    if (config.maxOutputTokens !== undefined) {
      appliedParams.max_tokens = Math.min(
        config.maxOutputTokens,
        model.capabilities.maxOutputTokens,
      );
    }
    return {
      provider,
      modelId: id,
      appliedParams,
      omittedParams,
      notes,
      thinkingSupported: model.capabilities.thinking,
    };
  }

  // Ollama / WebGPU local fallback
  const options: Record<string, unknown> = {};
  if (config.temperature !== undefined) options.temperature = config.temperature;
  if (config.contextWindow !== undefined) options.num_ctx = config.contextWindow;
  if (config.maxOutputTokens !== undefined) options.num_predict = config.maxOutputTokens;
  if (Object.keys(options).length > 0) appliedParams.options = options;

  if (model.capabilities.thinking && level !== 'standard') {
    appliedParams.think = true;
  } else if (!model.capabilities.thinking && level !== 'auto' && level !== 'standard') {
    omittedParams.push('think');
    notes.push(`${model.name} does not expose native thinking tokens.`);
  }

  return {
    provider,
    modelId: model.apiModelId,
    appliedParams,
    omittedParams,
    notes,
    thinkingSupported: model.capabilities.thinking,
  };
}
