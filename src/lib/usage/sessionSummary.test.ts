import test from 'node:test';
import assert from 'node:assert/strict';
import type { UsageRecord } from '../types';
import {
  buildCumulativeSessionChartData,
  buildLineChartSeriesGeometry,
  buildModelBreakdown,
  buildModelPieSlices,
  buildMonthlyTrendChartData,
  buildMonthlyUsageForecast,
  computeMonthlyUsageBudgetStatus,
  computeNiceAxisScale,
  computePeriodTokenDelta,
  filterCurrentSessionUsage,
  filterUsageByTimeRange,
  formatCompactTokens,
} from './sessionSummary';

function makeRecord(overrides: Partial<UsageRecord> & { id: string; timestamp: number }): UsageRecord {
  return {
    provider: 'gemini',
    modelId: 'gemini-4-hydrogen',
    promptTokens: 100,
    completionTokens: 50,
    estimatedCostUsd: 0,
    latencyMs: 320,
    mode: 'free_cloud',
    ...overrides,
  };
}

test('filterCurrentSessionUsage isolates current runtime session from historical localStorage entries', () => {
  const sessionStartedAt = 1_700_000_010_000;
  const records: UsageRecord[] = [
    makeRecord({ id: 'old_1', timestamp: 1_700_000_000_000, runtimeSessionId: 'rt_yesterday' }),
    makeRecord({ id: 'old_unstamped', timestamp: 1_700_000_005_000 }),
    makeRecord({ id: 'curr_1', timestamp: 1_700_000_012_000, runtimeSessionId: 'rt_today' }),
    makeRecord({ id: 'curr_unstamped', timestamp: 1_700_000_015_000 }),
  ];

  const filtered = filterCurrentSessionUsage(records, 'rt_today', sessionStartedAt);
  assert.deepEqual(
    filtered.map((r) => r.id),
    ['curr_1', 'curr_unstamped'],
  );
});

test('buildCumulativeSessionChartData sorts chronologically and accumulates prompt + completion tokens monotonically', () => {
  const records: UsageRecord[] = [
    // Deliberately unsorted (newest first, as App.tsx prepends records)
    makeRecord({
      id: 'r3',
      timestamp: 3000,
      provider: 'openai',
      modelId: 'gpt-4o',
      promptTokens: 400,
      completionTokens: 250,
      estimatedCostUsd: 0.004,
      latencyMs: 600,
    }),
    makeRecord({
      id: 'r1',
      timestamp: 1000,
      provider: 'gemini',
      modelId: 'gemini-4-hydrogen',
      promptTokens: 120,
      completionTokens: 80,
      estimatedCostUsd: 0,
      latencyMs: 240,
    }),
    makeRecord({
      id: 'r2',
      timestamp: 2000,
      provider: 'webgpu',
      modelId: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
      promptTokens: 90,
      completionTokens: 110,
      estimatedCostUsd: 0,
      latencyMs: 180,
    }),
  ];

  const summary = buildCumulativeSessionChartData(records);

  assert.equal(summary.totalRequests, 3);
  assert.equal(summary.totalPromptTokens, 610);
  assert.equal(summary.totalCompletionTokens, 440);
  assert.equal(summary.totalTokens, 1050);
  assert.equal(summary.avgLatencyMs, 340);

  assert.equal(summary.points[0].step, 1);
  assert.equal(summary.points[0].cumulativePromptTokens, 120);
  assert.equal(summary.points[0].cumulativeCompletionTokens, 80);
  assert.equal(summary.points[0].cumulativeTotalTokens, 200);

  assert.equal(summary.points[1].step, 2);
  assert.equal(summary.points[1].cumulativePromptTokens, 210);
  assert.equal(summary.points[1].cumulativeCompletionTokens, 190);
  assert.equal(summary.points[1].cumulativeTotalTokens, 400);

  assert.equal(summary.points[2].step, 3);
  assert.equal(summary.points[2].cumulativePromptTokens, 610);
  assert.equal(summary.points[2].cumulativeCompletionTokens, 440);
  assert.equal(summary.points[2].cumulativeTotalTokens, 1050);

  assert.equal(summary.byProvider.length, 3);
  assert.equal(summary.byProvider[0].provider, 'openai');
  assert.equal(summary.byProvider[0].totalTokens, 650);
  assert.ok(summary.yAxisMax >= summary.totalTokens);
  assert.equal(summary.yTicks.length, 5);
});

test('buildCumulativeSessionChartData handles empty session and invalid negative values safely', () => {
  const empty = buildCumulativeSessionChartData([]);
  assert.equal(empty.totalRequests, 0);
  assert.equal(empty.totalTokens, 0);
  assert.deepEqual(empty.points, []);
  assert.deepEqual(empty.byProvider, []);
  assert.equal(empty.yAxisMax, 100);

  const sanitized = buildCumulativeSessionChartData([
    makeRecord({ id: 'bad', timestamp: 1000, promptTokens: -20, completionTokens: Number.NaN }),
  ]);
  assert.equal(sanitized.totalTokens, 0);
  assert.equal(sanitized.points[0].cumulativeTotalTokens, 0);
});

test('computeNiceAxisScale and formatCompactTokens produce clean chart labels', () => {
  const scale = computeNiceAxisScale(1050);
  assert.equal(scale.yAxisMax, 1200);
  assert.deepEqual(scale.yTicks, [0, 300, 600, 900, 1200]);

  assert.equal(formatCompactTokens(0), '0');
  assert.equal(formatCompactTokens(850), '850');
  assert.equal(formatCompactTokens(1250), '1.3k');
  assert.equal(formatCompactTokens(2_000_000), '2M');
});

test('filterUsageByTimeRange accurately filters session, last_hour, today, and all_time', () => {
  const nowDate = new Date(2026, 11, 5, 16, 0, 0, 0); // Dec 5, 2026 16:00:00 local
  const now = nowDate.getTime();
  const sessionStartedAt = now - 20 * 60 * 1000; // 15:40

  const records: UsageRecord[] = [
    makeRecord({ id: 'yesterday', timestamp: now - 24 * 60 * 60 * 1000, runtimeSessionId: 'rt_old' }),
    makeRecord({ id: 'today_morning', timestamp: new Date(2026, 11, 5, 9, 30, 0, 0).getTime(), runtimeSessionId: 'rt_morning' }),
    makeRecord({ id: 'last_hour_prev_tab', timestamp: now - 45 * 60 * 1000, runtimeSessionId: 'rt_other_tab' }),
    makeRecord({ id: 'curr_session', timestamp: now - 10 * 60 * 1000, runtimeSessionId: 'rt_curr' }),
  ];

  assert.deepEqual(
    filterUsageByTimeRange(records, 'session', 'rt_curr', sessionStartedAt, now).map((r) => r.id),
    ['curr_session'],
  );
  assert.deepEqual(
    filterUsageByTimeRange(records, 'last_hour', 'rt_curr', sessionStartedAt, now).map((r) => r.id),
    ['last_hour_prev_tab', 'curr_session'],
  );
  assert.deepEqual(
    filterUsageByTimeRange(records, 'today', 'rt_curr', sessionStartedAt, now).map((r) => r.id),
    ['today_morning', 'last_hour_prev_tab', 'curr_session'],
  );
  assert.deepEqual(
    filterUsageByTimeRange(records, 'all_time', 'rt_curr', sessionStartedAt, now).map((r) => r.id),
    ['yesterday', 'today_morning', 'last_hour_prev_tab', 'curr_session'],
  );
});

test('computePeriodTokenDelta calculates positive, negative, and zero-baseline changes accurately', () => {
  const now = new Date(2026, 11, 5, 16, 0, 0, 0).getTime();
  const sessionStartedAt = now - 15 * 60 * 1000;

  const records: UsageRecord[] = [
    // Yesterday: 1000 tokens (for today comparison: 500 vs 1000 => -50%)
    makeRecord({
      id: 'yest',
      timestamp: new Date(2026, 11, 4, 14, 0, 0, 0).getTime(),
      runtimeSessionId: 'rt_yest',
      promptTokens: 600,
      completionTokens: 400,
    }),
    // Prior hour (14:20): 200 tokens
    makeRecord({
      id: 'prev_hr',
      timestamp: now - 100 * 60 * 1000,
      runtimeSessionId: 'rt_prev_session',
      promptTokens: 120,
      completionTokens: 80,
    }),
    // Current hour + current session (15:50): 230 tokens (+15% vs 200!)
    makeRecord({
      id: 'curr_1',
      timestamp: now - 10 * 60 * 1000,
      runtimeSessionId: 'rt_curr',
      promptTokens: 130,
      completionTokens: 100,
    }),
  ];

  const hourDelta = computePeriodTokenDelta(records, 'last_hour', 'rt_curr', sessionStartedAt, now);
  assert.equal(hourDelta.status, 'compared');
  assert.equal(hourDelta.direction, 'up');
  assert.equal(hourDelta.percentChange, 15);
  assert.equal(hourDelta.formattedText, '+15% from previous hour');

  const sessionDelta = computePeriodTokenDelta(records, 'session', 'rt_curr', sessionStartedAt, now);
  assert.equal(sessionDelta.status, 'compared');
  assert.equal(sessionDelta.percentChange, 15);
  assert.equal(sessionDelta.formattedText, '+15% from previous session');

  // Today has 200 (14:20) + 230 (15:50) = 430 vs yesterday 1000 => -57%
  const todayDelta = computePeriodTokenDelta(records, 'today', 'rt_curr', sessionStartedAt, now);
  assert.equal(todayDelta.status, 'compared');
  assert.equal(todayDelta.direction, 'down');
  assert.equal(todayDelta.percentChange, -57);
  assert.equal(todayDelta.formattedText, '-57% from yesterday');

  const allTimeDelta = computePeriodTokenDelta(records, 'all_time', 'rt_curr', sessionStartedAt, now);
  assert.equal(allTimeDelta.status, 'not_applicable');
  assert.equal(allTimeDelta.percentChange, null);

  // New activity when no previous session exists
  const newOnlyDelta = computePeriodTokenDelta(
    [records[2]],
    'session',
    'rt_curr',
    sessionStartedAt,
    now,
  );
  assert.equal(newOnlyDelta.status, 'new_activity');
  assert.equal(newOnlyDelta.direction, 'up');

  // Empty history
  const emptyDelta = computePeriodTokenDelta([], 'last_hour', 'rt_curr', sessionStartedAt, now);
  assert.equal(emptyDelta.status, 'no_baseline');
  assert.equal(emptyDelta.direction, 'flat');
});

test('buildModelBreakdown and buildModelPieSlices compute accurate shares, grouping, and SVG paths', () => {
  const single = buildModelBreakdown([
    makeRecord({ id: 'm1', timestamp: 1000, provider: 'gemini', modelId: 'gemini-4-hydrogen', promptTokens: 300, completionTokens: 200 }),
  ]);
  assert.equal(single.length, 1);
  assert.equal(single[0].sharePercent, 100);
  const singleSlices = buildModelPieSlices(single);
  assert.equal(singleSlices.length, 1);
  assert.equal(singleSlices[0].isFullCircle, true);

  const multi = buildModelBreakdown([
    makeRecord({ id: 'a', timestamp: 1000, provider: 'gemini', modelId: 'gemini-4-hydrogen', promptTokens: 300, completionTokens: 200 }), // 500
    makeRecord({ id: 'b', timestamp: 2000, provider: 'openai', modelId: 'gpt-4o', promptTokens: 150, completionTokens: 150 }), // 300
    makeRecord({ id: 'c', timestamp: 3000, provider: 'anthropic', modelId: 'claude-sonnet-4-5', promptTokens: 100, completionTokens: 100 }), // 200
  ]);
  assert.equal(multi.length, 3);
  assert.equal(multi[0].modelId, 'gemini-4-hydrogen');
  assert.equal(multi[0].sharePercent, 50);
  assert.equal(multi[1].sharePercent, 30);
  assert.equal(multi[2].sharePercent, 20);

  const multiSlices = buildModelPieSlices(multi);
  assert.equal(multiSlices.length, 3);
  assert.equal(multiSlices[0].isFullCircle, false);
  assert.ok(multiSlices[0].pathD.startsWith('M 80 80 L '));
  assert.ok(multiSlices[0].pathD.endsWith(' Z'));

  // >5 distinct models collapse tail into Other Models
  const manyRecords = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'].map((modelId, i) =>
    makeRecord({ id: `id_${i}`, timestamp: 1000 + i, modelId, promptTokens: 100 - i * 10, completionTokens: 0 }),
  );
  const grouped = buildModelBreakdown(manyRecords, 5);
  assert.equal(grouped.length, 6);
  assert.equal(grouped[5].provider, 'other');
  assert.equal(grouped[5].displayName, 'Other Models (2)');

  // Zero-token records produce empty slices without NaN
  const zeroOnly = buildModelBreakdown([
    makeRecord({ id: 'z', timestamp: 1000, provider: 'webgpu', modelId: 'flux-schnell', promptTokens: 0, completionTokens: 0 }),
  ]);
  assert.equal(buildModelPieSlices(zeroOnly).length, 0);
});

test('buildMonthlyTrendChartData groups tokens by calendar month across 12-month windows including year rollovers', () => {
  // Anchor: March 15, 2026 -> trailing 12 calendar months are Apr 2025 .. Mar 2026
  const marchNow = new Date(2026, 2, 15, 12, 0, 0, 0).getTime();
  const records: UsageRecord[] = [
    // Outside 12-month window (March 2025 -> should be excluded)
    makeRecord({
      id: 'too_old',
      timestamp: new Date(2025, 2, 20, 10, 0, 0, 0).getTime(),
      promptTokens: 5000,
      completionTokens: 5000,
    }),
    // Apr 2025 (first bucket)
    makeRecord({
      id: 'apr_25',
      timestamp: new Date(2025, 3, 2, 9, 0, 0, 0).getTime(),
      promptTokens: 200,
      completionTokens: 100,
    }),
    // Dec 2025 (two records in same calendar month)
    makeRecord({
      id: 'dec_25_a',
      timestamp: new Date(2025, 11, 1, 8, 0, 0, 0).getTime(),
      promptTokens: 300,
      completionTokens: 200,
    }),
    makeRecord({
      id: 'dec_25_b',
      timestamp: new Date(2025, 11, 28, 22, 0, 0, 0).getTime(),
      promptTokens: 400,
      completionTokens: 100,
    }),
    // Feb 2026 (400 tokens)
    makeRecord({
      id: 'feb_26',
      timestamp: new Date(2026, 1, 14, 14, 0, 0, 0).getTime(),
      promptTokens: 250,
      completionTokens: 150,
    }),
    // Mar 2026 (500 tokens -> +25% vs Feb 2026)
    makeRecord({
      id: 'mar_26',
      timestamp: new Date(2026, 2, 10, 11, 0, 0, 0).getTime(),
      promptTokens: 300,
      completionTokens: 200,
    }),
  ];

  const monthly = buildMonthlyTrendChartData(records, marchNow, 12);
  assert.equal(monthly.months.length, 12);
  assert.equal(monthly.months[0].monthKey, '2025-04');
  assert.equal(monthly.months[11].monthKey, '2026-03');
  assert.equal(monthly.rangeLabel, 'Apr 2025 – Mar 2026');

  // Verify inactive months stay 0 and active months aggregate properly
  assert.equal(monthly.months[0].totalTokens, 300); // Apr 2025
  assert.equal(monthly.months[1].totalTokens, 0); // May 2025
  const decBucket = monthly.months.find((m) => m.monthKey === '2025-12');
  assert.ok(decBucket);
  assert.equal(decBucket.requests, 2);
  assert.equal(decBucket.promptTokens, 700);
  assert.equal(decBucket.completionTokens, 300);
  assert.equal(decBucket.totalTokens, 1000);

  assert.equal(monthly.totalRequests, 5);
  assert.equal(monthly.totalTokens, 2200);
  assert.equal(monthly.activeMonthsCount, 4);
  assert.equal(monthly.peakMonth?.monthKey, '2025-12');
  assert.equal(monthly.momDelta.status, 'compared');
  assert.equal(monthly.momDelta.percentChange, 25);
  assert.equal(monthly.momDelta.formattedText, '+25% vs Feb');
  assert.ok(monthly.yAxisMax >= 1000);
});

test('buildLineChartSeriesGeometry produces valid SVG path commands and handles empty/zero data', () => {
  const empty = buildLineChartSeriesGeometry([], 100);
  assert.equal(empty.points.length, 0);
  assert.equal(empty.linePathD, '');
  assert.equal(empty.areaPathD, '');

  const geo = buildLineChartSeriesGeometry([0, 500, 1000], 1000, 640, 200, 20, 10, 10);
  assert.equal(geo.points.length, 3);
  assert.equal(geo.baselineY, 190);
  assert.equal(geo.points[0].x, 20);
  assert.equal(geo.points[0].y, 190); // 0 sits on baseline
  assert.equal(geo.points[1].x, 320);
  assert.equal(geo.points[1].y, 100); // 50% height
  assert.equal(geo.points[2].x, 620);
  assert.equal(geo.points[2].y, 10); // 100% height at padTop
  assert.ok(geo.linePathD.startsWith('M 20 190 L 320 100 L 620 10'));
  assert.ok(geo.areaPathD.startsWith('M 20 190 L 20 190 L 320 100 L 620 10 L 620 190 Z'));
});

test('buildMonthlyUsageForecast computes exact OLS linear regression for upcoming month and handles edge cases', () => {
  // Anchor: Dec 5, 2026 -> upcoming month is Jan 2027
  const decNow = new Date(2026, 11, 5, 16, 0, 0, 0).getTime();

  // 1) Empty history -> no_data
  const emptyForecast = buildMonthlyUsageForecast([], decNow);
  assert.equal(emptyForecast.status, 'no_data');
  assert.equal(emptyForecast.nextMonthKey, '2027-01');
  assert.equal(emptyForecast.estimatedTokens, 0);

  // 2) Single active month -> insufficient_regression fallback
  const singleForecast = buildMonthlyUsageForecast(
    [
      makeRecord({
        id: 'single_dec',
        timestamp: new Date(2026, 11, 2, 10, 0, 0, 0).getTime(),
        promptTokens: 600,
        completionTokens: 400,
      }),
    ],
    decNow,
  );
  assert.equal(singleForecast.status, 'insufficient_regression');
  assert.equal(singleForecast.estimatedTokens, 1000);
  assert.equal(singleForecast.sampleMonthsCount, 1);

  // 3) Exact linear series across Oct (1000), Nov (2000), Dec (3000) -> predicts Jan 2027 = 4000
  const linearRecords: UsageRecord[] = [
    makeRecord({
      id: 'oct',
      timestamp: new Date(2026, 9, 12, 12, 0, 0, 0).getTime(),
      promptTokens: 600,
      completionTokens: 400,
    }),
    makeRecord({
      id: 'nov',
      timestamp: new Date(2026, 10, 12, 12, 0, 0, 0).getTime(),
      promptTokens: 1200,
      completionTokens: 800,
    }),
    makeRecord({
      id: 'dec',
      timestamp: new Date(2026, 11, 4, 12, 0, 0, 0).getTime(),
      promptTokens: 1800,
      completionTokens: 1200,
    }),
  ];
  const linearForecast = buildMonthlyUsageForecast(linearRecords, decNow);
  assert.equal(linearForecast.status, 'ready');
  assert.equal(linearForecast.nextFullLabel, 'January 2027');
  assert.equal(linearForecast.estimatedTokens, 4000);
  assert.equal(linearForecast.estimatedPromptTokens, 2400);
  assert.equal(linearForecast.estimatedCompletionTokens, 1600);
  assert.equal(linearForecast.slopePerMonth, 1000);
  assert.equal(linearForecast.rSquared, 1);
  assert.equal(linearForecast.trendDirection, 'increasing');
  assert.equal(linearForecast.regressionPoints.length, 4); // Oct, Nov, Dec, Jan 2027

  // 4) Steep downward series clamps prediction safely at 0 (never negative)
  const decliningForecast = buildMonthlyUsageForecast(
    [
      makeRecord({
        id: 'nov_hi',
        timestamp: new Date(2026, 10, 10, 12, 0, 0, 0).getTime(),
        promptTokens: 3000,
        completionTokens: 1000,
      }),
      makeRecord({
        id: 'dec_lo',
        timestamp: new Date(2026, 11, 4, 12, 0, 0, 0).getTime(),
        promptTokens: 600,
        completionTokens: 400,
      }),
    ],
    decNow,
  );
  assert.equal(decliningForecast.trendDirection, 'decreasing');
  assert.equal(decliningForecast.estimatedTokens, 0);
  assert.equal(decliningForecast.lowerBoundTokens, 0);

  // 5) Noisy series checks confidence interval invariants
  const noisyForecast = buildMonthlyUsageForecast(
    [
      makeRecord({ id: 'm1', timestamp: new Date(2026, 7, 10).getTime(), promptTokens: 800, completionTokens: 400 }),
      makeRecord({ id: 'm2', timestamp: new Date(2026, 8, 10).getTime(), promptTokens: 2000, completionTokens: 1000 }),
      makeRecord({ id: 'm3', timestamp: new Date(2026, 9, 10).getTime(), promptTokens: 1100, completionTokens: 600 }),
      makeRecord({ id: 'm4', timestamp: new Date(2026, 10, 10).getTime(), promptTokens: 2400, completionTokens: 1200 }),
      makeRecord({ id: 'm5', timestamp: new Date(2026, 11, 3).getTime(), promptTokens: 2100, completionTokens: 1100 }),
    ],
    decNow,
  );
  assert.equal(noisyForecast.status, 'ready');
  assert.ok(noisyForecast.rSquared !== null && noisyForecast.rSquared >= 0 && noisyForecast.rSquared <= 1);
  assert.ok(noisyForecast.lowerBoundTokens <= noisyForecast.estimatedTokens);
  assert.ok(noisyForecast.upperBoundTokens >= noisyForecast.estimatedTokens);
  assert.ok(noisyForecast.yAxisMax >= noisyForecast.upperBoundTokens);
});

test('computeMonthlyUsageBudgetStatus filters current month and tracks healthy, warning, critical, and exceeded thresholds', () => {
  const decNow = new Date(2026, 11, 5, 16, 0, 0, 0).getTime();
  const records: UsageRecord[] = [
    // Prior month (Nov 2026) — must NOT count toward December budget
    makeRecord({
      id: 'nov_prev',
      timestamp: new Date(2026, 10, 28, 12, 0, 0, 0).getTime(),
      promptTokens: 5000,
      completionTokens: 5000,
    }),
    // Current month (Dec 2026): 3000 + 1500 = 4500 tokens
    makeRecord({
      id: 'dec_1',
      timestamp: new Date(2026, 11, 1, 9, 0, 0, 0).getTime(),
      promptTokens: 1800,
      completionTokens: 1200,
    }),
    makeRecord({
      id: 'dec_2',
      timestamp: new Date(2026, 11, 5, 15, 0, 0, 0).getTime(),
      promptTokens: 900,
      completionTokens: 600,
    }),
  ];

  // Unset
  const unset = computeMonthlyUsageBudgetStatus(records, null, decNow);
  assert.equal(unset.hasLimit, false);
  assert.equal(unset.status, 'unset');
  assert.equal(unset.usedTokens, 4500);
  assert.equal(unset.requestsCount, 2);
  assert.equal(unset.monthLabel, 'December 2026');
  assert.equal(unset.daysRemainingInMonth, 26);

  // Healthy (4500 / 10000 = 45%)
  const healthy = computeMonthlyUsageBudgetStatus(records, 10000, decNow);
  assert.equal(healthy.status, 'healthy');
  assert.equal(healthy.percentUsed, 45);
  assert.equal(healthy.remainingTokens, 5500);
  assert.equal(healthy.overageTokens, 0);
  assert.equal(healthy.barFillPercent, 45);

  // Warning (4500 / 5625 = 80%)
  const warning = computeMonthlyUsageBudgetStatus(records, 5625, decNow);
  assert.equal(warning.status, 'warning');
  assert.equal(warning.percentUsed, 80);

  // Critical (4500 / 5000 = 90%)
  const critical = computeMonthlyUsageBudgetStatus(records, 5000, decNow);
  assert.equal(critical.status, 'critical');
  assert.equal(critical.percentUsed, 90);
  assert.equal(critical.remainingTokens, 500);

  // Exceeded (4500 / 3000 = 150% -> bar capped at 100, overage 1500)
  const exceeded = computeMonthlyUsageBudgetStatus(records, 3000, decNow);
  assert.equal(exceeded.status, 'exceeded');
  assert.equal(exceeded.percentUsed, 150);
  assert.equal(exceeded.barFillPercent, 100);
  assert.equal(exceeded.remainingTokens, 0);
  assert.equal(exceeded.overageTokens, 1500);
});
