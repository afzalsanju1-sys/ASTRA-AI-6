import React, { useEffect, useRef, useState } from 'react';
import { Brain, SlidersHorizontal, Check, Info, ChevronDown } from 'lucide-react';
import type {
  ModelDefinition,
  ReasoningTier,
  ResponseLengthOption,
  ThinkingConfig,
  ThinkingLevelOption,
} from '../lib/types';
import {
  buildReasoningProfileInstruction,
  mapReasoningEffortToThinkingLevel,
  mapThinkingToProviderParams,
} from '../lib/providers/thinking';

interface ThinkingMenuProps {
  config: ThinkingConfig;
  activeModel?: ModelDefinition;
  onChange: (next: ThinkingConfig) => void;
}

const TIERS: Array<{ value: ReasoningTier; label: string; description: string }> = [
  { value: 'mid', label: 'Mid', description: 'Prioritaskan kecepatan dan jawaban langsung.' },
  { value: 'medium', label: 'Medium', description: 'Seimbang untuk penggunaan sehari-hari.' },
  { value: 'high', label: 'High', description: 'Analisis lebih dalam dan pemecahan masalah.' },
  { value: 'ultra', label: 'Ultra', description: 'Tugas kompleks, banyak langkah, dan edge case.' },
  { value: 'extreme', label: 'Extreme', description: 'Strategi paling menyeluruh yang didukung model.' },
];

function legacyLevelToTier(level: ThinkingLevelOption): ReasoningTier {
  switch (level) {
    case 'standard': return 'mid';
    case 'deep': return 'medium';
    case 'advanced': return 'high';
    case 'maximum': return 'ultra';
    default: return 'medium';
  }
}

const PROVIDER_EFFORT_NOTE =
  'Provider dapat membatasi tingkat maksimum. Ultra dan Extreme akan dipetakan ke level tertinggi yang benar-benar didukung model.';

export const ThinkingMenu: React.FC<ThinkingMenuProps> = ({ config, activeModel, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const profile = config.reasoningProfile ?? 'medium';
  const effort = config.reasoningEffort ?? legacyLevelToTier(config.level);
  const mappedPreview = activeModel ? mapThinkingToProviderParams(activeModel, {
    ...config,
    level: mapReasoningEffortToThinkingLevel(effort),
    reasoningProfile: profile,
    reasoningEffort: effort,
  }) : null;

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Configure reasoning profile and effort"
        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
          open || effort !== 'medium' || profile !== 'medium'
            ? 'bg-blue-600/20 border-blue-500/40 text-blue-200 hover:bg-blue-600/30'
            : 'bg-[#222222] border-white/10 text-neutral-300 hover:bg-[#2a2a2a]'
        }`}
      >
        <Brain className="w-3.5 h-3.5 text-blue-400" />
        <span>Berpikir · {effort[0].toUpperCase() + effort.slice(1)}</span>
        <ChevronDown className="w-3 h-3 text-neutral-400" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Reasoning configuration"
          className="absolute right-0 bottom-full mb-2 w-[min(390px,calc(100vw-24px))] bg-[#191919] border border-white/10 rounded-2xl shadow-2xl p-4 z-50 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-blue-400" />
              <span className="text-sm font-semibold text-white">Reasoning Settings</span>
            </div>
            <span className="text-[11px] text-neutral-400 truncate">{activeModel?.name ?? 'Default model'}</span>
          </div>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-200">Reasoning Profile</span>
              <span className="text-[10px] uppercase tracking-wide text-blue-300">Response strategy</span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {TIERS.map((tier) => (
                <button
                  key={tier.value}
                  type="button"
                  aria-pressed={profile === tier.value}
                  onClick={() => onChange({ ...config, reasoningProfile: tier.value, reasoningEffort: effort, level: mapReasoningEffortToThinkingLevel(effort) })}
                  className={`rounded-lg px-1 py-2 text-[10px] sm:text-[11px] font-medium transition-colors ${
                    profile === tier.value
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/[0.05] text-neutral-300 hover:bg-white/10'
                  }`}
                >
                  {tier.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-400">
              {TIERS.find((tier) => tier.value === profile)?.description}
            </p>
          </section>

          <section className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-200">Reasoning Effort</span>
              <span className="text-[10px] uppercase tracking-wide text-blue-300">Provider budget</span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {TIERS.map((tier) => (
                <button
                  key={tier.value}
                  type="button"
                  aria-pressed={effort === tier.value}
                  onClick={() => onChange({
                    ...config,
                    reasoningEffort: tier.value,
                    level: mapReasoningEffortToThinkingLevel(tier.value),
                  })}
                  className={`rounded-lg px-1 py-2 text-[10px] sm:text-[11px] font-medium transition-colors ${
                    effort === tier.value
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/[0.05] text-neutral-300 hover:bg-white/10'
                  }`}
                >
                  {tier.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-400">{PROVIDER_EFFORT_NOTE}</p>
          </section>

          <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3">
            <div>
              <label htmlFor="reasoning-length" className="block text-[11px] text-neutral-400 mb-1">
                Response Length
              </label>
              <select
                id="reasoning-length"
                value={config.responseLength}
                onChange={(event) => onChange({ ...config, responseLength: event.target.value as ResponseLengthOption })}
                className="w-full bg-[#111111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-100"
              >
                <option value="concise">Concise</option>
                <option value="balanced">Balanced</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>
            <div>
              <label htmlFor="reasoning-max-tokens" className="block text-[11px] text-neutral-400 mb-1">
                Max Output Tokens
              </label>
              <input
                id="reasoning-max-tokens"
                type="number"
                min={256}
                max={activeModel?.capabilities.maxOutputTokens ?? 65536}
                step={256}
                value={config.maxOutputTokens ?? 4096}
                onChange={(event) => onChange({
                  ...config,
                  maxOutputTokens: Math.max(256, Number.parseInt(event.target.value, 10) || 4096),
                })}
                className="w-full bg-[#111111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-100 tabular-nums"
              />
            </div>
          </div>

          {mappedPreview && (
            <div className="rounded-xl bg-[#111111] border border-white/10 p-2.5 text-[11px] text-neutral-400 space-y-1">
              <div className="flex items-center gap-1.5 text-neutral-300 font-medium">
                <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>Provider Mapping Preview</span>
              </div>
              <div className="font-mono text-[10px] text-neutral-300 break-all">
                {Object.keys(mappedPreview.appliedParams).length > 0
                  ? JSON.stringify(mappedPreview.appliedParams)
                  : 'Provider default / automatic calibration'}
              </div>
              {mappedPreview.omittedParams.length > 0 && (
                <div className="text-amber-300">
                  Unsupported by this model: {mappedPreview.omittedParams.join(', ')}
                </div>
              )}
              {mappedPreview.notes.map((note, index) => (
                <div key={index}>{note}</div>
              ))}
              <div className="pt-1 text-[10px] text-neutral-500">
                {buildReasoningProfileInstruction(profile)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
