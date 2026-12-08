import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Sparkles, Lock, AlertCircle, Cpu, Server } from 'lucide-react';
import type {
  ModelDefinition,
  ProviderCredentialStatus,
  ProviderId,
  SmartRouterGoal,
} from '../lib/types';

interface ModelSelectorProps {
  catalog: ModelDefinition[];
  selectedProvider: ProviderId;
  selectedModelId: string;
  smartRouterEnabled: boolean;
  smartRouterGoal: SmartRouterGoal;
  providerStatuses: ProviderCredentialStatus[];
  ollamaModels: string[];
  onSelectModel: (provider: ProviderId, modelId: string) => void;
  onToggleSmartRouter: (enabled: boolean, goal?: SmartRouterGoal) => void;
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  xai: 'xAI',
  deepseek: 'DeepSeek',
  ollama: 'Ollama Local',
  webgpu: 'WebGPU Free',
};

export const ModelSelector: React.FC<ModelSelectorProps> = ({
  catalog,
  selectedProvider,
  selectedModelId,
  smartRouterEnabled,
  smartRouterGoal,
  providerStatuses,
  ollamaModels,
  onSelectModel,
  onToggleSmartRouter,
}) => {
  const [open, setOpen] = useState(false);
  const [filterProvider, setFilterProvider] = useState<ProviderId | 'all'>('all');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const currentModel = catalog.find(
    (m) => m.apiModelId === selectedModelId || m.id === selectedModelId,
  );

  const buttonLabel = smartRouterEnabled
    ? `ASTRA Smart Router (${smartRouterGoal.replace('_', ' ')})`
    : currentModel?.name || selectedModelId;

  const isProviderConfigured = (p: ProviderId): boolean => {
    if (p === 'ollama') return ollamaModels.length > 0;
    if (p === 'webgpu') return true;
    return Boolean(providerStatuses.find((s) => s.provider === p)?.configured);
  };

  const filtered = catalog.filter((m) =>
    filterProvider === 'all' ? true : m.provider === filterProvider,
  );

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Select AI Model"
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-transparent hover:bg-white/5 text-neutral-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
      >
        {smartRouterEnabled && <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />}
        <span className="truncate max-w-[200px] sm:max-w-[260px]">{buttonLabel}</span>
        <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Model Selector Menu"
          className="absolute left-0 top-full mt-2 w-[340px] sm:w-[400px] max-h-[75vh] flex flex-col bg-[#191919] border border-white/10 rounded-2xl shadow-2xl z-50 overflow-hidden"
        >
          {/* Smart Router Banner */}
          <div className="p-3 border-b border-white/10 bg-[#141414]">
            <button
              type="button"
              onClick={() => {
                onToggleSmartRouter(!smartRouterEnabled, smartRouterGoal);
                if (!smartRouterEnabled) setOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition-colors ${
                smartRouterEnabled
                  ? 'bg-blue-600/20 border border-blue-500/40 text-white'
                  : 'bg-[#1f1f1f] hover:bg-[#262626] text-neutral-200'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">ASTRA Smart Router</div>
                  <div className="text-xs text-neutral-400 truncate">
                    Auto-selects fastest, coding, reasoning, or vision model
                  </div>
                </div>
              </div>
              {smartRouterEnabled && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
            </button>

            {smartRouterEnabled && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(['auto', 'fastest', 'cost_efficient', 'coding', 'reasoning', 'vision'] as SmartRouterGoal[]).map(
                  (goal) => (
                    <button
                      key={goal}
                      type="button"
                      onClick={() => {
                        onToggleSmartRouter(true, goal);
                        setOpen(false);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        smartRouterGoal === goal
                          ? 'bg-blue-600 text-white'
                          : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                      }`}
                    >
                      {goal.replace('_', ' ')}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>

          {/* Provider Filter Bar */}
          <div className="flex items-center gap-1 px-3 py-2 border-b border-white/10 overflow-x-auto">
            {(['all', 'webgpu', 'gemini', 'openai', 'anthropic', 'xai', 'deepseek', 'ollama'] as const).map(
              (p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setFilterProvider(p)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    filterProvider === p
                      ? 'bg-white/15 text-white'
                      : 'text-neutral-400 hover:text-neutral-200 hover:bg-white/5'
                  }`}
                >
                  {p === 'all' ? 'All' : PROVIDER_LABELS[p]}
                </button>
              ),
            )}
          </div>

          {/* Model List */}
          <div className="overflow-y-auto p-2 space-y-1">
            {filtered.map((model) => {
              const isSelected =
                !smartRouterEnabled &&
                selectedProvider === model.provider &&
                (selectedModelId === model.apiModelId || selectedModelId === model.id);
              const isUnavailable = model.status !== 'active';
              const configured = isProviderConfigured(model.provider);

              return (
                <button
                  key={`${model.provider}:${model.id}`}
                  type="button"
                  disabled={isUnavailable}
                  onClick={() => {
                    onToggleSmartRouter(false);
                    onSelectModel(model.provider, model.apiModelId);
                    setOpen(false);
                  }}
                  className={`w-full flex items-start justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    isUnavailable
                      ? 'opacity-45 cursor-not-allowed'
                      : isSelected
                      ? 'bg-white/10 text-white'
                      : 'hover:bg-white/5 text-neutral-200'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">{model.name}</span>
                      {model.provider === 'ollama' && (
                        <Server className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      )}
                      {model.provider === 'webgpu' && (
                        <Cpu className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-xs text-neutral-400 flex items-center gap-1.5 mt-0.5 truncate">
                      <span>{PROVIDER_LABELS[model.provider]}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {model.status === 'active'
                          ? model.provider === 'webgpu'
                            ? '100% Free · On-Device'
                            : model.pricing.freeTierAvailable
                            ? 'Free Tier'
                            : configured
                            ? 'Key Ready'
                            : 'Key Required'
                          : model.status === 'coming_soon'
                          ? 'Coming Soon'
                          : model.status}
                      </span>
                      {model.capabilities.thinking && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Thinking</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 mt-0.5">
                    {isUnavailable ? (
                      <Lock className="w-3.5 h-3.5 text-neutral-500" />
                    ) : !configured && model.provider !== 'gemini' ? (
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                    ) : isSelected ? (
                      <Check className="w-4 h-4 text-blue-400" />
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
