import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Target,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { UsageRecord } from '../lib/types';
import {
  computeMonthlyUsageBudgetStatus,
  formatCompactTokens,
} from '../lib/usage/sessionSummary';

export interface MonthlyUsageBudgetCardProps {
  usageRecords: UsageRecord[];
  budgetLimitTokens: number | null | undefined;
  onSaveBudgetLimit: (nextLimit: number | null) => void;
}

const BUDGET_PRESETS = [
  { label: '10k', value: 10_000 },
  { label: '50k', value: 50_000 },
  { label: '250k', value: 250_000 },
  { label: '1M', value: 1_000_000 },
];

export const MonthlyUsageBudgetCard: React.FC<MonthlyUsageBudgetCardProps> = ({
  usageRecords,
  budgetLimitTokens,
  onSaveBudgetLimit,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const budget = useMemo(
    () => computeMonthlyUsageBudgetStatus(usageRecords, budgetLimitTokens),
    [usageRecords, budgetLimitTokens],
  );

  const [draftInput, setDraftInput] = useState<string>(
    budget.limitTokens ? String(budget.limitTokens) : '',
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setDraftInput(budget.limitTokens ? String(budget.limitTokens) : '');
    setValidationError(null);
  }, [budget.limitTokens]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftInput.trim();
    if (!trimmed) {
      setValidationError('Enter a positive monthly token limit (or select a preset).');
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isInteger(parsed)) {
      setValidationError('Monthly limit must be a whole number greater than 0.');
      return;
    }
    if (parsed > 1_000_000_000) {
      setValidationError('Monthly limit cannot exceed 1,000,000,000 tokens.');
      return;
    }
    setValidationError(null);
    onSaveBudgetLimit(parsed);
  };

  const handleApplyPreset = (value: number) => {
    setValidationError(null);
    setDraftInput(String(value));
    onSaveBudgetLimit(value);
  };

  const handleClear = () => {
    setValidationError(null);
    setDraftInput('');
    onSaveBudgetLimit(null);
  };

  const fillColorClass =
    budget.status === 'exceeded'
      ? 'bg-rose-500'
      : budget.status === 'critical'
      ? 'bg-orange-500'
      : budget.status === 'warning'
      ? 'bg-amber-400'
      : 'bg-blue-500';

  const reqNoun = budget.requestsCount === 1 ? 'request' : 'requests';

  return (
    <section
      aria-label="Usage Budget"
      data-testid="usage-budget-card"
      className="bg-[#131313] border border-white/10 rounded-2xl p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0 mt-0.5">
            <Target className="w-4 h-4 text-blue-400" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-white">
              Usage Budget
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5 tabular-nums">
              {budget.monthLabel} · {budget.requestsCount} {reqNoun} ·{' '}
              {budget.daysRemainingInMonth}d remaining
            </p>
          </div>
        </div>

        <div
          data-testid="usage-budget-health"
          className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums shrink-0"
        >
          {budget.status === 'unset' ? (
            <span className="text-neutral-400">No monthly limit set</span>
          ) : budget.status === 'exceeded' ? (
            <span className="inline-flex items-center gap-1.5 text-rose-400">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Limit exceeded (+{budget.overageTokens.toLocaleString()} tok)
              </span>
            </span>
          ) : budget.status === 'critical' ? (
            <span className="inline-flex items-center gap-1.5 text-orange-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Near limit · {budget.percentUsed}% used</span>
            </span>
          ) : budget.status === 'warning' ? (
            <span className="inline-flex items-center gap-1.5 text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Approaching limit · {budget.percentUsed}% used</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Within budget · {budget.percentUsed}% used</span>
            </span>
          )}
        </div>
      </div>

      {/* Progress Bar + Readout */}
      <div className="space-y-2">
        <div
          role="progressbar"
          aria-label="Current month token consumption against budget limit"
          aria-valuemin={0}
          aria-valuemax={budget.limitTokens ?? 0}
          aria-valuenow={budget.usedTokens}
          data-testid="usage-budget-progressbar"
          data-status={budget.status}
          className="h-3 w-full rounded-full bg-white/[0.06] border border-white/[0.08] overflow-hidden"
        >
          {budget.hasLimit && budget.barFillPercent > 0 && (
            <motion.div
              key={`${budget.limitTokens}-${budget.status}`}
              initial={prefersReducedMotion ? false : { scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
              }
              style={{
                width: `${Math.max(budget.barFillPercent, 1.5)}%`,
                transformOrigin: 'left center',
              }}
              data-testid="usage-budget-progress-fill"
              className={`h-full rounded-full ${fillColorClass}`}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
          <span
            data-testid="usage-budget-used-readout"
            className="text-neutral-200"
          >
            {budget.hasLimit && budget.limitTokens !== null ? (
              <>
                {budget.usedTokens.toLocaleString()}{' '}
                <span className="text-neutral-500">
                  / {budget.limitTokens.toLocaleString()} tokens
                </span>
              </>
            ) : (
              <>
                {budget.usedTokens.toLocaleString()}{' '}
                <span className="text-neutral-500">tokens used this month</span>
              </>
            )}
          </span>

          <span
            data-testid="usage-budget-status-readout"
            className={
              budget.status === 'exceeded'
                ? 'text-rose-400'
                : budget.status === 'critical'
                ? 'text-orange-400'
                : budget.status === 'warning'
                ? 'text-amber-400'
                : 'text-neutral-400'
            }
          >
            {budget.hasLimit && budget.remainingTokens !== null ? (
              budget.overageTokens > 0 ? (
                `Over by ${budget.overageTokens.toLocaleString()} (${budget.percentUsed}%)`
              ) : (
                `${budget.remainingTokens.toLocaleString()} remaining (${budget.percentUsed}%)`
              )
            ) : (
              'Set a monthly limit below to track usage'
            )}
          </span>
        </div>
      </div>

      {/* Budget Input & Presets */}
      <form
        noValidate
        onSubmit={handleSubmit}
        className="pt-3 border-t border-white/[0.08] flex flex-col md:flex-row md:items-end justify-between gap-3"
      >
        <div className="flex-1 min-w-0 space-y-1.5">
          <label
            htmlFor="monthly-token-budget-input"
            className="block text-xs text-neutral-400"
          >
            Monthly Token Limit ({budget.monthLabel})
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="monthly-token-budget-input"
              type="number"
              min={1}
              step={1000}
              inputMode="numeric"
              value={draftInput}
              onChange={(e) => {
                setDraftInput(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="e.g. 50000"
              data-testid="usage-budget-input"
              className="w-full sm:w-48 bg-[#0b0b0b] border border-white/10 focus:border-blue-500/60 focus:outline-none rounded-xl px-3.5 py-2 text-xs font-mono tabular-nums text-white placeholder-neutral-500"
            />
            <button
              type="submit"
              data-testid="usage-budget-save"
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap"
            >
              Save Limit
            </button>
            {budget.hasLimit && (
              <button
                type="button"
                onClick={handleClear}
                data-testid="usage-budget-clear"
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-neutral-300 transition-colors whitespace-nowrap"
              >
                Clear Limit
              </button>
            )}
          </div>
          {validationError && (
            <p
              role="alert"
              data-testid="usage-budget-error"
              className="text-xs text-rose-400"
            >
              {validationError}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-neutral-500 mr-1">Presets:</span>
          {BUDGET_PRESETS.map((preset) => {
            const isSelected = budget.limitTokens === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                data-testid={`usage-budget-preset-${preset.value}`}
                onClick={() => handleApplyPreset(preset.value)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-mono tabular-nums border transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-blue-500/20 border-blue-500/40 text-blue-300'
                    : 'bg-[#0b0b0b] border-white/10 text-neutral-300 hover:text-white hover:border-white/20'
                }`}
              >
                {formatCompactTokens(preset.value)}
              </button>
            );
          })}
        </div>
      </form>
    </section>
  );
};
