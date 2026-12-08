import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ArrowRight,
  MessageSquarePlus,
  Clock,
  Calendar,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ProviderId, UsageRecord } from '../lib/types';
import {
  buildCumulativeSessionChartData,
  buildMonthlyTrendChartData,
  buildMonthlyUsageForecast,
  computePeriodTokenDelta,
  filterUsageByTimeRange,
  formatCompactTokens,
  getProviderDisplayLabel,
  type PeriodDeltaResult,
  type UsageTimeRange,
} from '../lib/usage/sessionSummary';
import { ModelBreakdownPieChart } from './ModelBreakdownPieChart';
import { MonthlyTrendLineChart } from './MonthlyTrendLineChart';

export interface SessionTokenChartProps {
  usageRecords: UsageRecord[];
  runtimeSessionId: string;
  sessionStartedAt: number;
  variant?: 'full' | 'compact';
  onOpenUsageDetails?: () => void;
  onStartChat?: () => void;
}

type ChartViewMode = 'timeline' | 'provider' | 'monthly' | 'forecast';

const TIME_RANGE_OPTIONS: Array<{
  id: UsageTimeRange;
  label: string;
  heading: string;
  emptyLabel: string;
}> = [
  {
    id: 'session',
    label: 'Current Session',
    heading: 'Current Session',
    emptyLabel: 'No token usage recorded in this session yet',
  },
  {
    id: 'last_hour',
    label: 'Last Hour',
    heading: 'Last Hour',
    emptyLabel: 'No token usage recorded in the last hour',
  },
  {
    id: 'today',
    label: 'Today',
    heading: 'Today',
    emptyLabel: 'No token usage recorded today yet',
  },
  {
    id: 'all_time',
    label: 'All Time',
    heading: 'All Time',
    emptyLabel: 'No token usage recorded in history yet',
  },
];

function formatSessionStart(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Active session';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const SessionTokenChart: React.FC<SessionTokenChartProps> = ({
  usageRecords,
  runtimeSessionId,
  sessionStartedAt,
  variant = 'full',
  onOpenUsageDetails,
  onStartChat,
}) => {
  const [viewMode, setViewMode] = useState<ChartViewMode>('timeline');
  const [timeRange, setTimeRange] = useState<UsageTimeRange>('session');
  const [hoveredStep, setHoveredStep] = useState<number | null>(null);
  const [selectedStep, setSelectedStep] = useState<number | null>(null);
  const [activeProvider, setActiveProvider] = useState<ProviderId | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const filteredRecords = useMemo(
    () =>
      filterUsageByTimeRange(usageRecords, timeRange, runtimeSessionId, sessionStartedAt),
    [usageRecords, timeRange, runtimeSessionId, sessionStartedAt],
  );

  const summary = useMemo(
    () => buildCumulativeSessionChartData(filteredRecords),
    [filteredRecords],
  );

  const monthlySummary = useMemo(
    () => buildMonthlyTrendChartData(usageRecords),
    [usageRecords],
  );

  const monthlyForecast = useMemo(
    () => buildMonthlyUsageForecast(usageRecords),
    [usageRecords],
  );

  const periodDelta = useMemo(
    () =>
      computePeriodTokenDelta(usageRecords, timeRange, runtimeSessionId, sessionStartedAt),
    [usageRecords, timeRange, runtimeSessionId, sessionStartedAt],
  );

  const activePoint = useMemo(() => {
    if (summary.points.length === 0) return null;
    const targetStep = hoveredStep ?? selectedStep ?? summary.points[summary.points.length - 1].step;
    return (
      summary.points.find((p) => p.step === targetStep) ??
      summary.points[summary.points.length - 1]
    );
  }, [summary.points, hoveredStep, selectedStep]);

  const maxProviderTokens = useMemo(() => {
    if (summary.byProvider.length === 0) return 0;
    return Math.max(...summary.byProvider.map((p) => p.totalTokens));
  }, [summary.byProvider]);

  const plotHeightClass = variant === 'compact' ? 'h-44' : 'h-56';
  const yTicksDescending = [...summary.yTicks].reverse();
  const labelStride = summary.points.length > 16 ? Math.ceil(summary.points.length / 12) : 1;
  const activeRangeMeta =
    TIME_RANGE_OPTIONS.find((opt) => opt.id === timeRange) ?? TIME_RANGE_OPTIONS[0];
  const isMonthly = viewMode === 'monthly';
  const isForecast = viewMode === 'forecast';
  const isCalendarScope = isMonthly || isForecast;
  const reqNoun = summary.totalRequests === 1 ? 'request' : 'requests';
  const monthlyReqNoun = monthlySummary.totalRequests === 1 ? 'request' : 'requests';
  const activeMonthNoun = monthlySummary.activeMonthsCount === 1 ? 'month' : 'months';
  const periodSubtitle = isForecast
    ? monthlyForecast.status === 'ready'
      ? `Linear regression on ${monthlyForecast.firstActiveLabel} – ${monthlyForecast.lastActiveLabel} (${monthlyForecast.sampleMonthsCount} months)`
      : monthlyForecast.status === 'insufficient_regression'
      ? `Baseline from ${monthlyForecast.lastActiveLabel} · Add 2+ active months for regression`
      : `Estimates ${monthlyForecast.nextFullLabel} consumption from historical monthly usage`
    : isMonthly
    ? `${monthlySummary.rangeLabel} · ${monthlySummary.totalRequests} ${monthlyReqNoun} across ${monthlySummary.activeMonthsCount} active ${activeMonthNoun}`
    : timeRange === 'session'
    ? `Since ${formatSessionStart(sessionStartedAt)} · ${summary.totalRequests} ${reqNoun} in active session`
    : timeRange === 'last_hour'
    ? `Past 60 minutes · ${summary.totalRequests} ${reqNoun} matched`
    : timeRange === 'today'
    ? `Since 12:00 AM local · ${summary.totalRequests} ${reqNoun} matched`
    : `Full saved history · ${summary.totalRequests} ${reqNoun} logged`;

  const forecastDelta: PeriodDeltaResult = {
    status: monthlyForecast.status === 'ready' ? 'compared' : 'no_baseline',
    direction:
      monthlyForecast.trendDirection === 'increasing'
        ? 'up'
        : monthlyForecast.trendDirection === 'decreasing'
        ? 'down'
        : 'flat',
    percentChange: null,
    previousTokens: 0,
    currentTokens: monthlyForecast.estimatedTokens,
    baselineLabel: 'slope',
    formattedText:
      monthlyForecast.status === 'ready'
        ? `${monthlyForecast.slopePerMonth > 0 ? '+' : monthlyForecast.slopePerMonth < 0 ? '-' : ''}${formatCompactTokens(
            Math.abs(monthlyForecast.slopePerMonth),
          )}/mo trend`
        : monthlyForecast.status === 'insufficient_regression'
        ? '1-mo baseline'
        : 'No history yet',
  };

  const displayTotalTokens = isForecast
    ? monthlyForecast.estimatedTokens
    : isMonthly
    ? monthlySummary.totalTokens
    : summary.totalTokens;
  const displayPromptTokens = isForecast
    ? monthlyForecast.estimatedPromptTokens
    : isMonthly
    ? monthlySummary.totalPromptTokens
    : summary.totalPromptTokens;
  const displayCompletionTokens = isForecast
    ? monthlyForecast.estimatedCompletionTokens
    : isMonthly
    ? monthlySummary.totalCompletionTokens
    : summary.totalCompletionTokens;
  const displayDelta = isForecast
    ? forecastDelta
    : isMonthly
    ? monthlySummary.momDelta
    : periodDelta;
  const pieRecords = isCalendarScope ? monthlySummary.recordsInWindow : filteredRecords;
  const pieHeading = isCalendarScope ? 'Last 12 Months' : activeRangeMeta.heading;

  const handleChangeTimeRange = (nextRange: UsageTimeRange) => {
    setTimeRange(nextRange);
    setHoveredStep(null);
    setSelectedStep(null);
    setActiveProvider(null);
  };

  return (
    <section
      aria-label="Cumulative Token Usage"
      data-testid="session-token-chart"
      className="bg-[#131313] border border-white/10 rounded-2xl overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-5 py-4 border-b border-white/[0.08] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0 mt-0.5">
              <BarChart3 className="w-4 h-4 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-white">
                {isForecast
                  ? `Usage Forecasting · ${monthlyForecast.nextFullLabel}`
                  : isMonthly
                  ? 'Last 12 Months · Monthly Token Trend'
                  : `${activeRangeMeta.heading} · Cumulative Token Usage`}
              </h2>
              <p className="text-xs text-neutral-400 mt-0.5 tabular-nums">
                {periodSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto">
            <div
              role="tablist"
              aria-label="Session token chart view"
              className="grid grid-cols-2 sm:inline-flex items-center p-0.5 rounded-lg bg-[#0b0b0b] border border-white/10 gap-0.5 w-full sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'timeline'}
                onClick={() => setViewMode('timeline')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'timeline'
                    ? 'bg-white text-[#090909]'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Cumulative
              </button>
              <button
                type="button"
                role="tab"
                data-testid="chart-view-provider"
                aria-selected={viewMode === 'provider'}
                onClick={() => setViewMode('provider')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'provider'
                    ? 'bg-white text-[#090909]'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                By Provider
              </button>
              <button
                type="button"
                role="tab"
                data-testid="chart-view-monthly"
                aria-selected={viewMode === 'monthly'}
                onClick={() => setViewMode('monthly')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'monthly'
                    ? 'bg-white text-[#090909]'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Monthly Trend
              </button>
              <button
                type="button"
                role="tab"
                data-testid="chart-view-forecast"
                aria-selected={viewMode === 'forecast'}
                onClick={() => setViewMode('forecast')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'forecast'
                    ? 'bg-white text-[#090909]'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Usage Forecasting
              </button>
            </div>

            {variant === 'compact' && onOpenUsageDetails && (
              <button
                type="button"
                onClick={onOpenUsageDetails}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>Full Usage</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Time-Range Drill-Down Filter Bar (hidden in 12-month / forecast calendar view) */}
        {isCalendarScope ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Calendar className="w-3.5 h-3.5 text-neutral-500" aria-hidden="true" />
              <span>
                {isForecast
                  ? `OLS Linear Regression · Horizon: ${monthlyForecast.nextFullLabel}`
                  : `Rolling 12 calendar months · ${monthlySummary.rangeLabel}`}
              </span>
            </span>
            {usageRecords.length > monthlySummary.totalRequests && (
              <span className="text-neutral-500 tabular-nums">
                {monthlySummary.totalRequests} of {usageRecords.length} saved requests in window
              </span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500">
                <Clock className="w-3 h-3" aria-hidden="true" />
                <span>Period</span>
              </span>
              <div
                role="tablist"
                aria-label="Usage time range filter"
                data-testid="usage-time-range-filter"
                className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-[#0b0b0b] border border-white/10 gap-0.5"
              >
                {TIME_RANGE_OPTIONS.map((opt) => {
                  const active = timeRange === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      data-testid={`time-range-${opt.id}`}
                      aria-selected={active}
                      onClick={() => handleChangeTimeRange(opt.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-500/20 text-blue-300 border border-blue-500/35'
                          : 'text-neutral-400 hover:text-white border border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {timeRange !== 'all_time' && usageRecords.length > summary.totalRequests && (
              <span className="text-[11px] text-neutral-500 tabular-nums">
                {summary.totalRequests} of {usageRecords.length} saved requests shown
              </span>
            )}
          </div>
        )}
      </div>

      {/* Summary KPI Strip (Single-Elevation Divider Grid) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] border-b border-white/[0.08] bg-[#101010]">
        <div className="px-4 py-3">
          <div className="text-[11px] text-neutral-400">
            {isForecast
              ? `Est. ${monthlyForecast.nextShortLabel} ${monthlyForecast.nextFullLabel.split(' ')[1]}`
              : isMonthly
              ? '12-Month Tokens'
              : 'Cumulative Tokens'}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mt-0.5">
            <div
              data-testid="session-total-tokens"
              className="text-lg font-semibold text-white font-mono tabular-nums"
            >
              {displayTotalTokens.toLocaleString()}
            </div>
            <span
              data-testid="period-delta-indicator"
              className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums ${
                displayDelta.status === 'not_applicable' || displayDelta.status === 'no_baseline'
                  ? 'text-neutral-500'
                  : displayDelta.direction === 'up'
                  ? 'text-emerald-400'
                  : displayDelta.direction === 'down'
                  ? 'text-rose-400'
                  : 'text-neutral-400'
              }`}
            >
              {displayDelta.direction === 'up' &&
              displayDelta.status !== 'not_applicable' &&
              displayDelta.status !== 'no_baseline' ? (
                <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : displayDelta.direction === 'down' ? (
                <TrendingDown className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <Minus className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>{displayDelta.formattedText}</span>
            </span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
            <span className="w-2 h-2 rounded-sm bg-blue-500 shrink-0" aria-hidden="true" />
            <span>{isForecast ? 'Est. Prompt (Input)' : 'Prompt (Input)'}</span>
          </div>
          <div className="text-lg font-semibold text-white mt-0.5 font-mono tabular-nums">
            {displayPromptTokens.toLocaleString()}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
            <span className="w-2 h-2 rounded-sm bg-emerald-400 shrink-0" aria-hidden="true" />
            <span>{isForecast ? 'Est. Completion (Output)' : 'Completion (Output)'}</span>
          </div>
          <div className="text-lg font-semibold text-white mt-0.5 font-mono tabular-nums">
            {displayCompletionTokens.toLocaleString()}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-neutral-400">
            {isForecast
              ? 'Regression Fit / Range'
              : isMonthly
              ? 'Active Months / Reqs'
              : timeRange === 'session'
              ? 'Session Requests / Avg'
              : 'Period Requests / Avg'}
          </div>
          <div className="text-lg font-semibold text-white mt-0.5 font-mono tabular-nums">
            {isForecast ? (
              monthlyForecast.status === 'ready' ? (
                <>
                  R² {Math.round((monthlyForecast.rSquared ?? 0) * 100)}%
                  <span className="text-xs font-normal text-neutral-400 ml-1.5">
                    ({formatCompactTokens(monthlyForecast.lowerBoundTokens)}–
                    {formatCompactTokens(monthlyForecast.upperBoundTokens)})
                  </span>
                </>
              ) : (
                <>
                  {monthlyForecast.sampleMonthsCount}/12 mo
                  <span className="text-xs font-normal text-neutral-400 ml-1.5">
                    (baseline)
                  </span>
                </>
              )
            ) : isMonthly ? (
              <>
                {monthlySummary.activeMonthsCount}/12
                <span className="text-xs font-normal text-neutral-400 ml-1.5">
                  ({monthlySummary.totalRequests})
                </span>
              </>
            ) : (
              <>
                {summary.totalRequests}
                <span className="text-xs font-normal text-neutral-400 ml-1.5">
                  ({summary.avgLatencyMs}ms)
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Empty State vs Chart Views */}
      {isCalendarScope ? (
        <AnimatePresence mode="wait" initial={true}>
          <motion.div
            key={isForecast ? 'monthly-forecast' : 'monthly-trend'}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
          >
            <MonthlyTrendLineChart
              summary={monthlySummary}
              forecast={isForecast ? monthlyForecast : null}
              variant={variant}
              onStartChat={onStartChat}
            />
          </motion.div>
        </AnimatePresence>
      ) : summary.totalRequests === 0 ? (
        <div className="px-6 py-10 text-center space-y-3" data-testid="session-chart-empty">
          <div className="mx-auto max-w-md space-y-1.5">
            <div className="text-sm font-medium text-neutral-200">
              {activeRangeMeta.emptyLabel}
            </div>
            <p className="text-xs text-neutral-400 leading-relaxed">
              {timeRange !== 'all_time' && usageRecords.length > 0
                ? 'Try switching to a broader period to inspect earlier saved token activity.'
                : 'Send a message in Chat to watch cumulative prompt and completion token bars build across your requests.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {timeRange !== 'all_time' && usageRecords.length > 0 && (
              <button
                type="button"
                onClick={() => handleChangeTimeRange('all_time')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-medium text-white transition-colors"
              >
                <span>View All Time ({usageRecords.length})</span>
              </button>
            )}
            {onStartChat && (
              <button
                type="button"
                onClick={onStartChat}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>Open Chat</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={true}>
          {viewMode === 'timeline' ? (
            <motion.div
              key={`timeline-${timeRange}`}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
          {/* Live Bar Inspector Strip */}
          {activePoint && (
            <div
              data-testid="session-chart-inspector"
              className="px-5 py-2.5 border-b border-white/[0.06] bg-[#0e0e0e] flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-mono font-semibold text-white tabular-nums">
                  Request {activePoint.shortLabel}
                </span>
                <span className="text-neutral-500">·</span>
                <span className="font-mono text-neutral-400 tabular-nums">
                  {activePoint.timeLabel}
                </span>
                <span className="text-neutral-500">·</span>
                <span className="text-neutral-200 font-medium truncate">
                  {getProviderDisplayLabel(activePoint.provider)} ({activePoint.modelId})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                <span className="text-neutral-400">
                  +Δ {activePoint.requestTotalTokens.toLocaleString()} tok
                </span>
                <span className="text-blue-400">
                  In: {activePoint.cumulativePromptTokens.toLocaleString()}
                </span>
                <span className="text-emerald-400">
                  Out: {activePoint.cumulativeCompletionTokens.toLocaleString()}
                </span>
                <span className="text-white font-semibold">
                  Cum: {activePoint.cumulativeTotalTokens.toLocaleString()}
                </span>
              </div>
            </div>
          )}

          {/* Stacked Cumulative Bar Chart */}
          <div className="px-4 sm:px-5 pt-5 pb-4">
            <div className="flex items-stretch gap-2.5">
              {/* Y-Axis Labels */}
              <div
                aria-hidden="true"
                className={`w-11 shrink-0 ${plotHeightClass} flex flex-col justify-between items-end pr-1 text-[11px] font-mono tabular-nums text-neutral-500 select-none`}
              >
                {yTicksDescending.map((tick, idx) => (
                  <span key={`${tick}-${idx}`} className="leading-none -translate-y-0.5">
                    {formatCompactTokens(tick)}
                  </span>
                ))}
              </div>

              {/* Scrollable Plot Area */}
              <div className="flex-1 min-w-0 overflow-x-auto">
                <div
                  className={`relative ${
                    summary.points.length > 14 ? 'min-w-[540px]' : 'w-full'
                  }`}
                >
                  {/* Plot Canvas + Gridlines */}
                  <div className={`relative ${plotHeightClass} flex items-end gap-1.5 sm:gap-2 px-1`}>
                    {/* Background Horizontal Gridlines */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex flex-col justify-between"
                    >
                      {yTicksDescending.map((tick, idx) => (
                        <div
                          key={`grid-${tick}-${idx}`}
                          className={`w-full ${
                            idx === yTicksDescending.length - 1
                              ? 'border-b border-white/15'
                              : 'border-t border-dashed border-white/[0.08]'
                          }`}
                        />
                      ))}
                    </div>

                    {/* Bar Columns */}
                    {summary.points.map((pt, idx) => {
                      const totalRatio =
                        summary.yAxisMax > 0
                          ? Math.min(1, pt.cumulativeTotalTokens / summary.yAxisMax)
                          : 0;
                      const promptShareOfBar =
                        pt.cumulativeTotalTokens > 0
                          ? (pt.cumulativePromptTokens / pt.cumulativeTotalTokens) * 100
                          : 50;
                      const completionShareOfBar =
                        pt.cumulativeTotalTokens > 0
                          ? (pt.cumulativeCompletionTokens / pt.cumulativeTotalTokens) * 100
                          : 50;
                      const barHeightPct =
                        pt.cumulativeTotalTokens > 0 ? Math.max(totalRatio * 100, 3) : 0;
                      const isActive = activePoint?.step === pt.step;
                      const barDelay = prefersReducedMotion ? 0 : Math.min(idx * 0.045, 0.45);

                      return (
                        <button
                          key={pt.id}
                          type="button"
                          data-testid="session-token-bar"
                          data-step={pt.step}
                          data-cumulative-tokens={pt.cumulativeTotalTokens}
                          aria-label={`Request ${pt.step}, ${getProviderDisplayLabel(pt.provider)} ${pt.modelId}, cumulative ${pt.cumulativeTotalTokens.toLocaleString()} tokens (${pt.cumulativePromptTokens.toLocaleString()} prompt, ${pt.cumulativeCompletionTokens.toLocaleString()} completion)`}
                          onMouseEnter={() => setHoveredStep(pt.step)}
                          onMouseLeave={() => setHoveredStep(null)}
                          onFocus={() => setHoveredStep(pt.step)}
                          onBlur={() => setHoveredStep(null)}
                          onClick={() => setSelectedStep(pt.step)}
                          className="relative z-10 flex-1 min-w-[18px] h-full flex flex-col justify-end items-center group focus:outline-none"
                        >
                          <div
                            className={`w-full max-w-[38px] rounded-t-md transition-colors ${
                              isActive ? 'bg-white/[0.03]' : 'group-hover:bg-white/[0.025]'
                            } h-full flex flex-col justify-end px-0.5`}
                          >
                            {pt.cumulativeTotalTokens > 0 ? (
                              <motion.div
                                initial={prefersReducedMotion ? false : { scaleY: 0, opacity: 0.25 }}
                                animate={{ scaleY: 1, opacity: isActive ? 1 : 0.88 }}
                                whileHover={prefersReducedMotion ? undefined : { scaleX: 1.04 }}
                                transition={
                                  prefersReducedMotion
                                    ? { duration: 0 }
                                    : {
                                        scaleY: {
                                          duration: 0.42,
                                          delay: barDelay,
                                          ease: [0.22, 1, 0.36, 1],
                                        },
                                        opacity: {
                                          duration: 0.24,
                                          delay: barDelay,
                                        },
                                        scaleX: { duration: 0.15 },
                                      }
                                }
                                style={{ height: `${barHeightPct}%`, transformOrigin: 'bottom center' }}
                                className={`w-full rounded-t-sm overflow-hidden flex flex-col justify-end ${
                                  isActive
                                    ? 'ring-1 ring-white/60'
                                    : 'group-hover:opacity-100'
                                }`}
                              >
                                {pt.cumulativeCompletionTokens > 0 && (
                                  <div
                                    style={{ height: `${completionShareOfBar}%` }}
                                    className="w-full bg-emerald-400 min-h-[2px]"
                                  />
                                )}
                                {pt.cumulativePromptTokens > 0 && (
                                  <div
                                    style={{ height: `${promptShareOfBar}%` }}
                                    className="w-full bg-blue-500 min-h-[2px]"
                                  />
                                )}
                              </motion.div>
                            ) : (
                              <motion.div
                                initial={prefersReducedMotion ? false : { scaleX: 0, opacity: 0 }}
                                animate={{ scaleX: 1, opacity: 1 }}
                                transition={
                                  prefersReducedMotion
                                    ? { duration: 0 }
                                    : { duration: 0.3, delay: barDelay }
                                }
                                className={`w-full h-[3px] rounded-full ${
                                  isActive ? 'bg-neutral-300' : 'bg-neutral-600'
                                }`}
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* X-Axis Labels */}
                  <div className="mt-2 flex items-center gap-1.5 sm:gap-2 px-1">
                    {summary.points.map((pt, idx) => {
                      const showLabel =
                        idx === 0 ||
                        idx === summary.points.length - 1 ||
                        idx % labelStride === 0;
                      const isActive = activePoint?.step === pt.step;
                      return (
                        <div
                          key={`xlabel-${pt.id}`}
                          className={`flex-1 min-w-[18px] text-center text-[10px] font-mono tabular-nums ${
                            isActive ? 'text-white font-semibold' : 'text-neutral-500'
                          }`}
                        >
                          {showLabel ? pt.shortLabel : ''}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Chart Legend Footer */}
          <div className="px-5 py-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" aria-hidden="true" />
                <span>Cumulative Prompt</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" aria-hidden="true" />
                <span>Cumulative Completion</span>
              </span>
            </div>
            <span className="tabular-nums">
              Monotonic total across {summary.totalRequests}{' '}
              {summary.totalRequests === 1 ? 'request' : 'requests'}
            </span>
          </div>
        </motion.div>
      ) : (
        /* By Provider Horizontal Stacked Bar Breakdown */
        <motion.div
          key={`provider-${timeRange}`}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          className="p-5 space-y-3"
          data-testid="session-chart-by-provider"
        >
          {summary.byProvider.map((item, idx) => {
            const widthPct =
              maxProviderTokens > 0
                ? Math.max((item.totalTokens / maxProviderTokens) * 100, item.totalTokens > 0 ? 3 : 0)
                : 0;
            const promptPct =
              item.totalTokens > 0 ? (item.promptTokens / item.totalTokens) * 100 : 50;
            const completionPct =
              item.totalTokens > 0 ? (item.completionTokens / item.totalTokens) * 100 : 50;
            const isFocused = activeProvider === item.provider;
            const rowDelay = prefersReducedMotion ? 0 : Math.min(idx * 0.06, 0.35);

            return (
              <motion.button
                key={item.provider}
                type="button"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.28, delay: rowDelay, ease: [0.22, 1, 0.36, 1] }
                }
                onMouseEnter={() => setActiveProvider(item.provider)}
                onMouseLeave={() => setActiveProvider(null)}
                onFocus={() => setActiveProvider(item.provider)}
                onBlur={() => setActiveProvider(null)}
                className={`w-full text-left rounded-xl border p-3 transition-colors ${
                  isFocused
                    ? 'bg-white/[0.04] border-white/25'
                    : 'bg-[#0e0e0e] border-white/[0.08] hover:border-white/15'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{item.label}</span>
                    <span className="text-neutral-500 font-mono tabular-nums">
                      {item.requests} {item.requests === 1 ? 'req' : 'reqs'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-blue-400">
                      {item.promptTokens.toLocaleString()} in
                    </span>
                    <span className="text-emerald-400">
                      {item.completionTokens.toLocaleString()} out
                    </span>
                    <span className="text-white font-semibold">
                      {item.totalTokens.toLocaleString()} ({item.sharePercent}%)
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 h-3 w-full rounded-md bg-white/[0.05] overflow-hidden">
                  {item.totalTokens > 0 ? (
                    <motion.div
                      initial={prefersReducedMotion ? false : { scaleX: 0, opacity: 0.35 }}
                      animate={{ scaleX: 1, opacity: 1 }}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : {
                              duration: 0.45,
                              delay: rowDelay + 0.04,
                              ease: [0.22, 1, 0.36, 1],
                            }
                      }
                      style={{ width: `${widthPct}%`, transformOrigin: 'left center' }}
                      className="h-full flex rounded-md overflow-hidden"
                    >
                      {item.promptTokens > 0 && (
                        <div
                          style={{ width: `${promptPct}%` }}
                          className="h-full bg-blue-500"
                        />
                      )}
                      {item.completionTokens > 0 && (
                        <div
                          style={{ width: `${completionPct}%` }}
                          className="h-full bg-emerald-400"
                        />
                      )}
                    </motion.div>
                  ) : (
                    <div className="h-full w-1 bg-neutral-600" />
                  )}
                </div>
              </motion.button>
            );
          })}

          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" aria-hidden="true" />
                <span>Prompt Tokens</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" aria-hidden="true" />
                <span>Completion Tokens</span>
              </span>
            </div>
            <span className="tabular-nums">
              {summary.byProvider.length}{' '}
              {summary.byProvider.length === 1 ? 'provider' : 'providers'} in selected period
            </span>
          </div>
        </motion.div>
      )}
        </AnimatePresence>
      )}

      {pieRecords.length > 0 && (
        <ModelBreakdownPieChart
          records={pieRecords}
          periodHeading={pieHeading}
        />
      )}
    </section>
  );
};
