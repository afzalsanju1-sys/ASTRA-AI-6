import React, { useState, useRef, useEffect } from 'react';
import { Brain, SlidersHorizontal, Check, Info } from 'lucide-react';
import type {
  ModelDefinition,
  ResponseLengthOption,
  ThinkingConfig,
  ThinkingLevelOption,
} from '../lib/types';
import { mapThinkingToProviderParams } from '../lib/providers/thinking';

interface ThinkingMenuProps {
  config: ThinkingConfig;
  activeModel?: ModelDefinition;
  onChange: (next: ThinkingConfig) => void;
}

const THINKING_LEVELS: Array<{ value: ThinkingLevelOption; label: string; desc: string }> = [
  { value: 'auto', label: 'Auto Thinking', desc: 'Calibrated dynamically by the model' },
  { value: 'standard', label: 'Standard', desc: 'Low latency, minimal reasoning overhead' },
  { value: 'deep', label: 'Deep Thinking', desc: 'Balanced multi-step synthesis' },
  { value: 'advanced', label: 'Advanced Reasoning', desc: 'High reasoning depth for code & STEM' },
  { value: 'maximum', label: 'Maximum Reasoning', desc: 'Deepest official reasoning budget' },
];

export const ThinkingMenu: React.FC<ThinkingMenuProps> = ({
  config,
  activeModel,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const mappedPreview = activeModel ? mapThinkingToProviderParams(activeModel, config) : null;
  const activeLabel =
    THINKING_LEVELS.find((l) => l.value === config.level)?.label ?? 'Thinking';

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Configure Thinking Engine"
        className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
          config.level !== 'auto'
            ? 'bg-blue-600/20 border-blue-500/40 text-blue-300 hover:bg-blue-600/30'
            : 'bg-[#222222] border-white/10 text-neutral-300 hover:bg-[#2a2a2a]'
        }`}
      >
        <Brain className="w-3.5 h-3.5 text-blue-400" />
        <span>{config.level === 'auto' ? 'Thinking' : activeLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Advanced Thinking Engine Settings"
          className="absolute right-0 bottom-full mb-2 w-[330px] sm:w-[370px] bg-[#191919] border border-white/10 rounded-2xl shadow-2xl p-4 z-50 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-blue-400" />
              <span className="text-sm font-semibold text-white">ASTRA Thinking Engine</span>
            </div>
            <span className="text-xs text-neutral-400">
              {activeModel?.name ?? 'Default Model'}
            </span>
          </div>

          <div className="space-y-1">
            {THINKING_LEVELS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChange({ ...config, level: opt.value })}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-colors ${
                  config.level === opt.value
                    ? 'bg-blue-600/20 text-white border border-blue-500/40'
                    : 'hover:bg-white/5 text-neutral-300'
                }`}
              >
                <div>
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[11px] text-neutral-400">{opt.desc}</div>
                </div>
                {config.level === opt.value && <Check className="w-3.5 h-3.5 text-blue-400" />}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10">
            <div>
              <label
                htmlFor="thinking-length"
                className="block text-[11px] text-neutral-400 mb-1"
              >
                Response Length
              </label>
              <select
                id="thinking-length"
                value={config.responseLength}
                onChange={(e) =>
                  onChange({
                    ...config,
                    responseLength: e.target.value as ResponseLengthOption,
                  })
                }
                className="w-full bg-[#111111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-100"
              >
                <option value="concise">Concise</option>
                <option value="balanced">Balanced</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="thinking-temp"
                className="block text-[11px] text-neutral-400 mb-1"
              >
                Temperature {activeModel && !activeModel.capabilities.supportsTemperature ? '(N/A)' : ''}
              </label>
              <input
                id="thinking-temp"
                type="number"
                min={0}
                max={2}
                step={0.1}
                disabled={Boolean(activeModel && !activeModel.capabilities.supportsTemperature)}
                value={config.temperature ?? 0.7}
                onChange={(e) =>
                  onChange({
                    ...config,
                    temperature: Number.isNaN(parseFloat(e.target.value))
                      ? undefined
                      : parseFloat(e.target.value),
                  })
                }
                className="w-full bg-[#111111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-100 disabled:opacity-40 tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="thinking-max-tokens"
                className="block text-[11px] text-neutral-400 mb-1"
              >
                Max Output Tokens
              </label>
              <input
                id="thinking-max-tokens"
                type="number"
                min={256}
                max={65536}
                step={256}
                disabled={Boolean(activeModel && !activeModel.capabilities.supportsMaxOutputTokens)}
                value={config.maxOutputTokens ?? 4096}
                onChange={(e) =>
                  onChange({
                    ...config,
                    maxOutputTokens: parseInt(e.target.value, 10) || undefined,
                  })
                }
                className="w-full bg-[#111111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-neutral-100 disabled:opacity-40 tabular-nums"
              />
            </div>

            <div className="flex items-end">
              <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer pb-1.5">
                <input
                  type="checkbox"
                  checked={config.streaming}
                  onChange={(e) => onChange({ ...config, streaming: e.target.checked })}
                  className="rounded border-white/20 bg-[#111111] accent-blue-600"
                />
                <span>Streaming SSE</span>
              </label>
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
                  : 'Default provider calibration'}
              </div>
              {mappedPreview.notes.length > 0 && (
                <div className="text-[11px] text-neutral-400">{mappedPreview.notes[0]}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
