import type { ProviderId, UsageRecord } from '../types';

export type UsageTimeRange = 'session' | 'last_hour' | 'today' | 'all_time';

export interface CumulativeSessionPoint {
  step: number;
  id: string;
  timestamp: number;
  shortLabel: string;
  timeLabel: string;
  provider: ProviderId;
  modelId: string;
  requestPromptTokens: number;
  requestCompletionTokens: number;
  requestTotalTokens: number;
  cumulativePromptTokens: number;
  cumulativeCompletionTokens: number;
  cumulativeTotalTokens: number;
  cumulativeCostUsd: number;
  latencyMs: number;
}

export interface ProviderCumulativeSummary {
  provider: ProviderId;
  label: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  sharePercent: number;
}

export interface SessionTokenSummaryData {
  points: CumulativeSessionPoint[];
  byProvider: ProviderCumulativeSummary[];
  totalRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  avgLatencyMs: number;
  yAxisMax: number;
  yTicks: number[];
}

export interface PeriodDeltaResult {
  status: 'compared' | 'no_baseline' | 'new_activity' | 'not_applicable';
  direction: 'up' | 'down' | 'flat';
  percentChange: number | null;
  previousTokens: number;
  currentTokens: number;
  baselineLabel: string;
  formattedText: string;
}

export interface ModelTokenBreakdownItem {
  key: string;
  provider: ProviderId | 'other';
  providerLabel: string;
  modelId: string;
  displayName: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  sharePercent: number;
  color: string;
}

export interface PieSliceGeometry extends ModelTokenBreakdownItem {
  fraction: number;
  startAngleDeg: number;
  endAngleDeg: number;
  isFullCircle: boolean;
  pathD: string;
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  xai: 'xAI',
  deepseek: 'DeepSeek',
  ollama: 'Ollama',
  webgpu: 'WebGPU',
};

export function getProviderDisplayLabel(provider: ProviderId): string {
  return PROVIDER_LABELS[provider] ?? provider.toUpperCase();
}

/**
 * Isolates usage records belonging to the user's current browser session.
 * Records with an explicit `runtimeSessionId` match against `runtimeSessionId`.
 * Unstamped records (e.g., created concurrently before stamping) are included
 * only if their timestamp is at or after `sessionStartedAt`.
 */
export function filterCurrentSessionUsage(
  records: UsageRecord[],
  runtimeSessionId: string,
  sessionStartedAt: number,
): UsageRecord[] {
  return records.filter((r) => {
    if (r.runtimeSessionId) {
      return r.runtimeSessionId === runtimeSessionId;
    }
    return r.timestamp >= sessionStartedAt;
  });
}

/**
 * Filters usage records by the selected drill-down period.
 * - `session`: active browser session only
 * - `last_hour`: sliding 60-minute window ending at `now`
 * - `today`: from local midnight (00:00:00.000) of `now`
 * - `all_time`: all saved usage records
 */
export function filterUsageByTimeRange(
  records: UsageRecord[],
  timeRange: UsageTimeRange,
  runtimeSessionId: string,
  sessionStartedAt: number,
  now: number = Date.now(),
): UsageRecord[] {
  if (timeRange === 'session') {
    return filterCurrentSessionUsage(records, runtimeSessionId, sessionStartedAt);
  }
  if (timeRange === 'last_hour') {
    const cutoff = now - 60 * 60 * 1000;
    return records.filter((r) => r.timestamp >= cutoff && r.timestamp <= now + 60_000);
  }
  if (timeRange === 'today') {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    return records.filter((r) => r.timestamp >= startOfDay.getTime());
  }
  return records;
}

function sanitizeTokenCount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

export function sumUsageTokens(records: UsageRecord[]): number {
  return records.reduce(
    (sum, r) => sum + sanitizeTokenCount(r.promptTokens) + sanitizeTokenCount(r.completionTokens),
    0,
  );
}

/**
 * Returns records belonging to the immediately preceding comparison window
 * for the active `timeRange`:
 * - `session`: most recent earlier `runtimeSessionId` (or unstamped records prior to `sessionStartedAt`)
 * - `last_hour`: [now - 120m, now - 60m)
 * - `today`: local yesterday [startOfYesterday, startOfToday)
 * - `all_time`: none (not applicable)
 */
export function filterPreviousPeriodUsage(
  records: UsageRecord[],
  timeRange: UsageTimeRange,
  runtimeSessionId: string,
  sessionStartedAt: number,
  now: number = Date.now(),
): UsageRecord[] {
  if (timeRange === 'all_time') {
    return [];
  }
  if (timeRange === 'last_hour') {
    const end = now - 60 * 60 * 1000;
    const start = now - 120 * 60 * 1000;
    return records.filter((r) => r.timestamp >= start && r.timestamp < end);
  }
  if (timeRange === 'today') {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);
    return records.filter(
      (r) =>
        r.timestamp >= startOfYesterday.getTime() &&
        r.timestamp < startOfToday.getTime(),
    );
  }

  // 'session': find the immediately preceding session
  const priorRecords = records.filter((r) =>
    r.runtimeSessionId
      ? r.runtimeSessionId !== runtimeSessionId
      : r.timestamp < sessionStartedAt,
  );
  if (priorRecords.length === 0) return [];

  const latestPrior = priorRecords.reduce((latest, cur) =>
    cur.timestamp > latest.timestamp ? cur : latest,
  );

  if (latestPrior.runtimeSessionId) {
    return priorRecords.filter(
      (r) => r.runtimeSessionId === latestPrior.runtimeSessionId,
    );
  }
  return priorRecords.filter((r) => !r.runtimeSessionId);
}

/**
 * Computes the percentage change in cumulative token consumption compared to the
 * immediately preceding period without dividing by zero or fabricating baselines.
 */
export function computePeriodTokenDelta(
  records: UsageRecord[],
  timeRange: UsageTimeRange,
  runtimeSessionId: string,
  sessionStartedAt: number,
  now: number = Date.now(),
): PeriodDeltaResult {
  const currentRecords = filterUsageByTimeRange(
    records,
    timeRange,
    runtimeSessionId,
    sessionStartedAt,
    now,
  );
  const currentTokens = sumUsageTokens(currentRecords);

  if (timeRange === 'all_time') {
    return {
      status: 'not_applicable',
      direction: 'flat',
      percentChange: null,
      previousTokens: 0,
      currentTokens,
      baselineLabel: 'full history',
      formattedText: 'Full recorded history',
    };
  }

  const baselineLabel =
    timeRange === 'session'
      ? 'previous session'
      : timeRange === 'last_hour'
      ? 'previous hour'
      : 'yesterday';

  const previousRecords = filterPreviousPeriodUsage(
    records,
    timeRange,
    runtimeSessionId,
    sessionStartedAt,
    now,
  );
  const previousTokens = sumUsageTokens(previousRecords);

  if (previousTokens === 0) {
    if (currentTokens === 0) {
      return {
        status: 'no_baseline',
        direction: 'flat',
        percentChange: null,
        previousTokens: 0,
        currentTokens: 0,
        baselineLabel,
        formattedText: `No ${baselineLabel} data`,
      };
    }
    return {
      status: 'new_activity',
      direction: 'up',
      percentChange: null,
      previousTokens: 0,
      currentTokens,
      baselineLabel,
      formattedText: `New · 0 in ${baselineLabel}`,
    };
  }

  const rawPct = ((currentTokens - previousTokens) / previousTokens) * 100;
  const percentChange =
    Math.abs(rawPct) > 0 && Math.abs(rawPct) < 1
      ? Number(rawPct.toFixed(1))
      : Math.round(rawPct);

  const direction: 'up' | 'down' | 'flat' =
    percentChange > 0 ? 'up' : percentChange < 0 ? 'down' : 'flat';
  const sign = percentChange > 0 ? '+' : '';

  return {
    status: 'compared',
    direction,
    percentChange,
    previousTokens,
    currentTokens,
    baselineLabel,
    formattedText: `${sign}${percentChange}% from ${baselineLabel}`,
  };
}

/**
 * Computes rounded upper Y-axis ceiling and 4 evenly spaced ticks (0, 25%, 50%, 75%, 100%).
 */
export function computeNiceAxisScale(maxValue: number): {
  yAxisMax: number;
  yTicks: number[];
} {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { yAxisMax: 100, yTicks: [0, 25, 50, 75, 100] };
  }

  const rawStep = maxValue / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;

  let niceNormalized = 1;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 1.5) niceNormalized = 1.5;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 3) niceNormalized = 3;
  else if (normalized <= 4) niceNormalized = 4;
  else if (normalized <= 5) niceNormalized = 5;
  else if (normalized <= 6) niceNormalized = 6;
  else if (normalized <= 8) niceNormalized = 8;
  else niceNormalized = 10;

  const step = Math.max(1, Math.ceil(niceNormalized * magnitude));
  const yAxisMax = step * 4;
  return {
    yAxisMax,
    yTicks: [0, step, step * 2, step * 3, yAxisMax],
  };
}

export function formatCompactTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(value));
}

function formatTimeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '--:--';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Builds chronological cumulative token bars and per-provider summaries
 * for the active session.
 */
export function buildCumulativeSessionChartData(
  sessionRecords: UsageRecord[],
): SessionTokenSummaryData {
  const ordered = [...sessionRecords].sort((a, b) => a.timestamp - b.timestamp);

  let runningPrompt = 0;
  let runningCompletion = 0;
  let runningCost = 0;
  let totalLatency = 0;

  const providerMap = new Map<
    ProviderId,
    {
      requests: number;
      promptTokens: number;
      completionTokens: number;
      estimatedCostUsd: number;
    }
  >();

  const points: CumulativeSessionPoint[] = ordered.map((record, idx) => {
    const promptTokens = sanitizeTokenCount(record.promptTokens);
    const completionTokens = sanitizeTokenCount(record.completionTokens);
    const requestTotal = promptTokens + completionTokens;
    const cost = Number.isFinite(record.estimatedCostUsd) && record.estimatedCostUsd > 0
      ? record.estimatedCostUsd
      : 0;
    const latency = Number.isFinite(record.latencyMs) && record.latencyMs > 0
      ? Math.round(record.latencyMs)
      : 0;

    runningPrompt += promptTokens;
    runningCompletion += completionTokens;
    runningCost += cost;
    totalLatency += latency;

    const existingProv = providerMap.get(record.provider) ?? {
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
    };
    existingProv.requests += 1;
    existingProv.promptTokens += promptTokens;
    existingProv.completionTokens += completionTokens;
    existingProv.estimatedCostUsd += cost;
    providerMap.set(record.provider, existingProv);

    return {
      step: idx + 1,
      id: record.id,
      timestamp: record.timestamp,
      shortLabel: `#${idx + 1}`,
      timeLabel: formatTimeLabel(record.timestamp),
      provider: record.provider,
      modelId: record.modelId,
      requestPromptTokens: promptTokens,
      requestCompletionTokens: completionTokens,
      requestTotalTokens: requestTotal,
      cumulativePromptTokens: runningPrompt,
      cumulativeCompletionTokens: runningCompletion,
      cumulativeTotalTokens: runningPrompt + runningCompletion,
      cumulativeCostUsd: runningCost,
      latencyMs: latency,
    };
  });

  const totalTokens = runningPrompt + runningCompletion;
  const byProvider: ProviderCumulativeSummary[] = Array.from(providerMap.entries())
    .map(([provider, stats]) => {
      const provTotal = stats.promptTokens + stats.completionTokens;
      return {
        provider,
        label: getProviderDisplayLabel(provider),
        requests: stats.requests,
        promptTokens: stats.promptTokens,
        completionTokens: stats.completionTokens,
        totalTokens: provTotal,
        estimatedCostUsd: stats.estimatedCostUsd,
        sharePercent: totalTokens > 0 ? Math.round((provTotal / totalTokens) * 100) : 0,
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests);

  const { yAxisMax, yTicks } = computeNiceAxisScale(totalTokens);

  return {
    points,
    byProvider,
    totalRequests: points.length,
    totalPromptTokens: runningPrompt,
    totalCompletionTokens: runningCompletion,
    totalTokens,
    totalCostUsd: runningCost,
    avgLatencyMs: points.length > 0 ? Math.round(totalLatency / points.length) : 0,
    yAxisMax,
    yTicks,
  };
}

export const MODEL_PIE_PALETTE = [
  '#3b82f6', // Blue
  '#34d399', // Emerald
  '#a855f7', // Violet
  '#f59e0b', // Amber
  '#06b6d4', // Cyan
  '#f43f5e', // Rose
];

/**
 * Aggregates token consumption by specific `(provider, modelId)` pair, sorted
 * descending by total tokens. Groups any tail beyond `maxNamedSlices` into
 * `'Other Models'` so the pie remains legible.
 */
export function buildModelBreakdown(
  records: UsageRecord[],
  maxNamedSlices: number = 5,
): ModelTokenBreakdownItem[] {
  if (records.length === 0) return [];

  const modelMap = new Map<
    string,
    {
      provider: ProviderId;
      modelId: string;
      requests: number;
      promptTokens: number;
      completionTokens: number;
    }
  >();

  for (const r of records) {
    const promptTokens = sanitizeTokenCount(r.promptTokens);
    const completionTokens = sanitizeTokenCount(r.completionTokens);
    const key = `${r.provider}::${r.modelId}`;
    const existing = modelMap.get(key) ?? {
      provider: r.provider,
      modelId: r.modelId,
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
    };
    existing.requests += 1;
    existing.promptTokens += promptTokens;
    existing.completionTokens += completionTokens;
    modelMap.set(key, existing);
  }

  const sorted = Array.from(modelMap.entries())
    .map(([key, stats]) => ({
      key,
      ...stats,
      totalTokens: stats.promptTokens + stats.completionTokens,
    }))
    .sort(
      (a, b) =>
        b.totalTokens - a.totalTokens ||
        b.requests - a.requests ||
        a.modelId.localeCompare(b.modelId),
    );

  const grandTotalTokens = sorted.reduce((sum, item) => sum + item.totalTokens, 0);
  const safeCap = Math.max(1, maxNamedSlices);

  const head = sorted.slice(0, safeCap);
  const tail = sorted.slice(safeCap);

  const items: ModelTokenBreakdownItem[] = head.map((item, idx) => ({
    key: item.key,
    provider: item.provider,
    providerLabel: getProviderDisplayLabel(item.provider),
    modelId: item.modelId,
    displayName: item.modelId,
    requests: item.requests,
    promptTokens: item.promptTokens,
    completionTokens: item.completionTokens,
    totalTokens: item.totalTokens,
    sharePercent:
      grandTotalTokens > 0
        ? Math.round((item.totalTokens / grandTotalTokens) * 1000) / 10
        : 0,
    color: MODEL_PIE_PALETTE[idx % MODEL_PIE_PALETTE.length],
  }));

  if (tail.length > 0) {
    const tailStats = tail.reduce(
      (acc, cur) => ({
        requests: acc.requests + cur.requests,
        promptTokens: acc.promptTokens + cur.promptTokens,
        completionTokens: acc.completionTokens + cur.completionTokens,
        totalTokens: acc.totalTokens + cur.totalTokens,
      }),
      { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    );

    items.push({
      key: 'other::models',
      provider: 'other',
      providerLabel: 'Multiple',
      modelId: `${tail.length} more`,
      displayName: `Other Models (${tail.length})`,
      requests: tailStats.requests,
      promptTokens: tailStats.promptTokens,
      completionTokens: tailStats.completionTokens,
      totalTokens: tailStats.totalTokens,
      sharePercent:
        grandTotalTokens > 0
          ? Math.round((tailStats.totalTokens / grandTotalTokens) * 1000) / 10
          : 0,
      color: MODEL_PIE_PALETTE[safeCap % MODEL_PIE_PALETTE.length],
    });
  }

  return items;
}

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Number((cx + radius * Math.cos(rad)).toFixed(3)),
    y: Number((cy + radius * Math.sin(rad)).toFixed(3)),
  };
}

/**
 * Computes clockwise SVG pie slice paths starting from 12 o'clock (-90°).
 * Excludes 0-token items from geometric arcs to avoid degenerate slices.
 */
export function buildModelPieSlices(
  items: ModelTokenBreakdownItem[],
  cx: number = 80,
  cy: number = 80,
  radius: number = 68,
): PieSliceGeometry[] {
  const positiveItems = items.filter((item) => item.totalTokens > 0);
  const totalTokens = positiveItems.reduce((sum, item) => sum + item.totalTokens, 0);
  if (totalTokens <= 0) return [];

  let currentAngle = -90;
  return positiveItems.map((item) => {
    const fraction = item.totalTokens / totalTokens;
    const sweepDeg = fraction * 360;
    const startAngleDeg = currentAngle;
    const endAngleDeg = currentAngle + sweepDeg;
    currentAngle = endAngleDeg;

    const isFullCircle = fraction >= 0.9999;
    if (isFullCircle) {
      return {
        ...item,
        fraction: 1,
        startAngleDeg: -90,
        endAngleDeg: 270,
        isFullCircle: true,
        pathD: '',
      };
    }

    const start = polarToCartesian(cx, cy, radius, startAngleDeg);
    const end = polarToCartesian(cx, cy, radius, endAngleDeg);
    const largeArcFlag = sweepDeg > 180 ? 1 : 0;
    const pathD = `M ${cx} ${cy} L ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x} ${end.y} Z`;

    return {
      ...item,
      fraction,
      startAngleDeg,
      endAngleDeg,
      isFullCircle: false,
      pathD,
    };
  });
}

export interface MonthlyTokenPoint {
  monthKey: string;
  year: number;
  monthIndex: number;
  shortLabel: string;
  axisLabel: string;
  fullLabel: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface MonthlyTrendSummaryData {
  months: MonthlyTokenPoint[];
  recordsInWindow: UsageRecord[];
  totalRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  activeMonthsCount: number;
  peakMonth: MonthlyTokenPoint | null;
  momDelta: PeriodDeltaResult;
  yAxisMax: number;
  yTicks: number[];
  rangeLabel: string;
}

export interface LineChartCoordinate {
  index: number;
  x: number;
  y: number;
  value: number;
}

export interface LineChartSeriesGeometry {
  points: LineChartCoordinate[];
  linePathD: string;
  areaPathD: string;
  baselineY: number;
}

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const FULL_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Aggregates token consumption by local calendar month across the trailing
 * `monthCount` calendar months (default 12), filling inactive months with 0.
 */
export function buildMonthlyTrendChartData(
  records: UsageRecord[],
  now: number = Date.now(),
  monthCount: number = 12,
): MonthlyTrendSummaryData {
  const safeCount = Math.max(1, Math.round(monthCount));
  const anchor = new Date(Number.isFinite(now) ? now : Date.now());
  const endYear = anchor.getFullYear();
  const endMonth = anchor.getMonth();

  const months: MonthlyTokenPoint[] = [];
  const monthMap = new Map<string, MonthlyTokenPoint>();

  for (let offset = safeCount - 1; offset >= 0; offset -= 1) {
    const d = new Date(endYear, endMonth - offset, 1, 0, 0, 0, 0);
    const year = d.getFullYear();
    const monthIndex = d.getMonth();
    const monthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const shortName = SHORT_MONTH_NAMES[monthIndex];
    const shortYear = String(year).slice(-2);
    const showYear = offset === safeCount - 1 || offset === 0 || monthIndex === 0;

    const bucket: MonthlyTokenPoint = {
      monthKey,
      year,
      monthIndex,
      shortLabel: shortName,
      axisLabel: showYear ? `${shortName} '${shortYear}` : shortName,
      fullLabel: `${FULL_MONTH_NAMES[monthIndex]} ${year}`,
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };

    months.push(bucket);
    monthMap.set(monthKey, bucket);
  }

  const recordsInWindow: UsageRecord[] = [];
  let totalRequests = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalCostUsd = 0;

  for (const record of records) {
    if (!Number.isFinite(record.timestamp)) continue;
    const d = new Date(record.timestamp);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const bucket = monthMap.get(key);
    if (!bucket) continue;

    const promptTokens = sanitizeTokenCount(record.promptTokens);
    const completionTokens = sanitizeTokenCount(record.completionTokens);
    const total = promptTokens + completionTokens;
    const cost =
      Number.isFinite(record.estimatedCostUsd) && record.estimatedCostUsd > 0
        ? record.estimatedCostUsd
        : 0;

    bucket.requests += 1;
    bucket.promptTokens += promptTokens;
    bucket.completionTokens += completionTokens;
    bucket.totalTokens += total;
    bucket.estimatedCostUsd += cost;

    recordsInWindow.push(record);
    totalRequests += 1;
    totalPromptTokens += promptTokens;
    totalCompletionTokens += completionTokens;
    totalCostUsd += cost;
  }

  const totalTokens = totalPromptTokens + totalCompletionTokens;
  const activeMonthsCount = months.filter((m) => m.requests > 0).length;
  const peakMonth =
    months.reduce<MonthlyTokenPoint | null>((best, cur) => {
      if (cur.totalTokens <= 0) return best;
      if (!best || cur.totalTokens > best.totalTokens) return cur;
      return best;
    }, null);

  const maxMonthlyTokens = Math.max(0, ...months.map((m) => m.totalTokens));
  const { yAxisMax, yTicks } = computeNiceAxisScale(maxMonthlyTokens);

  // Month-over-month delta: current month vs immediately preceding month
  const currentMonthBucket = months[months.length - 1];
  const prevMonthBucket = months.length >= 2 ? months[months.length - 2] : null;
  const momDelta: PeriodDeltaResult = (() => {
    if (!prevMonthBucket) {
      return {
        status: 'not_applicable',
        direction: 'flat',
        percentChange: null,
        previousTokens: 0,
        currentTokens: currentMonthBucket.totalTokens,
        baselineLabel: 'prior month',
        formattedText: 'Current month',
      };
    }

    const prevLabel = `${prevMonthBucket.shortLabel} ${prevMonthBucket.year}`;
    const currTok = currentMonthBucket.totalTokens;
    const prevTok = prevMonthBucket.totalTokens;

    if (prevTok === 0) {
      if (currTok === 0) {
        return {
          status: 'no_baseline',
          direction: 'flat',
          percentChange: null,
          previousTokens: 0,
          currentTokens: 0,
          baselineLabel: prevLabel,
          formattedText: `No ${prevMonthBucket.shortLabel} data`,
        };
      }
      return {
        status: 'new_activity',
        direction: 'up',
        percentChange: null,
        previousTokens: 0,
        currentTokens: currTok,
        baselineLabel: prevLabel,
        formattedText: `New · 0 in ${prevMonthBucket.shortLabel}`,
      };
    }

    const rawPct = ((currTok - prevTok) / prevTok) * 100;
    const percentChange =
      Math.abs(rawPct) > 0 && Math.abs(rawPct) < 1
        ? Number(rawPct.toFixed(1))
        : Math.round(rawPct);
    const direction: 'up' | 'down' | 'flat' =
      percentChange > 0 ? 'up' : percentChange < 0 ? 'down' : 'flat';
    const sign = percentChange > 0 ? '+' : '';

    return {
      status: 'compared',
      direction,
      percentChange,
      previousTokens: prevTok,
      currentTokens: currTok,
      baselineLabel: prevLabel,
      formattedText: `${sign}${percentChange}% vs ${prevMonthBucket.shortLabel}`,
    };
  })();

  const first = months[0];
  const last = months[months.length - 1];
  const rangeLabel = `${first.shortLabel} ${first.year} – ${last.shortLabel} ${last.year}`;

  return {
    months,
    recordsInWindow,
    totalRequests,
    totalPromptTokens,
    totalCompletionTokens,
    totalTokens,
    totalCostUsd,
    activeMonthsCount,
    peakMonth,
    momDelta,
    yAxisMax,
    yTicks,
    rangeLabel,
  };
}

/**
 * Generates deterministic SVG line and closed area-under-line path strings
 * from an ordered series of values and an upper Y-axis bound.
 */
export function buildLineChartSeriesGeometry(
  values: number[],
  yAxisMax: number,
  width: number = 640,
  height: number = 196,
  padX: number = 22,
  padTop: number = 14,
  padBottom: number = 12,
): LineChartSeriesGeometry {
  const baselineY = Number((height - padBottom).toFixed(2));
  if (values.length === 0) {
    return {
      points: [],
      linePathD: '',
      areaPathD: '',
      baselineY,
    };
  }

  const safeMax = yAxisMax > 0 && Number.isFinite(yAxisMax) ? yAxisMax : 100;
  const usableWidth = Math.max(1, width - padX * 2);
  const usableHeight = Math.max(1, baselineY - padTop);

  const points: LineChartCoordinate[] = values.map((rawVal, index) => {
    const val = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0;
    const x =
      values.length === 1
        ? Number((width / 2).toFixed(2))
        : Number((padX + (index / (values.length - 1)) * usableWidth).toFixed(2));
    const ratio = Math.min(1, val / safeMax);
    const y = Number((baselineY - ratio * usableHeight).toFixed(2));
    return { index, x, y, value: val };
  });

  const linePathD = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
    .join(' ');

  const first = points[0];
  const last = points[points.length - 1];
  const areaPathD = `M ${first.x} ${baselineY} ${points
    .map((pt) => `L ${pt.x} ${pt.y}`)
    .join(' ')} L ${last.x} ${baselineY} Z`;

  return {
    points,
    linePathD,
    areaPathD,
    baselineY,
  };
}

export interface MonthlyForecastRegressionPoint {
  monthIndexInWindow: number; // 0..11 for historical months, 12 for upcoming forecast month
  monthKey: string;
  value: number;
}

export interface MonthlyUsageForecast {
  status: 'ready' | 'insufficient_regression' | 'no_data';
  nextMonthKey: string;
  nextShortLabel: string;
  nextAxisLabel: string;
  nextFullLabel: string;
  estimatedTokens: number;
  estimatedPromptTokens: number;
  estimatedCompletionTokens: number;
  lowerBoundTokens: number;
  upperBoundTokens: number;
  slopePerMonth: number;
  intercept: number;
  rSquared: number | null;
  trendDirection: 'increasing' | 'decreasing' | 'stable';
  sampleMonthsCount: number;
  firstActiveLabel: string | null;
  lastActiveLabel: string | null;
  regressionPoints: MonthlyForecastRegressionPoint[];
  yAxisMax: number;
  yTicks: number[];
}

function fitSimpleLinearRegression(values: number[]): {
  slope: number;
  intercept: number;
  ssRes: number;
  ssTot: number;
} {
  const n = values.length;
  if (n === 0) {
    return { slope: 0, intercept: 0, ssRes: 0, ssTot: 0 };
  }
  if (n === 1) {
    return { slope: 0, intercept: values[0], ssRes: 0, ssTot: 0 };
  }

  const xMean = (n - 1) / 2;
  const yMean = values.reduce((sum, v) => sum + v, 0) / n;

  let sxx = 0;
  let sxy = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - xMean;
    const dy = values[i] - yMean;
    sxx += dx * dx;
    sxy += dx * dy;
    ssTot += dy * dy;
  }

  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = yMean - slope * xMean;

  let ssRes = 0;
  for (let i = 0; i < n; i += 1) {
    const predicted = slope * i + intercept;
    const err = values[i] - predicted;
    ssRes += err * err;
  }

  return { slope, intercept, ssRes, ssTot };
}

/**
 * Estimates next calendar month's token consumption using Ordinary Least Squares
 * (OLS) linear regression over the active historical monthly window (from the first
 * active month inside the trailing 12-month span through the current month).
 */
export function buildMonthlyUsageForecast(
  records: UsageRecord[],
  now: number = Date.now(),
  monthCount: number = 12,
): MonthlyUsageForecast {
  const monthlySummary = buildMonthlyTrendChartData(records, now, monthCount);
  const months = monthlySummary.months;
  const anchor = new Date(Number.isFinite(now) ? now : Date.now());
  const nextDate = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1, 0, 0, 0, 0);
  const nextYear = nextDate.getFullYear();
  const nextMonthIdx = nextDate.getMonth();
  const nextMonthKey = `${nextYear}-${String(nextMonthIdx + 1).padStart(2, '0')}`;
  const nextShortLabel = SHORT_MONTH_NAMES[nextMonthIdx];
  const nextAxisLabel = `${nextShortLabel} '${String(nextYear).slice(-2)}*`;
  const nextFullLabel = `${FULL_MONTH_NAMES[nextMonthIdx]} ${nextYear}`;

  const firstActiveIdx = months.findIndex((m) => m.requests > 0 || m.totalTokens > 0);
  if (firstActiveIdx === -1) {
    return {
      status: 'no_data',
      nextMonthKey,
      nextShortLabel,
      nextAxisLabel,
      nextFullLabel,
      estimatedTokens: 0,
      estimatedPromptTokens: 0,
      estimatedCompletionTokens: 0,
      lowerBoundTokens: 0,
      upperBoundTokens: 0,
      slopePerMonth: 0,
      intercept: 0,
      rSquared: null,
      trendDirection: 'stable',
      sampleMonthsCount: 0,
      firstActiveLabel: null,
      lastActiveLabel: null,
      regressionPoints: [],
      yAxisMax: monthlySummary.yAxisMax,
      yTicks: monthlySummary.yTicks,
    };
  }

  const activeSpan = months.slice(firstActiveIdx);
  const n = activeSpan.length;
  const firstActiveLabel = `${activeSpan[0].shortLabel} ${activeSpan[0].year}`;
  const lastActiveLabel = `${activeSpan[n - 1].shortLabel} ${activeSpan[n - 1].year}`;

  if (n === 1) {
    const baseTotal = activeSpan[0].totalTokens;
    const basePrompt = activeSpan[0].promptTokens;
    const baseCompletion = activeSpan[0].completionTokens;
    const { yAxisMax, yTicks } = computeNiceAxisScale(
      Math.max(monthlySummary.yAxisMax, baseTotal),
    );
    return {
      status: 'insufficient_regression',
      nextMonthKey,
      nextShortLabel,
      nextAxisLabel,
      nextFullLabel,
      estimatedTokens: baseTotal,
      estimatedPromptTokens: basePrompt,
      estimatedCompletionTokens: baseCompletion,
      lowerBoundTokens: baseTotal,
      upperBoundTokens: baseTotal,
      slopePerMonth: 0,
      intercept: baseTotal,
      rSquared: null,
      trendDirection: 'stable',
      sampleMonthsCount: 1,
      firstActiveLabel,
      lastActiveLabel,
      regressionPoints: [
        {
          monthIndexInWindow: firstActiveIdx,
          monthKey: activeSpan[0].monthKey,
          value: baseTotal,
        },
        {
          monthIndexInWindow: months.length,
          monthKey: nextMonthKey,
          value: baseTotal,
        },
      ],
      yAxisMax,
      yTicks,
    };
  }

  const totalSeries = activeSpan.map((m) => m.totalTokens);
  const promptSeries = activeSpan.map((m) => m.promptTokens);
  const completionSeries = activeSpan.map((m) => m.completionTokens);

  const totalFit = fitSimpleLinearRegression(totalSeries);
  const promptFit = fitSimpleLinearRegression(promptSeries);
  const completionFit = fitSimpleLinearRegression(completionSeries);

  const rawForecast = totalFit.slope * n + totalFit.intercept;
  const estimatedTokens = Math.max(0, Math.round(rawForecast));

  const rawPrompt = Math.max(0, promptFit.slope * n + promptFit.intercept);
  const rawCompletion = Math.max(0, completionFit.slope * n + completionFit.intercept);
  const rawSplitSum = rawPrompt + rawCompletion;

  let estimatedPromptTokens = 0;
  let estimatedCompletionTokens = 0;
  if (estimatedTokens > 0) {
    if (rawSplitSum > 0) {
      estimatedPromptTokens = Math.round((rawPrompt / rawSplitSum) * estimatedTokens);
      estimatedCompletionTokens = Math.max(0, estimatedTokens - estimatedPromptTokens);
    } else {
      const spanPromptSum = promptSeries.reduce((a, b) => a + b, 0);
      const spanTotalSum = totalSeries.reduce((a, b) => a + b, 0);
      const promptRatio = spanTotalSum > 0 ? spanPromptSum / spanTotalSum : 0.5;
      estimatedPromptTokens = Math.round(estimatedTokens * promptRatio);
      estimatedCompletionTokens = Math.max(0, estimatedTokens - estimatedPromptTokens);
    }
  }

  const rSquared =
    totalFit.ssTot > 0
      ? Number(Math.max(0, Math.min(1, 1 - totalFit.ssRes / totalFit.ssTot)).toFixed(3))
      : 1;

  // Standard prediction error at x = n for confidence band
  const xMean = (n - 1) / 2;
  let sxx = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - xMean;
    sxx += dx * dx;
  }
  const margin =
    n > 2 && sxx > 0
      ? Math.sqrt(totalFit.ssRes / (n - 2)) *
        Math.sqrt(1 + 1 / n + Math.pow(n - xMean, 2) / sxx)
      : 0;

  const lowerBoundTokens = Math.max(0, Math.round(rawForecast - margin));
  const upperBoundTokens = Math.max(estimatedTokens, Math.round(rawForecast + margin));

  const slopePerMonth = Math.round(totalFit.slope);
  const trendDirection: 'increasing' | 'decreasing' | 'stable' =
    slopePerMonth > 0 ? 'increasing' : slopePerMonth < 0 ? 'decreasing' : 'stable';

  const regressionPoints: MonthlyForecastRegressionPoint[] = activeSpan.map((m, idx) => ({
    monthIndexInWindow: firstActiveIdx + idx,
    monthKey: m.monthKey,
    value: Math.max(0, Math.round(totalFit.slope * idx + totalFit.intercept)),
  }));
  regressionPoints.push({
    monthIndexInWindow: months.length,
    monthKey: nextMonthKey,
    value: estimatedTokens,
  });

  const maxVisibleValue = Math.max(
    monthlySummary.yAxisMax > 0 ? Math.max(...months.map((m) => m.totalTokens)) : 0,
    upperBoundTokens,
    estimatedTokens,
  );
  const { yAxisMax, yTicks } = computeNiceAxisScale(maxVisibleValue);

  return {
    status: 'ready',
    nextMonthKey,
    nextShortLabel,
    nextAxisLabel,
    nextFullLabel,
    estimatedTokens,
    estimatedPromptTokens,
    estimatedCompletionTokens,
    lowerBoundTokens,
    upperBoundTokens,
    slopePerMonth,
    intercept: Math.round(totalFit.intercept),
    rSquared,
    trendDirection,
    sampleMonthsCount: n,
    firstActiveLabel,
    lastActiveLabel,
    regressionPoints,
    yAxisMax,
    yTicks,
  };
}

export type BudgetHealthStatus = 'unset' | 'healthy' | 'warning' | 'critical' | 'exceeded';

export interface MonthlyUsageBudgetStatus {
  monthKey: string;
  monthLabel: string;
  hasLimit: boolean;
  limitTokens: number | null;
  usedTokens: number;
  usedPromptTokens: number;
  usedCompletionTokens: number;
  requestsCount: number;
  remainingTokens: number | null;
  overageTokens: number;
  percentUsed: number;
  barFillPercent: number;
  status: BudgetHealthStatus;
  daysRemainingInMonth: number;
}

/**
 * Computes current calendar-month token usage against the user's configured
 * monthly token limit, deriving remaining quota, overage, percentage fill,
 * and threshold health status (`healthy`, `warning` >=75%, `critical` >=90%, `exceeded` >100%).
 */
export function computeMonthlyUsageBudgetStatus(
  records: UsageRecord[],
  budgetLimitTokens: number | null | undefined,
  now: number = Date.now(),
): MonthlyUsageBudgetStatus {
  const anchor = new Date(Number.isFinite(now) ? now : Date.now());
  const year = anchor.getFullYear();
  const monthIdx = anchor.getMonth();
  const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const monthLabel = `${FULL_MONTH_NAMES[monthIdx]} ${year}`;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const daysRemainingInMonth = Math.max(0, daysInMonth - anchor.getDate());

  let usedPromptTokens = 0;
  let usedCompletionTokens = 0;
  let requestsCount = 0;

  for (const record of records) {
    if (!Number.isFinite(record.timestamp)) continue;
    const d = new Date(record.timestamp);
    if (Number.isNaN(d.getTime())) continue;
    if (d.getFullYear() === year && d.getMonth() === monthIdx) {
      usedPromptTokens += sanitizeTokenCount(record.promptTokens);
      usedCompletionTokens += sanitizeTokenCount(record.completionTokens);
      requestsCount += 1;
    }
  }

  const usedTokens = usedPromptTokens + usedCompletionTokens;
  const limitTokens =
    typeof budgetLimitTokens === 'number' &&
    Number.isFinite(budgetLimitTokens) &&
    budgetLimitTokens > 0
      ? Math.round(budgetLimitTokens)
      : null;

  if (limitTokens === null) {
    return {
      monthKey,
      monthLabel,
      hasLimit: false,
      limitTokens: null,
      usedTokens,
      usedPromptTokens,
      usedCompletionTokens,
      requestsCount,
      remainingTokens: null,
      overageTokens: 0,
      percentUsed: 0,
      barFillPercent: 0,
      status: 'unset',
      daysRemainingInMonth,
    };
  }

  const rawPercent = (usedTokens / limitTokens) * 100;
  const percentUsed =
    rawPercent > 0 && rawPercent < 0.1
      ? Number(rawPercent.toFixed(1))
      : Math.round(rawPercent * 10) / 10;
  const barFillPercent = Math.min(100, Math.max(0, Number(rawPercent.toFixed(2))));
  const remainingTokens = Math.max(0, limitTokens - usedTokens);
  const overageTokens = Math.max(0, usedTokens - limitTokens);

  let status: BudgetHealthStatus = 'healthy';
  if (usedTokens > limitTokens) {
    status = 'exceeded';
  } else if (rawPercent >= 90) {
    status = 'critical';
  } else if (rawPercent >= 75) {
    status = 'warning';
  }

  return {
    monthKey,
    monthLabel,
    hasLimit: true,
    limitTokens,
    usedTokens,
    usedPromptTokens,
    usedCompletionTokens,
    requestsCount,
    remainingTokens,
    overageTokens,
    percentUsed,
    barFillPercent,
    status,
    daysRemainingInMonth,
  };
}



