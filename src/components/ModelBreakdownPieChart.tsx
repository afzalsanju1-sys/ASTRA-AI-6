import React, { useMemo, useState } from 'react';
import { PieChart } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { UsageRecord } from '../lib/types';
import { buildModelBreakdown, buildModelPieSlices } from '../lib/usage/sessionSummary';

export interface ModelBreakdownPieChartProps {
  records: UsageRecord[];
  periodHeading: string;
}

export const ModelBreakdownPieChart: React.FC<ModelBreakdownPieChartProps> = ({
  records,
  periodHeading,
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const items = useMemo(() => buildModelBreakdown(records, 5), [records]);
  const slices = useMemo(() => buildModelPieSlices(items, 84, 84, 70), [items]);

  const activeItem = useMemo(() => {
    if (items.length === 0) return null;
    const key = hoveredKey ?? selectedKey ?? items[0].key;
    return items.find((i) => i.key === key) ?? items[0];
  }, [items, hoveredKey, selectedKey]);

  if (records.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="model-breakdown-section"
      className="border-t border-white/[0.08] bg-[#101010]/70 px-5 py-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PieChart className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-white">
            Token Consumption by AI Model
          </h3>
        </div>
        <span className="text-xs text-neutral-400 tabular-nums">
          {periodHeading} · {items.length} {items.length === 1 ? 'model' : 'models'}
        </span>
      </div>

      {slices.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#0c0c0c] px-4 py-5 text-xs text-neutral-400">
          {records.length} {records.length === 1 ? 'request' : 'requests'} logged in this period with 0 text tokens consumed (local media or zero-token inference).
        </div>
      ) : (
        <div className="flex flex-col md:flex-row items-center md:items-start gap-6">
          {/* Interactive SVG Pie Chart */}
          <div className="shrink-0 flex flex-col items-center gap-2">
            <motion.svg
              key={records.map((r) => r.id).join(',')}
              width={168}
              height={168}
              viewBox="0 0 168 168"
              role="img"
              aria-label={`Token consumption breakdown pie chart across ${slices.length} AI models`}
              data-testid="model-breakdown-pie"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
              }
              className="overflow-visible select-none"
            >
              {slices.map((slice, idx) => {
                const isActive = activeItem?.key === slice.key;
                const sliceDelay = prefersReducedMotion ? 0 : Math.min(idx * 0.05, 0.25);

                return slice.isFullCircle ? (
                  <motion.circle
                    key={slice.key}
                    cx={84}
                    cy={84}
                    r={70}
                    fill={slice.color}
                    stroke="#101010"
                    strokeWidth={2}
                    data-testid="model-pie-slice"
                    data-model-id={slice.modelId}
                    tabIndex={0}
                    role="button"
                    aria-label={`${slice.displayName} (${slice.providerLabel}): ${slice.totalTokens.toLocaleString()} tokens (${slice.sharePercent}%)`}
                    onMouseEnter={() => setHoveredKey(slice.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onFocus={() => setHoveredKey(slice.key)}
                    onBlur={() => setHoveredKey(null)}
                    onClick={() => setSelectedKey(slice.key)}
                    initial={prefersReducedMotion ? false : { opacity: 0.3, scale: 0.94 }}
                    animate={{
                      opacity: isActive ? 1 : 0.9,
                      scale: isActive ? 1.03 : 1,
                    }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.25, delay: sliceDelay }
                    }
                    style={{ transformOrigin: '84px 84px', cursor: 'pointer' }}
                    className="focus:outline-none"
                  />
                ) : (
                  <motion.path
                    key={slice.key}
                    d={slice.pathD}
                    fill={slice.color}
                    stroke="#101010"
                    strokeWidth={2}
                    strokeLinejoin="round"
                    data-testid="model-pie-slice"
                    data-model-id={slice.modelId}
                    tabIndex={0}
                    role="button"
                    aria-label={`${slice.displayName} (${slice.providerLabel}): ${slice.totalTokens.toLocaleString()} tokens (${slice.sharePercent}%)`}
                    onMouseEnter={() => setHoveredKey(slice.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onFocus={() => setHoveredKey(slice.key)}
                    onBlur={() => setHoveredKey(null)}
                    onClick={() => setSelectedKey(slice.key)}
                    initial={prefersReducedMotion ? false : { opacity: 0.25, scale: 0.92 }}
                    animate={{
                      opacity: activeItem && !isActive ? 0.72 : 1,
                      scale: isActive ? 1.04 : 1,
                    }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.24, delay: sliceDelay, ease: [0.22, 1, 0.36, 1] }
                    }
                    style={{ transformOrigin: '84px 84px', cursor: 'pointer' }}
                    className="focus:outline-none"
                  />
                );
              })}
            </motion.svg>

            {activeItem && (
              <div
                data-testid="model-pie-active-readout"
                className="text-center text-[11px] font-mono tabular-nums text-neutral-300 max-w-[200px] truncate"
              >
                {activeItem.displayName} · {activeItem.sharePercent}%
              </div>
            )}
          </div>

          {/* Synchronized Model Legend Breakdown */}
          <div className="flex-1 w-full min-w-0 space-y-2">
            {items.map((item) => {
              const isActive = activeItem?.key === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  data-testid="model-pie-legend-item"
                  onMouseEnter={() => setHoveredKey(item.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onFocus={() => setHoveredKey(item.key)}
                  onBlur={() => setHoveredKey(null)}
                  onClick={() => setSelectedKey(item.key)}
                  className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-colors flex items-center justify-between gap-3 ${
                    isActive
                      ? 'bg-white/[0.05] border-white/25'
                      : 'bg-[#0b0b0b] border-white/[0.08] hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">
                        {item.displayName}
                      </div>
                      <div className="text-[11px] text-neutral-400 font-mono tabular-nums">
                        {item.providerLabel} · {item.requests}{' '}
                        {item.requests === 1 ? 'req' : 'reqs'}
                      </div>
                    </div>
                  </div>

                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-xs font-semibold text-white">
                      {item.totalTokens.toLocaleString()}{' '}
                      <span className="text-neutral-400 font-normal">
                        ({item.sharePercent}%)
                      </span>
                    </div>
                    <div className="text-[11px] text-neutral-400">
                      {item.promptTokens.toLocaleString()} in ·{' '}
                      {item.completionTokens.toLocaleString()} out
                    </div>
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
