import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronLeft, ChevronRight, Search, Table2 } from 'lucide-react';
import { useApp } from './AppContext.tsx';
import { CategoryIconCircle } from './CategoryIcon.tsx';
import { getUiTokens } from './uiStyles.ts';
import {
  computeBalanceTrend,
  computeCashFlowSeries,
  computeSpendingByCategory,
  filterRecordsForWindow,
} from '../local/analytics.ts';
import { formatMonthYear } from '../shared/dates.ts';
import { convertMinor, formatMinor } from '../shared/money.ts';

type AnalyticsSubTab = 'report' | 'balance' | 'cashflow' | 'categories';

export function AnalyticsView() {
  const {
    accounts,
    categories,
    records,
    prefs,
    fxRatesToInr,
    datePreset,
    setDatePreset,
    setDateOffset,
    dateWindow,
    selectedAccountIds,
    setSelectedAccountIds,
    setSelectedCategoryId,
    setActiveTab,
    uiStyle,
  } = useApp();

  const ui = getUiTokens(uiStyle);
  const [subTab, setSubTab] = useState<AnalyticsSubTab>('report');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [tableView, setTableView] = useState(false);

  const cur = prefs.displayCurrency;
  const archivedIds = useMemo(
    () => new Set(accounts.filter((a) => a.archived).map((a) => a.id)),
    [accounts],
  );

  const currRecs = useMemo(() => {
    const base = filterRecordsForWindow(records, dateWindow, selectedAccountIds, null, archivedIds);
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((r) => r.note.toLowerCase().includes(q) || r.payer.toLowerCase().includes(q));
  }, [records, dateWindow, selectedAccountIds, archivedIds, deferredSearch]);

  const prevRecs = useMemo(
    () =>
      subTab === 'report'
        ? filterRecordsForWindow(
            records,
            { start: dateWindow.prevStart, end: dateWindow.prevEnd },
            selectedAccountIds,
            null,
            archivedIds,
          )
        : [],
    [subTab, records, dateWindow, selectedAccountIds, archivedIds],
  );

  const currLabel = formatMonthYear(dateWindow.start);
  const prevLabel = formatMonthYear(dateWindow.prevStart);

  // Lightweight sidebar KPI summary so we don't compute full cashFlow buckets on other sub-tabs
  const periodKpis = useMemo(() => {
    let incomeMinor = 0;
    let expenseMinor = 0;
    for (const r of currRecs) {
      if (r.type === 'transfer') continue;
      const amt = convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry);
      if (r.type === 'income') incomeMinor += amt;
      else expenseMinor += amt;
    }
    const netMinor = incomeMinor - expenseMinor;
    const savingsRatePct =
      incomeMinor > 0 ? Math.round(((incomeMinor - expenseMinor) / incomeMinor) * 1000) / 10 : 0;
    return { netMinor, savingsRatePct };
  }, [currRecs, cur, fxRatesToInr]);

  // Sub-tab gated computations
  const reportData = useMemo(() => {
    if (subTab !== 'report') {
      return {
        currIncomeTotal: 0,
        prevIncomeTotal: 0,
        currExpenseTotal: 0,
        prevExpenseTotal: 0,
        expenseRows: [],
      };
    }

    const sumByCat = (list: typeof currRecs, kind: 'income' | 'expense') => {
      const m = new Map<string, number>();
      let total = 0;
      for (const r of list) {
        if (r.type !== kind) continue;
        const amt = convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry);
        total += amt;
        m.set(r.categoryId, (m.get(r.categoryId) ?? 0) + amt);
      }
      return { map: m, total };
    };

    const currInc = sumByCat(currRecs, 'income');
    const prevInc = sumByCat(prevRecs, 'income');
    const currExp = sumByCat(currRecs, 'expense');
    const prevExp = sumByCat(prevRecs, 'expense');

    const expenseRows = categories
      .filter((c) => !c.name.toLowerCase().includes('income'))
      .map((c) => ({
        category: c,
        currMinor: currExp.map.get(c.id) ?? 0,
        prevMinor: prevExp.map.get(c.id) ?? 0,
      }));

    return {
      currIncomeTotal: currInc.total,
      prevIncomeTotal: prevInc.total,
      currExpenseTotal: currExp.total,
      prevExpenseTotal: prevExp.total,
      expenseRows,
    };
  }, [subTab, currRecs, prevRecs, categories, cur, fxRatesToInr]);

  const balanceTrend = useMemo(
    () =>
      subTab === 'balance'
        ? computeBalanceTrend(accounts, records, dateWindow, selectedAccountIds, cur, fxRatesToInr)
        : [],
    [subTab, accounts, records, dateWindow, selectedAccountIds, cur, fxRatesToInr],
  );

  const cashFlow = useMemo(
    () =>
      subTab === 'cashflow'
        ? computeCashFlowSeries(currRecs, dateWindow, cur, fxRatesToInr)
        : { buckets: [], totalIncomeMinor: 0, totalExpenseMinor: 0, netMinor: 0, savingsRatePct: 0 },
    [subTab, currRecs, dateWindow, cur, fxRatesToInr],
  );

  const spendingByCat = useMemo(
    () =>
      subTab === 'categories'
        ? computeSpendingByCategory(currRecs, categories, cur, fxRatesToInr)
        : { slices: [], totalExpenseMinor: 0 },
    [subTab, currRecs, categories, cur, fxRatesToInr],
  );

  const drillIntoCategory = (catId: string) => {
    setSelectedCategoryId(catId);
    setActiveTab('records');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6 min-w-0">
      {/* Left Filter Sidebar */}
      <aside className={`min-w-0 lg:col-span-3 ${ui.card} ${ui.cardPad} h-fit space-y-4`}>
        <h1 className="text-xl font-bold font-display">
          Analytics
        </h1>

        <div>
          <label htmlFor="an-search" className="block text-xs font-semibold opacity-80 mb-1.5">
            Search
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="an-search"
              type="text"
              placeholder="Filter note or payer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`w-full h-10 pl-9 pr-3 text-sm ${ui.inputBase}`}
            />
          </div>
        </div>

        <div>
          <label htmlFor="an-acct" className="block text-xs font-semibold opacity-80 mb-1.5">
            Accounts
          </label>
          <select
            id="an-acct"
            value={selectedAccountIds[0] ?? ''}
            onChange={(e) => setSelectedAccountIds(e.target.value ? [e.target.value] : [])}
            className={`w-full h-10 px-3 text-sm ${ui.inputBase}`}
          >
            <option value="">All active accounts</option>
            {accounts
              .filter((a) => !a.archived)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setSearch('');
            setSelectedAccountIds([]);
          }}
          className="w-full h-10 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
        >
          Reset Filter
        </button>

        {/* Key Period KPI Summary */}
        <div className="pt-4 border-t border-slate-100 dark:border-zinc-800 space-y-2.5 text-xs">
          <div className="flex justify-between">
            <span className={ui.mutedText}>Savings Rate</span>
            <span className="font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
              {periodKpis.savingsRatePct}%
            </span>
          </div>
          <div className="flex justify-between">
            <span className={ui.mutedText}>Net Cash Flow</span>
            <span className="font-mono tabular-nums font-bold">
              {formatMinor(periodKpis.netMinor, cur, { showSign: true })}
            </span>
          </div>
          <div className="flex justify-between">
            <span className={ui.mutedText}>Transactions</span>
            <span className="font-mono tabular-nums font-semibold">
              {currRecs.length}
            </span>
          </div>
        </div>
      </aside>

      {/* Right Main Analytics Viewport */}
      <section className="min-w-0 lg:col-span-9 space-y-4">
        {/* Period Controls + Sub-Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {([
              { id: 'report', label: 'Incomes & Expenses Report' },
              { id: 'balance', label: 'Balance Trend' },
              { id: 'cashflow', label: 'Cash flow' },
              { id: 'categories', label: 'Category Breakdown' },
            ] as Array<{ id: AnalyticsSubTab; label: string }>).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  subTab === tab.id
                    ? ui.primaryCta
                    : `${ui.inputBase} hover:opacity-85`
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setDateOffset((n) => n - 1)}
              aria-label="Previous period"
              className={`w-9 h-9 inline-flex items-center justify-center cursor-pointer ${ui.inputBase}`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              aria-label="Analytics period"
              value={datePreset}
              onChange={(e) => {
                setDatePreset(e.target.value as typeof datePreset);
                setDateOffset(0);
              }}
              className={`h-9 px-3 text-xs font-semibold ${ui.inputBase}`}
            >
              <option value="this_month">{dateWindow.label}</option>
              <option value="30D">Last 30 days</option>
              <option value="12M">Last 12 months</option>
            </select>
            <button
              type="button"
              onClick={() => setDateOffset((n) => n + 1)}
              aria-label="Next period"
              className={`w-9 h-9 inline-flex items-center justify-center cursor-pointer ${ui.inputBase}`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-Tab 1: Incomes & Expenses Report */}
        {subTab === 'report' && (
          <div className="space-y-4">
            <div className={`${ui.card} overflow-hidden`}>
              <div className={`grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] sm:grid-cols-12 items-end gap-x-2 sm:gap-x-3 px-3.5 sm:px-5 py-3 border-b border-slate-100 dark:border-zinc-800 text-[11px] sm:text-xs font-bold ${ui.mutedText}`}>
                <div className="sm:col-span-6" />
                <div className="sm:col-span-3 text-right leading-tight">{currLabel}</div>
                <div className="sm:col-span-3 text-right leading-tight">{prevLabel}</div>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] sm:grid-cols-12 items-center gap-x-2 sm:gap-x-3 px-3.5 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-zinc-800/40 text-xs sm:text-sm font-bold">
                <div className="sm:col-span-6 min-w-0 truncate">Total Income</div>
                <div className="sm:col-span-3 text-right font-mono tabular-nums whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                  {formatMinor(reportData.currIncomeTotal, cur)}
                </div>
                <div className={`sm:col-span-3 text-right font-mono tabular-nums whitespace-nowrap ${ui.mutedText}`}>
                  {formatMinor(reportData.prevIncomeTotal, cur)}
                </div>
              </div>
            </div>

            <div className={`${ui.card} overflow-hidden`}>
              <div className={`grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] sm:grid-cols-12 items-end gap-x-2 sm:gap-x-3 px-3.5 sm:px-5 py-3 border-b border-slate-100 dark:border-zinc-800 text-[11px] sm:text-xs font-bold ${ui.mutedText}`}>
                <div className="sm:col-span-6" />
                <div className="sm:col-span-3 text-right leading-tight">{currLabel}</div>
                <div className="sm:col-span-3 text-right leading-tight">{prevLabel}</div>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] sm:grid-cols-12 items-center gap-x-2 sm:gap-x-3 px-3.5 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-zinc-800/40 text-xs sm:text-sm font-bold border-b border-slate-100 dark:border-zinc-800">
                <div className="sm:col-span-6 min-w-0 truncate">Total Expense</div>
                <div className="sm:col-span-3 text-right font-mono tabular-nums whitespace-nowrap text-rose-600 dark:text-rose-400">
                  {formatMinor(-reportData.currExpenseTotal, cur)}
                </div>
                <div className={`sm:col-span-3 text-right font-mono tabular-nums whitespace-nowrap ${ui.mutedText}`}>
                  {formatMinor(-reportData.prevExpenseTotal, cur)}
                </div>
              </div>

              <div className={`divide-y ${ui.borderDivider}`}>
                {reportData.expenseRows.map((row) => (
                  <button
                    key={row.category.id}
                    type="button"
                    onClick={() => drillIntoCategory(row.category.id)}
                    className="w-full grid grid-cols-[minmax(0,1fr)_5.75rem_5.75rem] sm:grid-cols-12 items-center gap-x-2 sm:gap-x-3 px-3.5 sm:px-5 py-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                  >
                    <div className="sm:col-span-6 flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <CategoryIconCircle icon={row.category.icon} color={row.category.color} size="sm" />
                      <span className="text-xs sm:text-sm font-medium truncate">
                        {row.category.name}
                      </span>
                    </div>
                    <div className="sm:col-span-3 text-right font-mono tabular-nums whitespace-nowrap text-xs sm:text-sm font-semibold">
                      {row.currMinor > 0 ? formatMinor(-row.currMinor, cur) : formatMinor(0, cur)}
                    </div>
                    <div className={`sm:col-span-3 text-right font-mono tabular-nums whitespace-nowrap text-xs sm:text-sm ${ui.mutedText}`}>
                      {row.prevMinor > 0 ? formatMinor(-row.prevMinor, cur) : formatMinor(0, cur)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Sub-Tab 2: Full Balance Trend */}
        {subTab === 'balance' && (
          <div className={`${ui.card} ${ui.cardPad}`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold font-display">
                Net Balance Trajectory ({dateWindow.label})
              </h2>
              <button
                type="button"
                onClick={() => setTableView((v) => !v)}
                className={`px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${ui.inputBase}`}
              >
                <Table2 className="w-3.5 h-3.5" />
                {tableView ? 'Chart View' : 'Table View'}
              </button>
            </div>
            {tableView ? (
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className={`text-left border-b border-slate-100 dark:border-zinc-800 ${ui.mutedText}`}>
                      <th className="py-2">Period</th>
                      <th className="py-2 text-right">Closing Net Balance</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${ui.borderDivider}`}>
                    {balanceTrend.map((pt) => (
                      <tr key={pt.dateKey}>
                        <td className="py-2">{pt.label}</td>
                        <td className="py-2 text-right font-mono tabular-nums font-semibold">
                          {formatMinor(pt.balanceMinor, cur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={balanceTrend}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#94A3B8' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => formatMinor(Math.round(v * 100), cur, { compact: true })}
                    />
                    <Tooltip
                      formatter={(val: unknown) => [formatMinor(Math.round(Number(val) * 100), cur), 'Balance']}
                      contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '10px', color: '#F8FAFC' }}
                    />
                    <Area type="monotone" dataKey="balanceMajor" stroke="#2563EB" strokeWidth={2.5} fill="#2563EB" fillOpacity={0.14} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}

        {/* Sub-Tab 3: Cash Flow */}
        {subTab === 'cashflow' && (
          <div className={`${ui.card} ${ui.cardPad}`}>
            <h2 className="text-base font-bold font-display mb-4">
              Income vs Expenses ({dateWindow.label})
            </h2>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashFlow.buckets}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatMinor(Math.round(v * 100), cur, { compact: true })}
                  />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => [
                      formatMinor(Math.round(Number(val) * 100), cur),
                      name === 'incomeMajor' ? 'Income' : 'Expenses',
                    ]}
                    contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '10px', color: '#F8FAFC' }}
                  />
                  <Bar dataKey="incomeMajor" fill="#10B981" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="expenseMajor" fill="#EF4444" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Sub-Tab 4: Category Breakdown Bars */}
        {subTab === 'categories' && (
          <div className={`${ui.card} ${ui.cardPad} space-y-4`}>
            <h2 className="text-base font-bold font-display">
              Category Spending Breakdown
            </h2>
            {spendingByCat.slices.length === 0 ? (
              <p className={`text-sm ${ui.mutedText}`}>No expense data for this period.</p>
            ) : (
              <div className="space-y-3.5">
                {spendingByCat.slices.map((s) => (
                  <button
                    key={s.categoryId}
                    type="button"
                    onClick={() => drillIntoCategory(s.categoryId)}
                    className="w-full text-left group cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="flex items-center gap-2 font-semibold group-hover:text-emerald-600">
                        <CategoryIconCircle icon={s.icon} color={s.color} size="sm" />
                        {s.name} ({s.count})
                      </span>
                      <span className="font-mono tabular-nums font-bold">
                        {formatMinor(s.amountMinor, cur)} · {s.percent}%
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${s.percent}%`, backgroundColor: s.color }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
