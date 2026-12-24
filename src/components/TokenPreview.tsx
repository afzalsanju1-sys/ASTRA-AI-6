import React, { useMemo, useState } from 'react';
import type { ChatAttachment, ChatMessage, ModelDefinition, ThinkingConfig } from '../lib/types';

interface TokenPreviewProps {
  draft: string;
  history: ChatMessage[];
  attachments: ChatAttachment[];
  model?: ModelDefinition;
  config: ThinkingConfig;
}

function estimateTextTokens(value: string): number {
  if (!value) return 0;
  // Broad multilingual heuristic; provider-reported usage remains authoritative.
  return Math.ceil(Array.from(value).length / 4);
}

function formatTokens(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
}

export const TokenPreview: React.FC<TokenPreviewProps> = ({
  draft,
  history,
  attachments,
  model,
  config,
}) => {
  const [expanded, setExpanded] = useState(false);

  const estimate = useMemo(() => {
    const historyText = history
      .filter((message) => message.role !== 'system')
      .map((message) => message.content)
      .join('\n');
    const historyTokens = estimateTextTokens(historyText);
    const inputTokens = estimateTextTokens(draft);
    const attachmentTokens = attachments.reduce(
      (total, attachment) => total + estimateTextTokens(attachment.textContent ?? ''),
      0,
    );
    const visualAttachments = attachments.filter((attachment) =>
      ['image', 'audio', 'video'].includes(attachment.kind),
    ).length;
    const outputBudget = Math.max(
      0,
      Math.min(
        config.maxOutputTokens ?? 2048,
        model?.capabilities.maxOutputTokens ?? config.maxOutputTokens ?? 2048,
      ),
    );
    const promptTokens = inputTokens + historyTokens + attachmentTokens;
    const totalTokens = promptTokens + outputBudget;
    const contextWindow = model?.capabilities.contextWindow ?? 0;
    const contextPercent = contextWindow > 0
      ? Math.min(100, (totalTokens / contextWindow) * 100)
      : null;

    const isLocal = model?.provider === 'ollama' || model?.provider === 'webgpu';
    const hasCatalogPrice = Boolean(model) && (
      (model?.pricing.inputPerMillionUsd ?? 0) > 0 ||
      (model?.pricing.outputPerMillionUsd ?? 0) > 0
    );
    const estimatedCostUsd = isLocal
      ? 0
      : hasCatalogPrice && model
        ? (promptTokens * model.pricing.inputPerMillionUsd +
            outputBudget * model.pricing.outputPerMillionUsd) / 1_000_000
        : null;

    return {
      historyTokens,
      inputTokens,
      attachmentTokens,
      visualAttachments,
      outputBudget,
      promptTokens,
      totalTokens,
      contextWindow,
      contextPercent,
      estimatedCostUsd,
      isLocal,
    };
  }, [draft, history, attachments, model, config.maxOutputTokens]);

  return (
    <div className="mt-2 px-1">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="w-full flex items-center justify-between gap-2 text-[11px] text-neutral-500 hover:text-neutral-300 transition-colors"
      >
        <span className="truncate">
          Token Preview · ≈ {formatTokens(estimate.totalTokens)} tokens
          {estimate.contextPercent !== null ? ` · Context ${estimate.contextPercent.toFixed(1)}%` : ''}
        </span>
        <span className="shrink-0">{expanded ? 'Hide details' : 'Details'}</span>
      </button>

      {expanded && (
        <div className="mt-2 rounded-xl border border-white/10 bg-[#111111] p-3 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Metric label="Prompt" value={formatTokens(estimate.inputTokens)} />
            <Metric label="History" value={formatTokens(estimate.historyTokens)} />
            <Metric label="Text attachments" value={formatTokens(estimate.attachmentTokens)} />
            <Metric label="Output budget" value={formatTokens(estimate.outputBudget)} />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-2 text-xs">
            <span className="text-neutral-400">Estimated total</span>
            <strong className="text-neutral-100 tabular-nums">≈ {formatTokens(estimate.totalTokens)} tokens</strong>
          </div>
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-neutral-400">Estimated cost (catalog rate)</span>
            <strong className="text-neutral-100 tabular-nums">
              {estimate.estimatedCostUsd === null
                ? 'Pricing unavailable'
                : estimate.isLocal
                  ? '$0.00 · local'
                  : `$${estimate.estimatedCostUsd.toFixed(6)}`}
            </strong>
          </div>
          {estimate.visualAttachments > 0 && (
            <p className="text-[10px] text-neutral-500">
              {estimate.visualAttachments} visual/audio attachment(s) are excluded from the text-token estimate; provider billing may count them separately.
            </p>
          )}
          {estimate.contextPercent !== null && (
            <div className="space-y-1">
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full ${estimate.contextPercent >= 90 ? 'bg-red-500' : estimate.contextPercent >= 70 ? 'bg-amber-400' : 'bg-blue-500'}`}
                  style={{ width: `${estimate.contextPercent}%` }}
                />
              </div>
              <p className="text-[10px] text-neutral-500">
                Context window: {formatTokens(estimate.contextWindow)} tokens. Rough character-based estimate (~4 characters/token); actual provider usage is shown after generation.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const Metric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-lg bg-white/[0.04] p-2 min-w-0">
    <div className="text-[10px] text-neutral-500">{label}</div>
    <div className="text-xs font-semibold text-neutral-100 tabular-nums mt-0.5">{value}</div>
  </div>
);
