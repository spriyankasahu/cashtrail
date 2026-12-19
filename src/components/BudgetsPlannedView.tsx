import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { useApp } from './AppContext.tsx';
import { CategoryIconCircle } from './CategoryIcon.tsx';
import { getUiTokens } from './uiStyles.ts';
import {
  markPlannedPaymentPaidLocal,
  softDeleteEntityLocal,
  upsertEntityLocal,
} from '../local/db.ts';
import { formatShortDate, toLocalDateKey } from '../shared/dates.ts';
import { convertMinor, formatMinor, generateUuidV7, majorToMinor } from '../shared/money.ts';
import type { RecurrenceFrequency } from '../shared/types.ts';

export function BudgetsPlannedView() {
  const {
    activeWorkspace,
    accounts,
    categories,
    records,
    budgets,
    plannedPayments,
    prefs,
    fxRatesToInr,
    uiStyle,
    showToast,
  } = useApp();

  const ui = getUiTokens(uiStyle);
  const cur = prefs.displayCurrency;
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived && !a.deletedAt), [accounts]);
  const archivedIds = useMemo(
    () => new Set(accounts.filter((a) => a.archived).map((a) => a.id)),
    [accounts],
  );
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  // Add Budget form
  const [budgetCatId, setBudgetCatId] = useState('');
  const [budgetLimitStr, setBudgetLimitStr] = useState('');

  // Add Planned Payment form
  const [planTitle, setPlanTitle] = useState('');
  const [planAmountStr, setPlanAmountStr] = useState('');
  const [planType] = useState<'expense' | 'income'>('expense');
  const [planCatId, setPlanCatId] = useState('');
  const [planAccId, setPlanAccId] = useState('');
  const [planFreq, setPlanFreq] = useState<RecurrenceFrequency>('monthly');
  const [planDueDate, setPlanDueDate] = useState(
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  );

  const monthPrefix = useMemo(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const todayKey = useMemo(() => toLocalDateKey(new Date().toISOString()), []);

  const budgetRows = useMemo(() => {
    if (budgets.length === 0) return [];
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
  }, [budgets, catMap, records, archivedIds, monthPrefix, cur, fxRatesToInr]);

  const handleAddBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !budgetCatId) return;
    const displayMinor = majorToMinor(budgetLimitStr);
    if (displayMinor <= 0) return;
    const inrMinor = convertMinor(displayMinor, cur, 'INR', fxRatesToInr);
    const existing = budgets.find((b) => b.categoryId === budgetCatId);
    const nowIso = new Date().toISOString();
    await upsertEntityLocal('budgets', {
      id: existing ? existing.id : generateUuidV7(),
      workspaceId: activeWorkspace.id,
      categoryId: budgetCatId,
      period: 'monthly',
      limitMinor: inrMinor,
      rollover: false,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: existing?.version ?? 1,
    });
    setBudgetLimitStr('');
    showToast(existing ? 'Budget limit updated.' : 'Monthly budget created.', 'success');
  };

  const handleAddPlanned = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !planTitle.trim()) return;
    const amtMinor = majorToMinor(planAmountStr);
    if (amtMinor <= 0) return;
    const nowIso = new Date().toISOString();
    await upsertEntityLocal('plannedPayments', {
      id: generateUuidV7(),
      workspaceId: activeWorkspace.id,
      title: planTitle.trim(),
      type: planType,
      amountMinor: amtMinor,
      currency: cur,
      accountId: planAccId || activeAccounts[0]?.id || '',
      categoryId: planCatId || categories[0]?.id || '',
      frequency: planFreq,
      nextDueDate: planDueDate,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    });
    setPlanTitle('');
    setPlanAmountStr('');
    showToast('Planned payment scheduled.', 'success');
  };

  const handleMarkPaid = async (planId: string) => {
    const plan = plannedPayments.find((p) => p.id === planId);
    if (!plan) return;
    const res = await markPlannedPaymentPaidLocal(plan, fxRatesToInr);
    if (res.created) {
      showToast(`Recorded "${plan.title}" and rolled next due date.`, 'success');
    } else {
      showToast('Already recorded for this due date.', 'info');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6">
      {/* Left 6 Cols: Monthly Budgets */}
      <section className="lg:col-span-6 space-y-4">
        <div className={`${ui.card} ${ui.cardPad}`}>
          <h1 className="text-lg font-bold font-display mb-1">
            Monthly Budgets
          </h1>
          <p className={`text-xs mb-4 ${ui.mutedText}`}>
            Amber alert at {prefs.budgetWarnPct}% · Red alert at {prefs.budgetAlertPct}% (adjustable in Settings).
          </p>

          <form onSubmit={handleAddBudget} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 mb-5">
            <select
              required
              aria-label="Budget category"
              value={budgetCatId}
              onChange={(e) => setBudgetCatId(e.target.value)}
              className={`sm:col-span-5 h-10 px-3 text-xs ${ui.inputBase}`}
            >
              <option value="">Choose category</option>
              {categories
                .filter((c) => !c.name.toLowerCase().includes('income'))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <input
              required
              type="number"
              step="0.01"
              min="1"
              placeholder={`Limit (${cur})`}
              value={budgetLimitStr}
              onChange={(e) => setBudgetLimitStr(e.target.value)}
              className={`sm:col-span-4 h-10 px-3 font-mono text-xs ${ui.inputBase}`}
            />
            <button
              type="submit"
              className={`sm:col-span-3 h-10 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${ui.primaryCta}`}
            >
              <Plus className="w-4 h-4" /> Set Limit
            </button>
          </form>

          <div className="space-y-3">
            {budgetRows.map((row) => {
              const status =
                row.pct >= prefs.budgetAlertPct
                  ? { label: 'Over budget', bar: 'bg-rose-500', text: 'text-rose-600 dark:text-rose-400' }
                  : row.pct >= prefs.budgetWarnPct
                    ? { label: 'Near limit', bar: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400' }
                    : { label: 'On track', bar: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400' };
              const remaining = row.limitMinor - row.spentMinor;
              return (
                <div key={row.budget.id} className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-zinc-950/50 border border-slate-100 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CategoryIconCircle
                        icon={row.category?.icon ?? 'tag'}
                        color={row.category?.color ?? '#64748B'}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-bold truncate">
                          {row.category?.name ?? 'Category'}
                        </div>
                        <div className={`text-[11px] font-semibold ${status.text}`}>
                          {status.label} · {row.pct}% used
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-right font-mono tabular-nums text-xs">
                        <div className="font-bold">
                          {formatMinor(row.spentMinor, cur)} / {formatMinor(row.limitMinor, cur)}
                        </div>
                        <div className={`text-[11px] ${ui.mutedText}`}>
                          {remaining >= 0
                            ? `${formatMinor(remaining, cur)} left`
                            : `${formatMinor(Math.abs(remaining), cur)} over`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await softDeleteEntityLocal('budgets', row.budget.id);
                          showToast('Budget removed.', 'info');
                        }}
                        aria-label="Delete budget"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${status.bar}`}
                      style={{ width: `${Math.min(100, row.pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {budgetRows.length === 0 && (
              <p className={`text-sm text-center py-6 ${ui.mutedText}`}>
                No budgets set yet. Add your first category limit above.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Right 6 Cols: Planned Payments */}
      <section className="lg:col-span-6 space-y-4">
        <div className={`${ui.card} ${ui.cardPad}`}>
          <div className="flex items-center gap-2 mb-1">
            <CalendarClock className="w-5 h-5 text-emerald-600" />
            <h2 className="text-lg font-bold font-display">
              Planned Payments
            </h2>
          </div>
          <p className={`text-xs mb-4 ${ui.mutedText}`}>
            Schedule recurring bills and tap Mark Paid to log a transaction and roll the due date cleanly (including 31st-of-month rollover).
          </p>

          <form onSubmit={handleAddPlanned} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 mb-5">
            <input
              required
              type="text"
              placeholder="Bill title (e.g., Internet Bill)"
              value={planTitle}
              onChange={(e) => setPlanTitle(e.target.value)}
              className={`sm:col-span-5 h-10 px-3 text-xs ${ui.inputBase}`}
            />
            <input
              required
              type="number"
              step="0.01"
              min="1"
              placeholder={`Amount (${cur})`}
              value={planAmountStr}
              onChange={(e) => setPlanAmountStr(e.target.value)}
              className={`sm:col-span-3 h-10 px-3 font-mono text-xs ${ui.inputBase}`}
            />
            <input
              required
              type="date"
              value={planDueDate}
              onChange={(e) => setPlanDueDate(e.target.value)}
              className={`sm:col-span-4 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-10 px-2.5 font-sans tabular-nums text-[16px] sm:text-xs ${ui.inputBase}`}
            />
            <select
              value={planCatId}
              onChange={(e) => setPlanCatId(e.target.value)}
              className={`sm:col-span-4 h-10 px-2.5 text-xs ${ui.inputBase}`}
            >
              <option value="">Category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={planAccId}
              onChange={(e) => setPlanAccId(e.target.value)}
              className={`sm:col-span-3 h-10 px-2.5 text-xs ${ui.inputBase}`}
            >
              <option value="">Account</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              value={planFreq}
              onChange={(e) => setPlanFreq(e.target.value as RecurrenceFrequency)}
              className={`sm:col-span-2 h-10 px-2 text-xs ${ui.inputBase}`}
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
              <option value="one-time">Once</option>
            </select>
            <button
              type="submit"
              className={`sm:col-span-3 h-10 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${ui.primaryCta}`}
            >
              <Plus className="w-4 h-4" /> Schedule
            </button>
          </form>

          <div className="space-y-3">
            {plannedPayments.map((plan) => {
              const cat = catMap.get(plan.categoryId);
              const acc = accMap.get(plan.accountId);
              const amtDisplay = convertMinor(plan.amountMinor, plan.currency, cur, fxRatesToInr);
              const isOverdue = plan.nextDueDate < todayKey;
              return (
                <div
                  key={plan.id}
                  className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-zinc-950/50 border border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CategoryIconCircle icon={cat?.icon ?? 'tag'} color={cat?.color ?? '#64748B'} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">
                        {plan.title}
                      </div>
                      <div className={`text-xs ${ui.mutedText}`}>
                        <span className={isOverdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>
                          {isOverdue ? 'Overdue' : 'Due'} {formatShortDate(plan.nextDueDate)}
                        </span>
                        {' · '}
                        {acc?.name ?? 'Account'} · {plan.frequency}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-bold">
                      {formatMinor(amtDisplay, cur)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleMarkPaid(plan.id)}
                      className={`px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${ui.primaryCta}`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Paid
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await softDeleteEntityLocal('plannedPayments', plan.id);
                        showToast('Planned payment deleted.', 'info');
                      }}
                      aria-label="Delete planned payment"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
            {plannedPayments.length === 0 && (
              <p className={`text-sm text-center py-6 ${ui.mutedText}`}>
                No upcoming planned payments scheduled.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
