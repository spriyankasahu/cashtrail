import React, { Suspense, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from './AppContext.tsx';
import { AccountTypeIcon, CategoryIconCircle } from './CategoryIcon.tsx';
import { getUiTokens } from './uiStyles.ts';
import {
  computeBalanceTrend,
  computeCashFlowSeries,
  computeHealthGauges,
  computePeriodComparison,
  computeSpendingByCategory,
  computeSpendingCalendar,
  filterRecordsForWindow,
} from '../local/analytics.ts';
import { markPlannedPaymentPaidLocal } from '../local/db.ts';
import { formatShortDate, toLocalDateKey, toLocalTimeString } from '../shared/dates.ts';
import { convertMinor, deriveAllAccountBalancesMinor, formatMinor } from '../shared/money.ts';
import type { DateRangePreset, WidgetId } from '../shared/types.ts';

import { ChunkErrorBoundary, lazyWithRetry } from './LazyBoundary.tsx';

const SpendingDonutChart = lazyWithRetry(() =>
  import('./DashboardCharts.tsx').then((m) => ({ default: m.SpendingDonutChart })),
);
const CashFlowBarChart = lazyWithRetry(() =>
  import('./DashboardCharts.tsx').then((m) => ({ default: m.CashFlowBarChart })),
);
const BalanceTrendAreaChart = lazyWithRetry(() =>
  import('./DashboardCharts.tsx').then((m) => ({ default: m.BalanceTrendAreaChart })),
);
const PeriodComparisonLineChart = lazyWithRetry(() =>
  import('./DashboardCharts.tsx').then((m) => ({ default: m.PeriodComparisonLineChart })),
);

function ChartSkeleton({ heightClass }: { heightClass: string }) {
  return (
    <div
      className={`${heightClass} w-full rounded-lg bg-slate-100/80 dark:bg-zinc-800/60 animate-pulse`}
      aria-hidden="true"
    />
  );
}

const WIDGET_LABELS: Record<WidgetId, string> = {
  last_records: 'Recent Activity',
  expenses_structure: 'Spending by Category',
  cash_flow: 'Cash Flow',
  budgets_planned: 'Budgets & Upcoming',
  balance_trend: 'Balance Trend',
  gauges: 'Health Overview',
  period_comparison: 'Period Comparison',
  spending_calendar: 'Spending Calendar',
};

function SemiCircularGauge({
  title,
  valueText,
  statusText,
  score,
}: {
  title: string;
  valueText: string;
  statusText: string;
  score: number;
}) {
  const clamped = Math.max(0, Math.min(100, score));
  const rad = Math.PI - (clamped / 100) * Math.PI;
  const cx = 64;
  const cy = 58;
  const r = 34;
  const nx = cx + r * Math.cos(rad);
  const ny = cy - r * Math.sin(rad);

  const statusTone =
    statusText === 'Healthy' || statusText === 'Positive' || statusText === 'On Track'
      ? 'text-emerald-700 dark:text-emerald-400'
      : statusText === 'Watch' || statusText === 'Tight'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400';

  return (
    <div className="flex flex-col items-center text-center">
      <svg viewBox="0 0 128 74" className="w-full max-w-[126px] h-auto" aria-label={`${title}: ${valueText}, ${statusText}`}>
        <path d="M 16 58 A 48 48 0 0 1 36 19" fill="none" stroke="#EF4444" strokeWidth="9" strokeLinecap="round" />
        <path d="M 43 15 A 48 48 0 0 1 85 15" fill="none" stroke="#F59E0B" strokeWidth="9" strokeLinecap="round" />
        <path d="M 92 19 A 48 48 0 0 1 112 58" fill="none" stroke="#10B981" strokeWidth="9" strokeLinecap="round" />
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="currentColor"
          className="text-slate-700 dark:text-zinc-200"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="5" className="fill-slate-700 dark:fill-zinc-200" />
      </svg>
      <span className="mt-1 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
        {title}
      </span>
      <span className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
        {valueText}
      </span>
      <span className={`text-[11px] font-medium mt-0.5 ${statusTone}`}>
        {statusText}
      </span>
    </div>
  );
}

export function DashboardView() {
  const {
    workspaces,
    activeWorkspace,
    accounts,
    categories,
    records,
    budgets,
    plannedPayments,
    prefs,
    updatePrefs,
    fxRatesToInr,
    datePreset,
    setDatePreset,
    setDateOffset,
    customStart,
    setCustomStart,
    customEnd,
    setCustomEnd,
    dateWindow,
    selectedAccountIds,
    toggleAccountFilter,
    setSelectedAccountIds,
    selectedCategoryId,
    setSelectedCategoryId,
    clearDashboardFilters,
    openAddAccount,
    openAddRecord,
    openEditRecord,
    deleteRecordWithUndo,
    setActiveTab,
    showToast,
    uiStyle,
  } = useApp();

  const ui = getUiTokens(uiStyle);

  const [compareMode, setCompareMode] = useState<'cashflow' | 'expense' | 'income'>('cashflow');
  const [tableModes, setTableModes] = useState<Record<string, boolean>>({});
  const [widgetMenuOpen, setWidgetMenuOpen] = useState(false);
  const [showMoreInsights, setShowMoreInsights] = useState(ui.expandInsightsDefault);
  const [selectedCalDay, setSelectedCalDay] = useState<string | null>(null);

  useEffect(() => {
    setShowMoreInsights(ui.expandInsightsDefault);
  }, [ui.expandInsightsDefault]);

  const cur = prefs.displayCurrency;
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived && !a.deletedAt),
    [accounts],
  );
  const archivedIds = useMemo(
    () => new Set(accounts.filter((a) => a.archived).map((a) => a.id)),
    [accounts],
  );

  const accountBalances = useMemo(
    () => deriveAllAccountBalancesMinor(activeAccounts, records, cur, fxRatesToInr),
    [activeAccounts, records, cur, fxRatesToInr],
  );

  const totalNetBalanceMinor = useMemo(
    () => activeAccounts.reduce((s, a) => s + (accountBalances.get(a.id) ?? 0), 0),
    [activeAccounts, accountBalances],
  );

  const windowRecords = useMemo(
    () =>
      filterRecordsForWindow(
        records,
        dateWindow,
        selectedAccountIds,
        selectedCategoryId,
        archivedIds,
      ),
    [records, dateWindow, selectedAccountIds, selectedCategoryId, archivedIds],
  );

  const prevWindowRecords = useMemo(
    () =>
      filterRecordsForWindow(
        records,
        { start: dateWindow.prevStart, end: dateWindow.prevEnd },
        selectedAccountIds,
        selectedCategoryId,
        archivedIds,
      ),
    [records, dateWindow, selectedAccountIds, selectedCategoryId, archivedIds],
  );

  const visibleWidgets = prefs.visibleWidgets;
  const showBalanceTrend = showMoreInsights && visibleWidgets.includes('balance_trend');
  const showPeriodCompare = showMoreInsights && visibleWidgets.includes('period_comparison');
  const showCalendar = showMoreInsights && visibleWidgets.includes('spending_calendar');
  const showGauges = showMoreInsights && visibleWidgets.includes('gauges');

  const balanceTrend = useMemo(
    () =>
      showBalanceTrend
        ? computeBalanceTrend(
            accounts,
            records,
            dateWindow,
            selectedAccountIds,
            cur,
            fxRatesToInr,
          )
        : [],
    [showBalanceTrend, accounts, records, dateWindow, selectedAccountIds, cur, fxRatesToInr],
  );

  const cashFlow = useMemo(
    () => computeCashFlowSeries(windowRecords, dateWindow, cur, fxRatesToInr),
    [windowRecords, dateWindow, cur, fxRatesToInr],
  );

  const spendingByCat = useMemo(
    () => computeSpendingByCategory(windowRecords, categories, cur, fxRatesToInr),
    [windowRecords, categories, cur, fxRatesToInr],
  );

  const prevSpending = useMemo(
    () => computeSpendingByCategory(prevWindowRecords, categories, cur, fxRatesToInr).totalExpenseMinor,
    [prevWindowRecords, categories, cur, fxRatesToInr],
  );

  const periodComparison = useMemo(
    () =>
      showPeriodCompare
        ? computePeriodComparison(
            records,
            dateWindow,
            compareMode,
            selectedAccountIds,
            archivedIds,
            cur,
            fxRatesToInr,
          )
        : [],
    [showPeriodCompare, records, dateWindow, compareMode, selectedAccountIds, archivedIds, cur, fxRatesToInr],
  );

  const calendarData = useMemo(
    () =>
      showCalendar
        ? computeSpendingCalendar(
            records,
            dateWindow.start,
            selectedAccountIds,
            archivedIds,
            cur,
            fxRatesToInr,
          )
        : { monthLabel: '', weeks: [], maxDailyMinor: 0 },
    [showCalendar, records, dateWindow.start, selectedAccountIds, archivedIds, cur, fxRatesToInr],
  );

  const gauges = useMemo(
    () =>
      showGauges
        ? computeHealthGauges({
            accounts,
            allRecords: records,
            windowRecords,
            budgets,
            selectedAccountIds,
            displayCurrency: cur,
            fxToInr: fxRatesToInr,
            warnPct: prefs.budgetWarnPct,
            alertPct: prefs.budgetAlertPct,
          })
        : {
            balanceMinor: 0,
            balanceScore: 50,
            balanceStatus: 'Healthy' as const,
            cashFlowMinor: 0,
            cashFlowScore: 50,
            cashFlowStatus: 'Positive' as const,
            spendingMinor: 0,
            spendingBudgetMinor: 0,
            spendingPct: 0,
            spendingScore: 50,
            spendingStatus: 'On Track' as const,
          },
    [showGauges, accounts, records, windowRecords, budgets, selectedAccountIds, cur, fxRatesToInr, prefs.budgetWarnPct, prefs.budgetAlertPct],
  );

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const lastRecords = useMemo(
    () =>
      [...windowRecords]
        .sort((a, b) => (b.occurredAt > a.occurredAt ? 1 : b.occurredAt < a.occurredAt ? -1 : 0))
        .slice(0, 6),
    [windowRecords],
  );

  const budgetRows = useMemo(() => {
    if (budgets.length === 0) return [];
    const now = new Date();
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const spentByCategory = new Map<string, number>();

    for (const r of records) {
      if (r.deletedAt || r.type !== 'expense' || archivedIds.has(r.accountId)) continue;
      if (!toLocalDateKey(r.occurredAt).startsWith(monthPrefix)) continue;
      const amt = convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry);
      spentByCategory.set(r.categoryId, (spentByCategory.get(r.categoryId) ?? 0) + amt);
    }

    return budgets.map((b) => {
      const cat = catMap.get(b.categoryId);
      const spentMinor = spentByCategory.get(b.categoryId) ?? 0;
      const limitMinor = convertMinor(b.limitMinor, 'INR', cur, fxRatesToInr);
      const pct = limitMinor > 0 ? Math.round((spentMinor / limitMinor) * 1000) / 10 : 0;
      return { budget: b, category: cat, spentMinor, limitMinor, pct };
    });
  }, [budgets, catMap, records, archivedIds, cur, fxRatesToInr]);

  const spendingDeltaPct =
    prevSpending > 0
      ? Math.round(((spendingByCat.totalExpenseMinor - prevSpending) / prevSpending) * 100)
      : 0;

  const balanceStartMinor = balanceTrend[0]?.balanceMinor ?? totalNetBalanceMinor;
  const balanceEndMinor = balanceTrend[balanceTrend.length - 1]?.balanceMinor ?? totalNetBalanceMinor;
  const balanceDeltaPct =
    balanceStartMinor !== 0
      ? Math.round(((balanceEndMinor - balanceStartMinor) / Math.abs(balanceStartMinor)) * 100)
      : 0;

  const isVisible = (id: WidgetId) => prefs.visibleWidgets.includes(id);

  const toggleWidgetVisibility = async (id: WidgetId) => {
    const exists = prefs.visibleWidgets.includes(id);
    const next = exists
      ? prefs.visibleWidgets.filter((w) => w !== id)
      : [...prefs.visibleWidgets, id];
    await updatePrefs({ visibleWidgets: next });
  };

  const toggleTableMode = (key: string) => {
    setTableModes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handlePayPlanned = async (planId: string) => {
    const plan = plannedPayments.find((p) => p.id === planId);
    if (!plan) return;
    const res = await markPlannedPaymentPaidLocal(plan, fxRatesToInr);
    if (res.created) {
      showToast(`Recorded "${plan.title}" and updated balances.`, 'success');
    } else {
      showToast('Already recorded for this due date.', 'info');
    }
  };

  const selectedDayRecords = useMemo(() => {
    if (!selectedCalDay) return [];
    return records.filter(
      (r) => !r.deletedAt && r.type === 'expense' && toLocalDateKey(r.occurredAt) === selectedCalDay,
    );
  }, [selectedCalDay, records]);

  const periodTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const r of windowRecords) {
      if (r.type === 'transfer') continue;
      const amt = convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry);
      if (r.type === 'income') income += amt;
      else expense += amt;
    }
    return { income, expense, net: income - expense };
  }, [windowRecords, cur, fxRatesToInr]);

  const hasSecondaryWidgets =
    isVisible('balance_trend') ||
    isVisible('gauges') ||
    isVisible('period_comparison') ||
    isVisible('spending_calendar');

  const periodControls = (
    <div className="flex items-center gap-1.5 relative">
      {datePreset !== 'custom' && (
        <button
          type="button"
          onClick={() => setDateOffset((n) => n - 1)}
          aria-label="Previous period"
          className={`w-9 h-9 inline-flex items-center justify-center hover:opacity-80 cursor-pointer shrink-0 ${ui.inputBase}`}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}
      <select
        aria-label="Date range"
        value={datePreset}
        onChange={(e) => {
          setDatePreset(e.target.value as DateRangePreset);
          setDateOffset(0);
        }}
        className={`flex-1 sm:flex-initial h-9 px-3 text-xs font-medium cursor-pointer ${ui.inputBase}`}
      >
        <option value="this_month">{dateWindow.label}</option>
        <option value="7D">Last 7 days</option>
        <option value="30D">Last 30 days</option>
        <option value="12M">Last 12 months</option>
        <option value="custom">Custom dates</option>
      </select>
      {datePreset !== 'custom' && (
        <button
          type="button"
          onClick={() => setDateOffset((n) => n + 1)}
          aria-label="Next period"
          className={`w-9 h-9 inline-flex items-center justify-center hover:opacity-80 cursor-pointer shrink-0 ${ui.inputBase}`}
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}

      <button
        type="button"
        onClick={() => setWidgetMenuOpen((v) => !v)}
        aria-label="Customize dashboard sections"
        className={`w-9 h-9 inline-flex items-center justify-center hover:opacity-80 cursor-pointer shrink-0 ${ui.inputBase}`}
      >
        <SlidersHorizontal className="w-4 h-4" />
      </button>

      {widgetMenuOpen && (
        <div className={`absolute right-0 top-11 z-30 w-60 shadow-lg p-3 space-y-1 ${ui.card}`}>
          <div className="flex items-center justify-between px-1 pb-2 border-b border-slate-100 dark:border-zinc-800">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">
              Visible sections
            </span>
            <button
              type="button"
              onClick={() => setWidgetMenuOpen(false)}
              aria-label="Close customize menu"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {(Object.keys(WIDGET_LABELS) as WidgetId[]).map((wid) => {
            const checked = isVisible(wid);
            return (
              <label
                key={wid}
                className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-zinc-900 cursor-pointer text-xs text-slate-700 dark:text-zinc-300"
              >
                <span>{WIDGET_LABELS[wid]}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => void toggleWidgetVisibility(wid)}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>
            );
          })}
        </div>
      )}
    </div>
  );

  const customDatePickers = datePreset === 'custom' && (
    <div className="flex items-center gap-2">
      <input
        type="date"
        aria-label="Start date"
        value={customStart}
        onChange={(e) => setCustomStart(e.target.value)}
        className={`h-9 px-2.5 text-xs font-mono ${ui.inputBase}`}
      />
      <span className="text-xs text-slate-400">to</span>
      <input
        type="date"
        aria-label="End date"
        value={customEnd}
        onChange={(e) => setCustomEnd(e.target.value)}
        className={`h-9 px-2.5 text-xs font-mono ${ui.inputBase}`}
      />
    </div>
  );

  const workspaceSwitcher = workspaces.length > 1 && (
    <>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        onClick={() => {
          const nextWs = workspaces.find((w) => w.id !== activeWorkspace?.id);
          if (nextWs) void updatePrefs({ activeWorkspaceId: nextWs.id });
        }}
        className="font-medium underline-offset-2 hover:underline cursor-pointer"
      >
        {activeWorkspace?.name ?? 'Personal'}
      </button>
    </>
  );

  const gridGap = uiStyle === 'compact' ? 'gap-3.5' : 'gap-5';

  return (
    <div className={`${ui.sectionGap} pb-6`}>
      {/* Hero Balance Overview — Adapts to all 5 UI styles */}
      <section aria-label="Balance overview" className="space-y-3.5">
        {ui.heroMode === 'emerald_card' ? (
          <>
            <div className="flex justify-end">{periodControls}</div>
            {customDatePickers}
            <div className="rounded-3xl bg-gradient-to-br from-[#064E3B] via-[#046A4D] to-[#008256] text-white p-5 sm:p-6 shadow-lg shadow-emerald-950/15">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-emerald-100/90">
                    <span>Total balance</span>
                    {workspaceSwitcher}
                  </div>
                  <h1 className="mt-1 text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-white">
                    {formatMinor(totalNetBalanceMinor, cur)}
                  </h1>
                </div>

                <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 sm:gap-5 pt-2 sm:pt-0 border-t sm:border-t-0 border-white/15">
                  <div>
                    <div className="text-[11px] text-emerald-100/80">Income</div>
                    <div className="text-sm sm:text-base font-semibold font-mono tabular-nums text-emerald-200">
                      {formatMinor(periodTotals.income, cur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-emerald-100/80">Spent</div>
                    <div className="text-sm sm:text-base font-semibold font-mono tabular-nums text-white">
                      {formatMinor(periodTotals.expense, cur)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-white/15 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => openAddRecord(undefined, 'expense')}
                  className="min-h-[42px] rounded-2xl bg-white text-emerald-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Expense</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAddRecord(undefined, 'income')}
                  className="min-h-[42px] rounded-2xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <ArrowDownRight className="w-4 h-4" />
                  <span>Income</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAddRecord(undefined, 'transfer')}
                  className="min-h-[42px] rounded-2xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  <span>Transfer</span>
                </button>
              </div>
            </div>
          </>
        ) : ui.heroMode === 'mono_card' ? (
          <>
            <div className="flex justify-end">{periodControls}</div>
            {customDatePickers}
            <div className="rounded-2xl bg-slate-950 text-white dark:bg-white dark:text-black p-5 sm:p-6 border-[1.5px] border-slate-950 dark:border-white">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-zinc-400 dark:text-zinc-600 uppercase tracking-wider font-semibold">
                    <span>Net Balance</span>
                    {workspaceSwitcher}
                  </div>
                  <h1 className="mt-1.5 text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight">
                    {formatMinor(totalNetBalanceMinor, cur)}
                  </h1>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400 dark:text-zinc-600">
                    <span>
                      In{' '}
                      <strong className="font-mono tabular-nums font-semibold text-emerald-400 dark:text-emerald-700">
                        {formatMinor(periodTotals.income, cur)}
                      </strong>
                    </span>
                    <span>
                      Out{' '}
                      <strong className="font-mono tabular-nums font-semibold text-white dark:text-black">
                        {formatMinor(periodTotals.expense, cur)}
                      </strong>
                    </span>
                    <span>
                      Net{' '}
                      <strong className="font-mono tabular-nums font-semibold text-white dark:text-black">
                        {formatMinor(periodTotals.net, cur, { showSign: true })}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => openAddRecord(undefined, 'expense')}
                    className="min-h-[42px] px-3.5 rounded-xl bg-white text-black dark:bg-black dark:text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Expense</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddRecord(undefined, 'income')}
                    className="min-h-[42px] px-3.5 rounded-xl border border-zinc-700 dark:border-zinc-300 text-white dark:text-black font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
                  >
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    <span>Income</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddRecord(undefined, 'transfer')}
                    className="min-h-[42px] px-3.5 rounded-xl border border-zinc-700 dark:border-zinc-300 text-white dark:text-black font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Transfer</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : ui.heroMode === 'compact_bar' ? (
          <>
            <div className={`${ui.card} p-3.5 space-y-3`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-white">Ledger Summary</span>
                  {workspaceSwitcher}
                </div>
                {periodControls}
              </div>
              {customDatePickers}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Total balance</div>
                  <h1 className="text-lg font-bold font-mono tabular-nums text-slate-950 dark:text-white mt-0.5 truncate">
                    {formatMinor(totalNetBalanceMinor, cur)}
                  </h1>
                </div>
                <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Income</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                    {formatMinor(periodTotals.income, cur)}
                  </div>
                </div>
                <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Expenses</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5 truncate">
                    {formatMinor(periodTotals.expense, cur)}
                  </div>
                </div>
                <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Net flow</div>
                  <div
                    className={`text-lg font-bold font-mono tabular-nums mt-0.5 truncate ${
                      periodTotals.net >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatMinor(periodTotals.net, cur, { showSign: true })}
                  </div>
                </div>
              </div>
              <div className="md:hidden grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => openAddRecord(undefined, 'expense')}
                  className={`min-h-[38px] text-xs font-semibold inline-flex items-center justify-center gap-1 ${ui.primaryCta}`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" /> Expense
                </button>
                <button
                  type="button"
                  onClick={() => openAddRecord(undefined, 'income')}
                  className={`min-h-[38px] text-xs font-semibold inline-flex items-center justify-center gap-1 ${ui.inputBase}`}
                >
                  <ArrowDownRight className="w-3.5 h-3.5 text-emerald-600" /> Income
                </button>
                <button
                  type="button"
                  onClick={() => openAddRecord(undefined, 'transfer')}
                  className={`min-h-[38px] text-xs font-semibold inline-flex items-center justify-center gap-1 ${ui.inputBase}`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-slate-500" /> Transfer
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div
              className={`flex flex-col sm:flex-row sm:items-end justify-between gap-4 ${
                ui.heroMode === 'editorial'
                  ? 'pb-5 border-b border-stone-300/80 dark:border-stone-800'
                  : ''
              }`}
            >
              <div>
                <div className={`flex items-center gap-2 text-xs ${ui.mutedText}`}>
                  <span className={ui.heroMode === 'editorial' ? 'uppercase tracking-widest text-[11px]' : ''}>
                    Total balance
                  </span>
                  {workspaceSwitcher}
                </div>
                <h1 className="mt-1 text-3xl sm:text-4xl font-semibold font-mono tabular-nums tracking-tight text-slate-950 dark:text-white">
                  {formatMinor(totalNetBalanceMinor, cur)}
                </h1>
                <div className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${ui.mutedText}`}>
                  <span>
                    In{' '}
                    <strong className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatMinor(periodTotals.income, cur)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Out{' '}
                    <strong className="font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-100">
                      {formatMinor(periodTotals.expense, cur)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Net{' '}
                    <strong
                      className={`font-mono tabular-nums font-semibold ${
                        periodTotals.net >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatMinor(periodTotals.net, cur, { showSign: true })}
                    </strong>
                  </span>
                </div>
              </div>

              {periodControls}
            </div>

            {customDatePickers}

            {/* Mobile Quick Actions (< md) */}
            <div className="md:hidden grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => openAddRecord(undefined, 'expense')}
                className={`min-h-[44px] font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer ${
                  ui.heroMode === 'editorial'
                    ? 'rounded-md bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-950'
                    : 'rounded-xl bg-slate-900 dark:bg-white text-white dark:text-zinc-950'
                }`}
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Expense</span>
              </button>
              <button
                type="button"
                onClick={() => openAddRecord(undefined, 'income')}
                className={`min-h-[44px] font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer ${ui.inputBase}`}
              >
                <ArrowDownRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Income</span>
              </button>
              <button
                type="button"
                onClick={() => openAddRecord(undefined, 'transfer')}
                className={`min-h-[44px] font-semibold text-xs inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer ${ui.inputBase}`}
              >
                <ArrowLeftRight className="w-4 h-4 text-slate-500 dark:text-zinc-400" />
                <span>Transfer</span>
              </button>
            </div>
          </>
        )}
      </section>

      {/* Account Cards Strip — Adapts to all 5 UI styles */}
      <section aria-label="Account balances" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className={`text-xs font-semibold ${ui.mutedText}`}>
            Accounts
          </h2>
          {(selectedAccountIds.length > 0 || selectedCategoryId) && (
            <button
              type="button"
              onClick={clearDashboardFilters}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Clear filter
            </button>
          )}
        </div>

        <div
          className={`flex md:grid ${
            ui.accountMode === 'compact'
              ? 'md:grid-cols-3 lg:grid-cols-5 gap-2'
              : 'md:grid-cols-3 lg:grid-cols-4 gap-2.5'
          } overflow-x-auto snap-x snap-mandatory pb-1 no-scrollbar`}
        >
          {activeAccounts.map((acc) => {
            const bal = accountBalances.get(acc.id) ?? 0;
            const isSelected = selectedAccountIds.includes(acc.id);
            const dimmed = selectedAccountIds.length > 0 && !isSelected;

            if (ui.accountMode === 'solid') {
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => toggleAccountFilter(acc.id)}
                  style={{ backgroundColor: acc.color }}
                  className={`snap-start shrink-0 w-[184px] sm:w-[210px] md:w-auto text-left p-4 rounded-2xl text-white shadow-sm transition-all active:scale-[0.98] cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-950'
                      : dimmed
                        ? 'opacity-45 hover:opacity-80'
                        : 'hover:brightness-105'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-white/90 truncate">{acc.name}</span>
                    <span className="w-7 h-7 rounded-lg bg-white/20 inline-flex items-center justify-center shrink-0">
                      <AccountTypeIcon type={acc.type} className="w-3.5 h-3.5 text-white" />
                    </span>
                  </div>
                  <div className="mt-2.5 text-lg font-bold font-mono tabular-nums text-white truncate">
                    {formatMinor(bal, cur)}
                  </div>
                </button>
              );
            }

            if (ui.accountMode === 'compact') {
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => toggleAccountFilter(acc.id)}
                  className={`snap-start shrink-0 w-[166px] md:w-auto text-left px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border flex items-center justify-between gap-2 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-slate-900 dark:border-white'
                      : dimmed
                        ? 'border-slate-200 dark:border-slate-800 opacity-50'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
                      {acc.name}
                    </span>
                  </div>
                  <span className="text-xs font-bold font-mono tabular-nums text-slate-950 dark:text-white shrink-0">
                    {formatMinor(bal, cur, { compact: true })}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => toggleAccountFilter(acc.id)}
                className={`snap-start shrink-0 w-[168px] sm:w-[196px] md:w-auto text-left p-3.5 transition-all active:scale-[0.98] cursor-pointer ${ui.card} ${
                  isSelected
                    ? '!border-slate-950 dark:!border-white'
                    : dimmed
                      ? 'opacity-50 hover:opacity-85'
                      : 'hover:border-slate-400 dark:hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: acc.color }}
                  />
                  <span className={`text-xs font-medium truncate ${ui.mutedText}`}>
                    {acc.name}
                  </span>
                </div>
                <div
                  className={`mt-1.5 font-mono tabular-nums text-slate-950 dark:text-white truncate ${
                    ui.accountMode === 'bold' ? 'text-lg font-bold' : 'text-base font-semibold'
                  }`}
                >
                  {formatMinor(bal, cur)}
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={openAddAccount}
            className={`snap-start shrink-0 md:w-auto border border-dashed border-slate-300 dark:border-zinc-700 hover:border-slate-500 dark:hover:border-zinc-500 ${ui.mutedText} hover:text-slate-900 dark:hover:text-white flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
              ui.accountMode === 'compact'
                ? 'w-[120px] py-2 px-3 rounded-lg'
                : ui.accountMode === 'editorial'
                  ? 'w-[140px] sm:w-[168px] min-h-[70px] rounded-md'
                  : ui.accountMode === 'solid' || ui.accountMode === 'bold'
                    ? 'w-[140px] sm:w-[168px] min-h-[76px] rounded-2xl'
                    : 'w-[140px] sm:w-[168px] min-h-[70px] rounded-xl'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="whitespace-nowrap">Add account</span>
          </button>
        </div>

        {activeAccounts.length === 0 && (
          <div className={`${ui.card} ${ui.cardPad} flex flex-wrap items-center justify-between gap-4`}>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Add your first account
              </h3>
              <p className={`text-xs mt-0.5 ${ui.mutedText}`}>
                Start with a cash wallet, bank account, or credit card to track your balance.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddAccount}
              className={`px-4 h-9 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${ui.primaryCta}`}
            >
              <Plus className="w-3.5 h-3.5" /> Add Account
            </button>
          </div>
        )}
      </section>

      {/* Active Category Cross-Filter Note */}
      {selectedCategoryId && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-zinc-900 text-xs text-slate-700 dark:text-zinc-300">
          <span>
            Category: <strong className="text-slate-950 dark:text-white">{catMap.get(selectedCategoryId)?.name ?? 'Selected'}</strong>
          </span>
          <button
            type="button"
            onClick={() => setSelectedCategoryId(null)}
            className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}

      {/* Core Clean 2-Column Section: Recent Activity + Spending by Category */}
      {(isVisible('last_records') || isVisible('expenses_structure')) && (
        <div className={`grid grid-cols-1 lg:grid-cols-12 ${gridGap}`}>
          {/* Recent Activity */}
          {isVisible('last_records') && (
            <article className={`lg:col-span-7 ${ui.card} ${ui.cardPad} flex flex-col`}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-[16px] sm:text-sm font-semibold text-slate-900 dark:text-white tracking-tight">
                  Recent activity
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('records')}
                  className={`text-[13px] sm:text-xs font-medium ${ui.mutedText} hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer`}
                >
                  All records <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {lastRecords.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
                  <p className={`text-xs ${ui.mutedText}`}>No records in this period.</p>
                  <button
                    type="button"
                    onClick={() => openAddRecord()}
                    className={`mt-3 px-3.5 h-9 text-xs font-semibold cursor-pointer ${ui.primaryCta}`}
                  >
                    Add record
                  </button>
                </div>
              ) : (
                <div className={`divide-y ${ui.borderDivider}`}>
                  {lastRecords.map((rec) => {
                    const cat = catMap.get(rec.categoryId);
                    const acc = accMap.get(rec.accountId);
                    const amtDisplay = convertMinor(rec.amountMinor, rec.currency, cur, fxRatesToInr, rec.fxRateAtEntry);
                    const isPos = rec.type === 'income' || rec.transferDirection === 'in';
                    return (
                      <div
                        key={rec.id}
                        onClick={() => {
                          if (window.innerWidth < 640) openEditRecord(rec);
                        }}
                        className="py-3 first:pt-1 last:pb-1 flex items-center gap-3 group cursor-pointer sm:cursor-default"
                      >
                        <CategoryIconCircle
                          icon={cat?.icon ?? 'tag'}
                          color={cat?.color ?? '#64748B'}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[15px] sm:text-sm font-medium text-slate-900 dark:text-white truncate leading-snug">
                            {rec.note || cat?.name || 'Transaction'}
                          </div>
                          <div className="text-[13px] sm:text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                            {acc?.name ?? 'Account'} · {formatShortDate(toLocalDateKey(rec.occurredAt))} · {toLocalTimeString(rec.occurredAt)}
                          </div>
                        </div>
                        <div className="text-right shrink-0 flex items-center gap-1.5">
                          <span
                            className={`text-[15px] sm:text-sm font-semibold font-mono tabular-nums tracking-[-0.02em] ${
                              rec.type === 'transfer'
                                ? 'text-sky-600 dark:text-sky-400'
                                : isPos
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-900 dark:text-zinc-100'
                            }`}
                          >
                            {formatMinor(isPos ? amtDisplay : -amtDisplay, cur, { showSign: true })}
                          </span>
                          <div className="hidden sm:flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={() => openEditRecord(rec)}
                              aria-label="Edit record"
                              className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteRecordWithUndo(rec)}
                              aria-label="Delete record"
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          )}

          {/* Spending by Category */}
          {isVisible('expenses_structure') && (
            <article className={`lg:col-span-5 ${ui.card} ${ui.cardPad} flex flex-col`}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Spending
                </h2>
                <button
                  type="button"
                  onClick={() => toggleTableMode('expenses_structure')}
                  className="text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {tableModes['expenses_structure'] ? 'Chart' : 'Table'}
                </button>
              </div>

              <div className="flex items-baseline justify-between gap-2 mb-3">
                <div className="text-xl font-semibold font-mono tabular-nums text-slate-950 dark:text-white">
                  {formatMinor(spendingByCat.totalExpenseMinor, cur)}
                </div>
                {prevSpending > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      spendingDeltaPct <= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {spendingDeltaPct > 0 ? `+${spendingDeltaPct}%` : `${spendingDeltaPct}%`} vs prev
                  </span>
                )}
              </div>

              {spendingByCat.slices.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">No expenses in this period.</p>
                </div>
              ) : tableModes['expenses_structure'] ? (
                <div className="max-h-60 overflow-y-auto thin-scrollbar">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-400 border-b border-slate-100 dark:border-zinc-800">
                        <th className="py-1.5 font-medium">Category</th>
                        <th className="py-1.5 font-medium text-right">Share</th>
                        <th className="py-1.5 font-medium text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spendingByCat.slices.map((s) => (
                        <tr key={s.categoryId} className="border-b border-slate-50 dark:border-zinc-800/60">
                          <td className="py-2 text-slate-800 dark:text-zinc-200">{s.name}</td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-500">{s.percent}%</td>
                          <td className="py-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                            {formatMinor(s.amountMinor, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <>
                  <ChunkErrorBoundary compact>
                    <Suspense fallback={<ChartSkeleton heightClass="h-36" />}>
                      <SpendingDonutChart
                        slices={spendingByCat.slices}
                        currency={cur}
                        selectedCategoryId={selectedCategoryId}
                        onSelectCategory={setSelectedCategoryId}
                      />
                    </Suspense>
                  </ChunkErrorBoundary>

                  <div className="mt-2 space-y-1">
                    {spendingByCat.slices.slice(0, 5).map((s) => (
                      <button
                        key={s.categoryId}
                        type="button"
                        onClick={() =>
                          setSelectedCategoryId(
                            selectedCategoryId === s.categoryId ? null : s.categoryId,
                          )
                        }
                        className={`w-full flex items-center justify-between gap-2 text-xs py-1.5 px-1.5 rounded-lg transition-colors cursor-pointer ${
                          selectedCategoryId === s.categoryId
                            ? 'bg-slate-100 dark:bg-zinc-800'
                            : 'hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="truncate text-slate-700 dark:text-zinc-200 font-medium">
                            {s.name}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300 shrink-0">
                          {formatMinor(s.amountMinor, cur, { compact: true })}{' '}
                          <span className="text-slate-400">· {s.percent}%</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </article>
          )}
        </div>
      )}

      {/* Core Clean 2-Column Section: Cash Flow + Budgets & Bills */}
      {(isVisible('cash_flow') || isVisible('budgets_planned')) && (
        <div className={`grid grid-cols-1 lg:grid-cols-12 ${gridGap}`}>
          {isVisible('cash_flow') && (
            <article className={`lg:col-span-7 ${ui.card} ${ui.cardPad} flex flex-col`}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Cash flow
                </h2>
                <button
                  type="button"
                  onClick={() => toggleTableMode('cash_flow')}
                  className="text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {tableModes['cash_flow'] ? 'Chart' : 'Table'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500 dark:text-zinc-400 mb-4">
                <span>
                  Income{' '}
                  <strong className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatMinor(cashFlow.totalIncomeMinor, cur, { compact: true })}
                  </strong>
                </span>
                <span>
                  Expenses{' '}
                  <strong className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                    {formatMinor(cashFlow.totalExpenseMinor, cur, { compact: true })}
                  </strong>
                </span>
                <span>
                  Savings rate{' '}
                  <strong className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {cashFlow.savingsRatePct}%
                  </strong>
                </span>
              </div>

              {tableModes['cash_flow'] ? (
                <div className="max-h-52 overflow-y-auto thin-scrollbar">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-400 border-b border-slate-100 dark:border-zinc-800">
                        <th className="py-1.5 font-medium">Period</th>
                        <th className="py-1.5 font-medium text-right">Income</th>
                        <th className="py-1.5 font-medium text-right">Expense</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cashFlow.buckets.map((b) => (
                        <tr key={b.key} className="border-b border-slate-50 dark:border-zinc-800/60">
                          <td className="py-2 text-slate-700 dark:text-zinc-300">{b.label}</td>
                          <td className="py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatMinor(b.incomeMinor, cur)}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            {formatMinor(b.expenseMinor, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ChunkErrorBoundary compact>
                  <Suspense fallback={<ChartSkeleton heightClass="h-48 mt-auto" />}>
                    <CashFlowBarChart buckets={cashFlow.buckets} currency={cur} />
                  </Suspense>
                </ChunkErrorBoundary>
              )}
            </article>
          )}

          {isVisible('budgets_planned') && (
            <article className={`lg:col-span-5 ${ui.card} ${ui.cardPad} flex flex-col space-y-5`}>
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Monthly budgets
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('budgets')}
                    className="text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Manage
                  </button>
                </div>

                <div className="space-y-3">
                  {budgetRows.slice(0, 4).map((row) => {
                    const barColor =
                      row.pct >= prefs.budgetAlertPct
                        ? 'bg-rose-500'
                        : row.pct >= prefs.budgetWarnPct
                          ? 'bg-amber-500'
                          : 'bg-emerald-600';
                    return (
                      <div key={row.budget.id}>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                            {row.category?.name ?? 'Category'}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-zinc-400">
                            {formatMinor(row.spentMinor, cur, { compact: true })} / {formatMinor(row.limitMinor, cur, { compact: true })}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${Math.min(100, row.pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {budgetRows.length === 0 && (
                    <p className="text-xs text-slate-500 dark:text-zinc-400">No monthly budgets set.</p>
                  )}
                </div>
              </div>

              {plannedPayments.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-zinc-800/80">
                  <h3 className="text-xs font-medium text-slate-500 dark:text-zinc-400 mb-2.5">
                    Upcoming bills
                  </h3>
                  <div className="space-y-2.5">
                    {plannedPayments.slice(0, 3).map((plan) => {
                      const amtDisplay = convertMinor(plan.amountMinor, plan.currency, cur, fxRatesToInr);
                      return (
                        <div key={plan.id} className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                              {plan.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                              Due {formatShortDate(plan.nextDueDate)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                              {formatMinor(amtDisplay, cur, { compact: true })}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handlePayPlanned(plan.id)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-[11px] font-medium text-slate-800 dark:text-zinc-200 cursor-pointer"
                            >
                              Pay
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          )}
        </div>
      )}

      {/* Optional Progressive Disclosure for Secondary Analytical Charts */}
      {hasSecondaryWidgets && (
        <div className={ui.sectionGap}>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setShowMoreInsights((v) => !v)}
              className={`h-9 px-4 text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-85 cursor-pointer ${ui.inputBase}`}
            >
              <span>{showMoreInsights ? 'Hide extra charts' : 'More insights'}</span>
              {showMoreInsights ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {showMoreInsights && (
            <div className={`grid grid-cols-1 lg:grid-cols-12 ${gridGap} animate-view-in`}>
              {/* Balance Trend */}
              {isVisible('balance_trend') && (
                <article className={`lg:col-span-6 ${ui.card} ${ui.cardPad} flex flex-col`}>
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Balance trend
                    </h2>
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        balanceDeltaPct >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {balanceDeltaPct >= 0 ? `+${balanceDeltaPct}%` : `${balanceDeltaPct}%`}
                    </span>
                  </div>
                  <ChunkErrorBoundary compact>
                    <Suspense fallback={<ChartSkeleton heightClass="h-44" />}>
                      <BalanceTrendAreaChart data={balanceTrend} currency={cur} />
                    </Suspense>
                  </ChunkErrorBoundary>
                </article>
              )}

              {/* Health Overview */}
              {isVisible('gauges') && (
                <article className={`lg:col-span-6 ${ui.card} ${ui.cardPad} flex flex-col`}>
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Financial health
                    </h2>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                      {gauges.spendingPct}% of budget
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 my-auto py-2">
                    <SemiCircularGauge
                      title="Balance"
                      valueText={formatMinor(gauges.balanceMinor, cur, { compact: true })}
                      statusText={gauges.balanceStatus}
                      score={gauges.balanceScore}
                    />
                    <SemiCircularGauge
                      title="Cash Flow"
                      valueText={formatMinor(gauges.cashFlowMinor, cur, { compact: true, showSign: true })}
                      statusText={gauges.cashFlowStatus}
                      score={gauges.cashFlowScore}
                    />
                    <SemiCircularGauge
                      title="Spending"
                      valueText={formatMinor(gauges.spendingMinor, cur, { compact: true })}
                      statusText={gauges.spendingStatus}
                      score={gauges.spendingScore}
                    />
                  </div>
                </article>
              )}

              {/* Period Comparison */}
              {isVisible('period_comparison') && (
                <article className={`lg:col-span-7 ${ui.card} ${ui.cardPad} flex flex-col`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Period comparison
                    </h2>
                    <div className="inline-flex p-0.5 bg-slate-100 dark:bg-zinc-800 rounded-lg">
                      {([
                        { id: 'cashflow', label: 'Cash flow' },
                        { id: 'expense', label: 'Expense' },
                        { id: 'income', label: 'Income' },
                      ] as const).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setCompareMode(m.id)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                            compareMode === m.id
                              ? 'bg-white dark:bg-zinc-900 text-slate-950 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <ChunkErrorBoundary compact>
                    <Suspense fallback={<ChartSkeleton heightClass="h-44" />}>
                      <PeriodComparisonLineChart data={periodComparison} currency={cur} />
                    </Suspense>
                  </ChunkErrorBoundary>
                </article>
              )}

              {/* Spending Calendar */}
              {isVisible('spending_calendar') && (
                <article className={`lg:col-span-5 ${ui.card} ${ui.cardPad} flex flex-col`}>
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Spending calendar
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      {calendarData.monthLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                      <span key={d} className="font-medium text-slate-400 pb-1">
                        {d}
                      </span>
                    ))}
                    {calendarData.weeks.map((wk, wIdx) => (
                      <React.Fragment key={`${wk.weekNumber}-${wIdx}`}>
                        {wk.days.map((day, dIdx) => {
                          if (!day.dateKey || !day.dayNum) {
                            return <span key={dIdx} className="h-8" />;
                          }
                          const bgClass =
                            day.intensity === 4
                              ? 'bg-rose-700 text-white'
                              : day.intensity === 3
                                ? 'bg-rose-500 text-white'
                                : day.intensity === 2
                                  ? 'bg-rose-200 dark:bg-rose-900/70 text-rose-950 dark:text-rose-100'
                                  : day.intensity === 1
                                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200'
                                    : 'bg-slate-50 dark:bg-zinc-800/50 text-slate-600 dark:text-zinc-400';

                          return (
                            <button
                              key={day.dateKey}
                              type="button"
                              onClick={() =>
                                setSelectedCalDay(selectedCalDay === day.dateKey ? null : day.dateKey)
                              }
                              title={`${formatShortDate(day.dateKey)}: ${formatMinor(day.expenseMinor, cur)}`}
                              className={`h-8 rounded-md font-mono text-[11px] font-medium flex items-center justify-center cursor-pointer ${bgClass} ${
                                day.isToday ? 'ring-1 ring-slate-900 dark:ring-white' : ''
                              } ${selectedCalDay === day.dateKey ? 'ring-2 ring-emerald-500' : ''}`}
                            >
                              {day.dayNum}
                            </button>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>

                  {selectedCalDay && (
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-slate-700 dark:text-zinc-200">
                          {formatShortDate(selectedCalDay)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedCalDay(null)}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {selectedDayRecords.length === 0 ? (
                        <p className="text-xs text-slate-500">No expenses logged on this day.</p>
                      ) : (
                        <div className="space-y-1">
                          {selectedDayRecords.map((r) => (
                            <div key={r.id} className="flex items-center justify-between text-xs">
                              <span className="truncate text-slate-700 dark:text-zinc-300">
                                {r.note || catMap.get(r.categoryId)?.name}
                              </span>
                              <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400 shrink-0 ml-2">
                                -{formatMinor(convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry), cur)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              )}
            </div>
          )}
        </div>
      )}

      {/* Empty dashboard recovery if user hid all widgets */}
      {prefs.visibleWidgets.length === 0 && (
        <div className={`${ui.card} p-10 text-center`}>
          <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">All sections are hidden.</p>
          <button
            type="button"
            onClick={() => setWidgetMenuOpen(true)}
            className={`mt-3 px-4 py-2 text-xs font-semibold cursor-pointer ${ui.primaryCta}`}
          >
            Choose sections
          </button>
        </div>
      )}
    </div>
  );
}
