import React, { useMemo, useState } from 'react';
import { Search, Sparkles, Lock, CheckCircle2, ArrowRight, RefreshCw } from 'lucide-react';
import type { ModelDefinition, ModelStatus, ProviderId } from '../lib/types';

interface ModelsExplorerViewProps {
  catalog: ModelDefinition[];
  onUseModelInChat: (provider: ProviderId, modelId: string) => void;
  onRefreshModels: () => Promise<void>;
}

const STATUS_LABELS: Record<ModelStatus, string> = {
  active: 'Active',
  unavailable: 'Unavailable',
  deprecated: 'Deprecated',
  coming_soon: 'Coming Soon',
};

export const ModelsExplorerView: React.FC<ModelsExplorerViewProps> = ({
  catalog,
  onUseModelInChat,
  onRefreshModels,
}) => {
  const [query, setQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState<ProviderId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ModelStatus | 'all'>('all');
  const [refreshing, setRefreshing] = useState(false);

  const filtered = useMemo(() => {
    return catalog.filter((m) => {
      if (providerFilter !== 'all' && m.provider !== providerFilter) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.apiModelId.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [catalog, providerFilter, statusFilter, query]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshModels();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#090909] p-6 sm:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">AI Model Explorer</h1>
            <p className="text-sm text-neutral-400 mt-1">
              Unified catalog across OpenAI, Google Gemini, Anthropic, xAI, DeepSeek, and Ollama.
              Reserved models remain disabled until live API discovery confirms availability.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#181818] border border-white/10 hover:bg-[#222222] text-xs font-medium text-neutral-200 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Sync Catalog</span>
          </button>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models by name, API ID, or capability..."
              className="w-full bg-[#141414] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-white/25"
            />
          </div>

          <select
            aria-label="Filter by provider"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value as ProviderId | 'all')}
            className="bg-[#141414] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-neutral-200"
          >
            <option value="all">All Providers</option>
            <option value="webgpu">WebGPU Free (Local)</option>
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="xai">xAI</option>
            <option value="deepseek">DeepSeek</option>
            <option value="ollama">Ollama Local</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ModelStatus | 'all')}
            className="bg-[#141414] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-neutral-200"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="coming_soon">Coming Soon</option>
            <option value="unavailable">Unavailable</option>
            <option value="deprecated">Deprecated</option>
          </select>
        </div>

        {/* Models Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((model) => {
            const disabled = model.status !== 'active';
            return (
              <div
                key={`${model.provider}:${model.id}`}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 bg-[#131313] ${
                  disabled ? 'border-white/5 opacity-65' : 'border-white/10'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-neutral-400">
                        {model.provider.toUpperCase()} · {model.series}
                      </div>
                      <h2 className="text-base font-semibold text-white mt-0.5">{model.name}</h2>
                    </div>
                    <span
                      className={`text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                        model.status === 'active'
                          ? 'text-emerald-400'
                          : model.status === 'coming_soon'
                          ? 'text-amber-400'
                          : 'text-neutral-500'
                      }`}
                    >
                      {model.status === 'active' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Lock className="w-3.5 h-3.5" />
                      )}
                      {STATUS_LABELS[model.status]}
                    </span>
                  </div>

                  <div className="font-mono text-[11px] text-neutral-400 truncate">
                    ID: {model.apiModelId}
                  </div>

                  <p className="text-xs text-neutral-300 leading-relaxed">{model.description}</p>

                  <div className="text-[11px] text-neutral-400 flex flex-wrap gap-x-2 gap-y-1 pt-1 tabular-nums">
                    <span>Context: {(model.capabilities.contextWindow / 1000).toFixed(0)}K</span>
                    <span aria-hidden="true">·</span>
                    <span>{model.capabilities.thinking ? 'Thinking Supported' : 'Standard'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{model.capabilities.vision ? 'Vision' : 'Text'}</span>
                    {model.pricing.freeTierAvailable && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-blue-400">Free Tier</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between">
                  <div className="text-xs font-mono text-neutral-400 tabular-nums">
                    {model.pricing.inputPerMillionUsd > 0
                      ? `$${model.pricing.inputPerMillionUsd}/1M in`
                      : model.pricing.freeTierAvailable
                      ? '$0.00 Free'
                      : 'Reserved'}
                  </div>

                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onUseModelInChat(model.provider, model.apiModelId)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      disabled
                        ? 'bg-white/5 text-neutral-500 cursor-not-allowed'
                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{disabled ? STATUS_LABELS[model.status] : 'Use in Chat'}</span>
                    {!disabled && <ArrowRight className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
