import React, { useMemo, useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  formatCompactTokens,
  type MonthlyTrendSummaryData,
  type MonthlyUsageForecast,
} from '../lib/usage/sessionSummary';

export interface MonthlyTrendLineChartProps {
  summary: MonthlyTrendSummaryData;
  forecast?: MonthlyUsageForecast | null;
  variant?: 'full' | 'compact';
  onStartChat?: () => void;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 196;

interface IndexedPoint {
  columnIndex: number;
  x: number;
  y: number;
  value: number;
}

function buildColumnSeries(
  entries: Array<{ columnIndex: number; value: number }>,
  columnCount: number,
  yAxisMax: number,
): { points: IndexedPoint[]; linePathD: string; areaPathD: string } {
  if (entries.length === 0 || columnCount <= 0) {
    return { points: [], linePathD: '', areaPathD: '' };
  }
  const padX = SVG_WIDTH / (2 * columnCount);
  const usableWidth = Math.max(1, SVG_WIDTH - padX * 2);
  const safeMax = yAxisMax > 0 && Number.isFinite(yAxisMax) ? yAxisMax : 100;

  const points: IndexedPoint[] = entries.map((entry) => {
    const val = Number.isFinite(entry.value) && entry.value > 0 ? entry.value : 0;
    const x =
      columnCount === 1
        ? Number((SVG_WIDTH / 2).toFixed(2))
        : Number((padX + (entry.columnIndex / (columnCount - 1)) * usableWidth).toFixed(2));
    const ratio = Math.min(1, val / safeMax);
    const y = Number((SVG_HEIGHT - ratio * SVG_HEIGHT).toFixed(2));
    return { columnIndex: entry.columnIndex, x, y, value: val };
  });

  const linePathD = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
    .join(' ');
  const first = points[0];
  const last = points[points.length - 1];
  const areaPathD = `M ${first.x} ${SVG_HEIGHT} ${points
    .map((pt) => `L ${pt.x} ${pt.y}`)
    .join(' ')} L ${last.x} ${SVG_HEIGHT} Z`;

  return { points, linePathD, areaPathD };
}

export const MonthlyTrendLineChart: React.FC<MonthlyTrendLineChartProps> = ({
  summary,
  forecast = null,
  variant = 'full',
  onStartChat,
}) => {
  const showForecast = Boolean(forecast && forecast.status !== 'no_data');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const defaultSelectionKey = useMemo(() => {
    if (showForecast && forecast) {
      return forecast.nextMonthKey;
    }
    if (summary.months.length === 0) return null;
    for (let i = summary.months.length - 1; i >= 0; i -= 1) {
      if (summary.months[i].totalTokens > 0 || summary.months[i].requests > 0) {
        return summary.months[i].monthKey;
      }
    }
    return summary.months[summary.months.length - 1].monthKey;
  }, [showForecast, forecast, summary.months]);

  const activeKey = hoveredKey ?? selectedKey ?? defaultSelectionKey;
  const isInspectingForecast = Boolean(
    showForecast && forecast && activeKey === forecast.nextMonthKey,
  );

  const activeMonth = useMemo(() => {
    if (isInspectingForecast || summary.months.length === 0) return null;
    return (
      summary.months.find((m) => m.monthKey === activeKey) ??
      summary.months[summary.months.length - 1]
    );
  }, [isInspectingForecast, summary.months, activeKey]);

  const columnCount = showForecast ? summary.months.length + 1 : summary.months.length;
  const activeYAxisMax = showForecast && forecast ? forecast.yAxisMax : summary.yAxisMax;
  const activeYTicks = showForecast && forecast ? forecast.yTicks : summary.yTicks;
  const yTicksDescending = [...activeYTicks].reverse();

  const totalSeries = useMemo(
    () =>
      buildColumnSeries(
        summary.months.map((m, idx) => ({ columnIndex: idx, value: m.totalTokens })),
        columnCount,
        activeYAxisMax,
      ),
    [summary.months, columnCount, activeYAxisMax],
  );

  const completionSeries = useMemo(
    () =>
      buildColumnSeries(
        summary.months.map((m, idx) => ({ columnIndex: idx, value: m.completionTokens })),
        columnCount,
        activeYAxisMax,
      ),
    [summary.months, columnCount, activeYAxisMax],
  );

  const regressionSeries = useMemo(() => {
    if (!showForecast || !forecast || forecast.regressionPoints.length === 0) {
      return { points: [], linePathD: '', areaPathD: '' };
    }
    return buildColumnSeries(
      forecast.regressionPoints.map((pt) => ({
        columnIndex: pt.monthIndexInWindow,
        value: pt.value,
      })),
      columnCount,
      activeYAxisMax,
    );
  }, [showForecast, forecast, columnCount, activeYAxisMax]);

  const forecastTargetPoint =
    regressionSeries.points.length > 0
      ? regressionSeries.points[regressionSeries.points.length - 1]
      : null;

  const forecastBand = useMemo(() => {
    if (!showForecast || !forecast || !forecastTargetPoint) return null;
    const safeMax = activeYAxisMax > 0 ? activeYAxisMax : 100;
    const topPct =
      (1 - Math.min(1, Math.max(0, forecast.upperBoundTokens / safeMax))) * 100;
    const bottomPct =
      (1 - Math.min(1, Math.max(0, forecast.lowerBoundTokens / safeMax))) * 100;
    return {
      leftPct: (forecastTargetPoint.x / SVG_WIDTH) * 100,
      topPct,
      heightPct: Math.max(0, bottomPct - topPct),
    };
  }, [showForecast, forecast, forecastTargetPoint, activeYAxisMax]);

  const dividerLeftPct = useMemo(() => {
    if (!showForecast || columnCount < 2) return null;
    const padX = SVG_WIDTH / (2 * columnCount);
    const usableWidth = SVG_WIDTH - padX * 2;
    const lastHistX = padX + ((columnCount - 2) / (columnCount - 1)) * usableWidth;
    const forecastX = padX + ((columnCount - 1) / (columnCount - 1)) * usableWidth;
    return (((lastHistX + forecastX) / 2) / SVG_WIDTH) * 100;
  }, [showForecast, columnCount]);

  const plotHeightClass = variant === 'compact' ? 'h-44' : 'h-56';

  if (summary.totalRequests === 0) {
    return (
      <div
        className="px-6 py-10 text-center space-y-3"
        data-testid={forecast ? 'forecast-empty' : 'monthly-trend-empty'}
      >
        <div className="mx-auto max-w-md space-y-1.5">
          <div className="text-sm font-medium text-neutral-200">
            {forecast
              ? 'No historical token usage available for forecasting'
              : 'No token usage recorded over the last 12 months'}
          </div>
          <p className="text-xs text-neutral-400 leading-relaxed">
            {forecast
              ? `Send messages in Chat across your workspace to compute a linear regression forecast for ${forecast.nextFullLabel}.`
              : `Send a message in Chat to track monthly prompt and completion token volume across calendar months (${summary.rangeLabel}).`}
          </p>
        </div>
        {onStartChat && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onStartChat}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Open Chat</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid={showForecast ? 'session-chart-forecast' : 'session-chart-monthly'}>
      {/* Live Month / Forecast Inspector Strip */}
      {isInspectingForecast && forecast ? (
        <div
          data-testid="monthly-trend-inspector"
          className="px-5 py-2.5 border-b border-white/[0.06] bg-[#0e0e0e] flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-amber-300">
              {forecast.nextFullLabel} (Forecast)
            </span>
            <span className="text-neutral-500" aria-hidden="true">
              ·
            </span>
            <span className="text-neutral-300 tabular-nums">
              {forecast.status === 'ready'
                ? `OLS Regression (${forecast.sampleMonthsCount} mo)`
                : '1-month baseline'}
            </span>
            {forecast.upperBoundTokens > forecast.lowerBoundTokens && (
              <>
                <span className="text-neutral-500" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-neutral-400 tabular-nums">
                  Range: {forecast.lowerBoundTokens.toLocaleString()}–
                  {forecast.upperBoundTokens.toLocaleString()}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span className="text-blue-400">
              Est. In: {forecast.estimatedPromptTokens.toLocaleString()}
            </span>
            <span className="text-emerald-400">
              Est. Out: {forecast.estimatedCompletionTokens.toLocaleString()}
            </span>
            <span className="text-amber-300 font-semibold">
              Est. Total: {forecast.estimatedTokens.toLocaleString()}
            </span>
          </div>
        </div>
      ) : (
        activeMonth && (
          <div
            data-testid="monthly-trend-inspector"
            className="px-5 py-2.5 border-b border-white/[0.06] bg-[#0e0e0e] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-semibold text-white">
                {activeMonth.fullLabel}
              </span>
              <span className="text-neutral-500" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-neutral-300 tabular-nums">
                {activeMonth.requests} {activeMonth.requests === 1 ? 'req' : 'reqs'}
              </span>
              {activeMonth.estimatedCostUsd > 0 && (
                <>
                  <span className="text-neutral-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-neutral-400 tabular-nums">
                    ${activeMonth.estimatedCostUsd.toFixed(4)} est.
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span className="text-blue-400">
                In: {activeMonth.promptTokens.toLocaleString()}
              </span>
              <span className="text-emerald-400">
                Out: {activeMonth.completionTokens.toLocaleString()}
              </span>
              <span className="text-white font-semibold">
                Total: {activeMonth.totalTokens.toLocaleString()}
              </span>
            </div>
          </div>
        )
      )}

      {/* 12-Month (+ Optional Forecast) Line Chart */}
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

          {/* Full chart span fits cleanly on both desktop and mobile */}
          <div className="flex-1 min-w-0 pt-2 pb-1">
            <div className="relative w-full">
              <div className={`relative ${plotHeightClass}`}>
                {/* Background Horizontal Gridlines */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex flex-col justify-between"
                >
                  {yTicksDescending.map((tick, idx) => (
                    <div
                      key={`mgrid-${tick}-${idx}`}
                      className={`w-full ${
                        idx === yTicksDescending.length - 1
                          ? 'border-b border-white/15'
                          : 'border-t border-dashed border-white/[0.08]'
                      }`}
                    />
                  ))}
                </div>

                {/* Historical vs Forecast Divider */}
                {dividerLeftPct !== null && (
                  <div
                    aria-hidden="true"
                    style={{ left: `${dividerLeftPct}%` }}
                    className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-amber-400/35"
                  />
                )}

                {/* Confidence Band on Forecast Column */}
                {forecastBand && forecastBand.heightPct > 0 && (
                  <div
                    aria-hidden="true"
                    style={{
                      left: `${forecastBand.leftPct}%`,
                      top: `${forecastBand.topPct}%`,
                      height: `${forecastBand.heightPct}%`,
                    }}
                    className="pointer-events-none absolute w-5 -translate-x-1/2 rounded-md bg-amber-400/15 border border-amber-400/30"
                  />
                )}

                {/* Vertical Guide Line for Active Selection */}
                {(() => {
                  const targetCoord = isInspectingForecast
                    ? forecastTargetPoint
                    : totalSeries.points[
                        summary.months.findIndex((m) => m.monthKey === activeMonth?.monthKey)
                      ];
                  if (!targetCoord) return null;
                  return (
                    <div
                      aria-hidden="true"
                      style={{ left: `${(targetCoord.x / SVG_WIDTH) * 100}%` }}
                      className={`pointer-events-none absolute top-0 bottom-0 w-px -translate-x-1/2 ${
                        isInspectingForecast ? 'bg-amber-400/30' : 'bg-white/15'
                      }`}
                    />
                  );
                })()}

                {/* SVG Trend Lines & Gradient Area (left-to-right sweep reveal) */}
                <motion.div
                  key={showForecast ? 'svg-forecast' : 'svg-monthly'}
                  initial={
                    prefersReducedMotion
                      ? false
                      : { clipPath: 'inset(-8px 100% -8px 0px)', opacity: 0.65 }
                  }
                  animate={{ clipPath: 'inset(-8px -8px -8px 0px)', opacity: 1 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.52, ease: [0.22, 1, 0.36, 1] }
                  }
                  className="absolute inset-0 pointer-events-none"
                >
                  <svg
                    viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                    preserveAspectRatio="none"
                    role="img"
                    aria-label={
                      showForecast && forecast
                        ? `Usage forecasting linear regression chart from ${summary.rangeLabel} to ${forecast.nextFullLabel}`
                        : `Monthly token consumption trend line chart from ${summary.rangeLabel}`
                    }
                    data-testid="monthly-trend-svg"
                    className="w-full h-full overflow-visible pointer-events-none"
                  >
                    <defs>
                      <linearGradient id="monthlyTotalAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>

                    {totalSeries.areaPathD && (
                      <path
                        d={totalSeries.areaPathD}
                        fill="url(#monthlyTotalAreaGrad)"
                      />
                    )}

                    {completionSeries.linePathD && (
                      <path
                        d={completionSeries.linePathD}
                        fill="none"
                        stroke="#34d399"
                        strokeWidth={1.75}
                        strokeDasharray="5 4"
                        vectorEffect="non-scaling-stroke"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.85}
                      />
                    )}

                    {totalSeries.linePathD && (
                      <path
                        d={totalSeries.linePathD}
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth={2.5}
                        vectorEffect="non-scaling-stroke"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        data-testid="monthly-total-line"
                      />
                    )}

                    {showForecast && regressionSeries.linePathD && (
                      <path
                        d={regressionSeries.linePathD}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        strokeDasharray="6 4"
                        vectorEffect="non-scaling-stroke"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        data-testid="forecast-regression-line"
                      />
                    )}
                  </svg>
                </motion.div>

                {/* Historical Month Node Markers */}
                {summary.months.map((month, idx) => {
                  const pt = totalSeries.points[idx];
                  if (!pt) return null;
                  const isActive = !isInspectingForecast && activeMonth?.monthKey === month.monthKey;
                  const hasUsage = month.totalTokens > 0;
                  const dotDelay = prefersReducedMotion ? 0 : Math.min(idx * 0.028, 0.34);

                  return (
                    <button
                      key={month.monthKey}
                      type="button"
                      data-testid="monthly-trend-point"
                      data-month={month.monthKey}
                      data-tokens={month.totalTokens}
                      aria-label={`${month.fullLabel}: ${month.totalTokens.toLocaleString()} tokens (${month.requests} ${month.requests === 1 ? 'request' : 'requests'}, ${month.promptTokens.toLocaleString()} prompt, ${month.completionTokens.toLocaleString()} completion)`}
                      onMouseEnter={() => setHoveredKey(month.monthKey)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onFocus={() => setHoveredKey(month.monthKey)}
                      onBlur={() => setHoveredKey(null)}
                      onClick={() => setSelectedKey(month.monthKey)}
                      style={{
                        left: `${(pt.x / SVG_WIDTH) * 100}%`,
                        top: `${(pt.y / SVG_HEIGHT) * 100}%`,
                      }}
                      className="absolute z-10 w-6 h-6 sm:w-7 sm:h-7 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 cursor-pointer"
                    >
                      <motion.span
                        initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                        animate={{
                          scale: isActive ? 1.25 : 1,
                          opacity: 1,
                        }}
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { duration: 0.22, delay: dotDelay }
                        }
                        className={`block rounded-full transition-colors ${
                          isActive
                            ? 'w-2.5 h-2.5 sm:w-3 sm:h-3 bg-white ring-4 ring-blue-500/40'
                            : hasUsage
                            ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 bg-blue-500 ring-2 ring-[#131313]'
                            : 'w-1.5 h-1.5 sm:w-2 sm:h-2 bg-neutral-700 ring-2 ring-[#131313]'
                        }`}
                      />
                    </button>
                  );
                })}

                {/* Forecast Target Node (Upcoming Month) */}
                {showForecast && forecast && forecastTargetPoint && (
                  <button
                    key={forecast.nextMonthKey}
                    type="button"
                    data-testid="forecast-target-point"
                    data-month={forecast.nextMonthKey}
                    data-tokens={forecast.estimatedTokens}
                    aria-label={`Forecast for ${forecast.nextFullLabel}: estimated ${forecast.estimatedTokens.toLocaleString()} tokens (range ${forecast.lowerBoundTokens.toLocaleString()} to ${forecast.upperBoundTokens.toLocaleString()})`}
                    onMouseEnter={() => setHoveredKey(forecast.nextMonthKey)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onFocus={() => setHoveredKey(forecast.nextMonthKey)}
                    onBlur={() => setHoveredKey(null)}
                    onClick={() => setSelectedKey(forecast.nextMonthKey)}
                    style={{
                      left: `${(forecastTargetPoint.x / SVG_WIDTH) * 100}%`,
                      top: `${(forecastTargetPoint.y / SVG_HEIGHT) * 100}%`,
                    }}
                    className="absolute z-20 w-7 h-7 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
                  >
                    <motion.span
                      initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                      animate={{
                        scale: isInspectingForecast ? 1.25 : 1,
                        opacity: 1,
                      }}
                      transition={
                        prefersReducedMotion ? { duration: 0 } : { duration: 0.28, delay: 0.36 }
                      }
                      className={`block rounded-full border-2 border-amber-400 transition-colors ${
                        isInspectingForecast
                          ? 'w-3 h-3 bg-amber-300 ring-4 ring-amber-400/35'
                          : 'w-2.5 h-2.5 bg-[#131313] ring-2 ring-[#131313]'
                      }`}
                    />
                  </button>
                )}
              </div>

              {/* X-Axis Calendar Month Labels (+ Forecast Month) */}
              <div className="mt-2.5 flex items-center">
                {summary.months.map((month, idx) => {
                  const isActive = !isInspectingForecast && activeMonth?.monthKey === month.monthKey;
                  const showOnMobile = showForecast
                    ? idx === 0 || idx === 3 || idx === 6 || idx === 9
                    : idx === 0 ||
                      idx === summary.months.length - 1 ||
                      (idx % 2 === 0 && idx < summary.months.length - 1);
                  return (
                    <div
                      key={`mx-${month.monthKey}`}
                      className={`flex-1 text-center text-[10px] font-mono tabular-nums whitespace-nowrap ${
                        isActive ? 'text-white font-semibold' : 'text-neutral-500'
                      }`}
                    >
                      <span className="hidden sm:inline">{month.axisLabel}</span>
                      <span className="sm:hidden">
                        {showOnMobile ? month.shortLabel : ''}
                      </span>
                    </div>
                  );
                })}
                {showForecast && forecast && (
                  <div
                    className={`flex-1 text-center text-[10px] font-mono tabular-nums whitespace-nowrap ${
                      isInspectingForecast
                        ? 'text-amber-300 font-semibold'
                        : 'text-amber-400/80'
                    }`}
                  >
                    <span className="hidden sm:inline">{forecast.nextAxisLabel}</span>
                    <span className="sm:hidden">{forecast.nextShortLabel}*</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Chart Legend Footer */}
      <div className="px-5 py-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-500 rounded-full" aria-hidden="true" />
            <span>Total Tokens</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-3 h-0 border-t-2 border-dashed border-emerald-400"
              aria-hidden="true"
            />
            <span>Completion Tokens</span>
          </span>
          {showForecast && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-0 border-t-2 border-dashed border-amber-400"
                aria-hidden="true"
              />
              <span>Linear Regression Forecast</span>
            </span>
          )}
        </div>
        <span className="tabular-nums font-mono" data-testid="forecast-model-readout">
          {showForecast && forecast
            ? forecast.status === 'ready'
              ? `Slope: ${forecast.slopePerMonth > 0 ? '+' : forecast.slopePerMonth < 0 ? '-' : ''}${formatCompactTokens(
                  Math.abs(forecast.slopePerMonth),
                )}/mo · R² = ${forecast.rSquared?.toFixed(2) ?? 'N/A'}`
              : '1-month baseline (add 2+ months for regression)'
            : summary.peakMonth
            ? `Peak: ${summary.peakMonth.shortLabel} ${summary.peakMonth.year} (${formatCompactTokens(
                summary.peakMonth.totalTokens,
              )})`
            : `${summary.rangeLabel}`}
        </span>
      </div>
    </div>
  );
};
