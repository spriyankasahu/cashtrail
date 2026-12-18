import {
  convertMinor,
  DEFAULT_FX_TO_INR,
  deriveAllAccountBalancesMinor,
  getSignedRecordDeltaMinor,
} from '../shared/money.ts';
import { formatShortDate, getDaysInMonth, getISOWeekNumber, toLocalDateKey, type DateRangeWindow } from '../shared/dates.ts';
import type {
  AccountEntity,
  BudgetEntity,
  CategoryEntity,
  CurrencyCode,
  RecordEntity,
} from '../shared/types.ts';

const FMT_MONTH_YEAR_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit' });
const FMT_MONTH_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short' });
const FMT_MONTH_YEAR_LONG = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

function toTargetMinor(
  record: RecordEntity,
  displayCurrency: CurrencyCode,
  fxToInr: Record<CurrencyCode, number>,
): number {
  return convertMinor(record.amountMinor, record.currency, displayCurrency, fxToInr, record.fxRateAtEntry);
}

export function filterRecordsForWindow(
  records: RecordEntity[],
  window: { start: Date; end: Date },
  selectedAccountIds: string[],
  selectedCategoryId: string | null,
  archivedAccountIds: Set<string>,
): RecordEntity[] {
  const startMs = window.start.getTime();
  const endMs = window.end.getTime();
  const acctFilter = selectedAccountIds.length > 0 ? new Set(selectedAccountIds) : null;

  return records.filter((r) => {
    if (r.deletedAt) return false;
    if (!acctFilter && archivedAccountIds.has(r.accountId)) return false;
    if (acctFilter && !acctFilter.has(r.accountId)) return false;
    if (selectedCategoryId && r.categoryId !== selectedCategoryId) return false;
    const t = new Date(r.occurredAt).getTime();
    return t >= startMs && t <= endMs;
  });
}

export interface BalanceTrendPoint {
  dateKey: string;
  label: string;
  balanceMinor: number;
  balanceMajor: number;
}

/**
 * Compute accurate net balance trajectory over the window by deriving starting balance
 * before window.start and cumulatively applying records inside the window.
 */
export function computeBalanceTrend(
  accounts: AccountEntity[],
  allWorkspaceRecords: RecordEntity[],
  window: DateRangeWindow,
  selectedAccountIds: string[],
  displayCurrency: CurrencyCode,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
): BalanceTrendPoint[] {
  const activeAccounts = accounts.filter(
    (a) =>
      !a.deletedAt &&
      (selectedAccountIds.length > 0 ? selectedAccountIds.includes(a.id) : !a.archived),
  );
  const activeIds = new Set(activeAccounts.map((a) => a.id));

  let runningMinor = activeAccounts.reduce(
    (sum, a) => sum + convertMinor(a.openingBalanceMinor, a.currency, displayCurrency, fxToInr),
    0,
  );

  const startMs = window.start.getTime();
  const endMs = window.end.getTime();
  const relevant = allWorkspaceRecords.filter((r) => !r.deletedAt && activeIds.has(r.accountId));

  // Add all records prior to window.start
  for (const r of relevant) {
    const t = new Date(r.occurredAt).getTime();
    if (t < startMs) {
      const signed = getSignedRecordDeltaMinor(r);
      runningMinor += convertMinor(signed, r.currency, displayCurrency, fxToInr, r.fxRateAtEntry);
    }
  }

  const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
  const useMonthly = spanDays > 95;

  const bucketDelta = new Map<string, number>();
  for (const r of relevant) {
    const t = new Date(r.occurredAt).getTime();
    if (t < startMs || t > endMs) continue;
    const dk = toLocalDateKey(r.occurredAt);
    const key = useMonthly ? dk.slice(0, 7) : dk;
    const signed = getSignedRecordDeltaMinor(r);
    const delta = convertMinor(signed, r.currency, displayCurrency, fxToInr, r.fxRateAtEntry);
    bucketDelta.set(key, (bucketDelta.get(key) ?? 0) + delta);
  }

  const points: BalanceTrendPoint[] = [];
  if (useMonthly) {
    const cursor = new Date(window.start.getFullYear(), window.start.getMonth(), 1);
    const endMonth = new Date(window.end.getFullYear(), window.end.getMonth(), 1);
    while (cursor <= endMonth) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      runningMinor += bucketDelta.get(key) ?? 0;
      const lbl = FMT_MONTH_YEAR_SHORT.format(cursor);
      points.push({ dateKey: key, label: lbl, balanceMinor: runningMinor, balanceMajor: runningMinor / 100 });
      cursor.setMonth(cursor.getMonth() + 1);
    }
  } else {
    const cursor = new Date(window.start.getFullYear(), window.start.getMonth(), window.start.getDate());
    const lastDay = new Date(window.end.getFullYear(), window.end.getMonth(), window.end.getDate());
    while (cursor <= lastDay) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
      runningMinor += bucketDelta.get(key) ?? 0;
      points.push({
        dateKey: key,
        label: formatShortDate(key),
        balanceMinor: runningMinor,
        balanceMajor: runningMinor / 100,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return points;
}

export interface CashFlowBucket {
  key: string;
  label: string;
  incomeMinor: number;
  expenseMinor: number;
  incomeMajor: number;
  expenseMajor: number;
  netMinor: number;
}

/**
 * Compute Income vs. Expenses grouped bars (strictly excluding transfers!).
 */
export function computeCashFlowSeries(
  filteredRecords: RecordEntity[],
  window: DateRangeWindow,
  displayCurrency: CurrencyCode,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
): {
  buckets: CashFlowBucket[];
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  netMinor: number;
  savingsRatePct: number;
} {
  const spanDays = Math.max(1, Math.round((window.end.getTime() - window.start.getTime()) / 86400000));
  const useMonthly = spanDays > 45;

  const map = new Map<string, { label: string; inc: number; exp: number }>();

  if (useMonthly) {
    const cursor = new Date(window.start.getFullYear(), window.start.getMonth(), 1);
    const endM = new Date(window.end.getFullYear(), window.end.getMonth(), 1);
    while (cursor <= endM) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      const label = FMT_MONTH_SHORT.format(cursor);
      map.set(key, { label, inc: 0, exp: 0 });
      cursor.setMonth(cursor.getMonth() + 1);
    }
  } else {
    const cursor = new Date(window.start.getFullYear(), window.start.getMonth(), window.start.getDate());
    const last = new Date(window.end.getFullYear(), window.end.getMonth(), window.end.getDate());
    while (cursor <= last) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
      map.set(key, { label: formatShortDate(key), inc: 0, exp: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  let totalIncomeMinor = 0;
  let totalExpenseMinor = 0;

  for (const r of filteredRecords) {
    if (r.type === 'transfer') continue; // Transfers strictly excluded from Cash Flow
    const dk = toLocalDateKey(r.occurredAt);
    const key = useMonthly ? dk.slice(0, 7) : dk;
    const entry = map.get(key);
    const amt = toTargetMinor(r, displayCurrency, fxToInr);
    if (r.type === 'income') {
      totalIncomeMinor += amt;
      if (entry) entry.inc += amt;
    } else if (r.type === 'expense') {
      totalExpenseMinor += amt;
      if (entry) entry.exp += amt;
    }
  }

  const buckets: CashFlowBucket[] = Array.from(map.entries()).map(([key, v]) => ({
    key,
    label: v.label,
    incomeMinor: v.inc,
    expenseMinor: v.exp,
    incomeMajor: v.inc / 100,
    expenseMajor: v.exp / 100,
    netMinor: v.inc - v.exp,
  }));

  const netMinor = totalIncomeMinor - totalExpenseMinor;
  const savingsRatePct =
    totalIncomeMinor > 0 ? Math.round((netMinor / totalIncomeMinor) * 1000) / 10 : 0;

  return { buckets, totalIncomeMinor, totalExpenseMinor, netMinor, savingsRatePct };
}

export interface CategorySlice {
  categoryId: string;
  name: string;
  color: string;
  icon: string;
  amountMinor: number;
  amountMajor: number;
  percent: number;
  count: number;
}

export function computeSpendingByCategory(
  filteredRecords: RecordEntity[],
  categories: CategoryEntity[],
  displayCurrency: CurrencyCode,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
): { slices: CategorySlice[]; totalExpenseMinor: number } {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const sums = new Map<string, { amount: number; count: number }>();
  let totalExpenseMinor = 0;

  for (const r of filteredRecords) {
    if (r.type !== 'expense') continue; // Exclude income & transfers
    const amt = toTargetMinor(r, displayCurrency, fxToInr);
    totalExpenseMinor += amt;
    const cur = sums.get(r.categoryId) ?? { amount: 0, count: 0 };
    cur.amount += amt;
    cur.count += 1;
    sums.set(r.categoryId, cur);
  }

  const slices: CategorySlice[] = Array.from(sums.entries())
    .map(([categoryId, val]) => {
      const cat = catMap.get(categoryId);
      return {
        categoryId,
        name: cat?.name ?? 'Others',
        color: cat?.color ?? '#9CA3AF',
        icon: cat?.icon ?? 'circle-ellipsis',
        amountMinor: val.amount,
        amountMajor: val.amount / 100,
        percent: totalExpenseMinor > 0 ? Math.round((val.amount / totalExpenseMinor) * 1000) / 10 : 0,
        count: val.count,
      };
    })
    .sort((a, b) => b.amountMinor - a.amountMinor);

  return { slices, totalExpenseMinor };
}

export interface PeriodComparisonPoint {
  dayIndex: number;
  label: string;
  currentMajor: number | null;
  previousMajor: number;
  yearAgoMajor: number;
}

/**
 * Cumulative period-to-period comparison (Current Period vs Previous Period vs Same Period Year Ago).
 */
export function computePeriodComparison(
  allWorkspaceRecords: RecordEntity[],
  window: DateRangeWindow,
  mode: 'cashflow' | 'expense' | 'income',
  selectedAccountIds: string[],
  archivedAccountIds: Set<string>,
  displayCurrency: CurrencyCode,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
): PeriodComparisonPoint[] {
  const currRecs = filterRecordsForWindow(allWorkspaceRecords, { start: window.start, end: window.end }, selectedAccountIds, null, archivedAccountIds);
  const prevRecs = filterRecordsForWindow(allWorkspaceRecords, { start: window.prevStart, end: window.prevEnd }, selectedAccountIds, null, archivedAccountIds);
  const yearRecs = filterRecordsForWindow(allWorkspaceRecords, { start: window.yearAgoStart, end: window.yearAgoEnd }, selectedAccountIds, null, archivedAccountIds);

  const totalDays = Math.min(31, Math.max(7, Math.round((window.end.getTime() - window.start.getTime()) / 86400000) + 1));
  const todayMs = Date.now();

  const buildCumulative = (recs: RecordEntity[], winStart: Date, winEnd: Date) => {
    const spanMs = Math.max(1, winEnd.getTime() - winStart.getTime());
    const bucket = new Array<number>(totalDays).fill(0);
    for (const r of recs) {
      if (r.type === 'transfer') continue;
      const t = new Date(r.occurredAt).getTime();
      const idx = Math.min(totalDays - 1, Math.max(0, Math.floor(((t - winStart.getTime()) / spanMs) * totalDays)));
      const amt = toTargetMinor(r, displayCurrency, fxToInr);
      if (mode === 'expense' && r.type === 'expense') bucket[idx] += amt;
      else if (mode === 'income' && r.type === 'income') bucket[idx] += amt;
      else if (mode === 'cashflow') bucket[idx] += r.type === 'income' ? amt : -amt;
    }
    const cum: number[] = [];
    let acc = 0;
    for (let i = 0; i < totalDays; i++) {
      acc += bucket[i];
      cum.push(acc / 100);
    }
    return cum;
  };

  const currCum = buildCumulative(currRecs, window.start, window.end);
  const prevCum = buildCumulative(prevRecs, window.prevStart, window.prevEnd);
  const yearCum = buildCumulative(yearRecs, window.yearAgoStart, window.yearAgoEnd);

  const spanMs = Math.max(1, window.end.getTime() - window.start.getTime());
  return Array.from({ length: totalDays }, (_, i) => {
    const dt = new Date(window.start.getTime() + (i / Math.max(1, totalDays - 1)) * spanMs);
    const isFuture = dt.getTime() > todayMs + 86400000;
    return {
      dayIndex: i + 1,
      label: formatShortDate(toLocalDateKey(dt.toISOString())),
      currentMajor: isFuture ? null : currCum[i],
      previousMajor: prevCum[i],
      yearAgoMajor: yearCum[i],
    };
  });
}

export interface CalendarWeekRow {
  weekNumber: number;
  days: Array<{
    dateKey: string | null;
    dayNum: number | null;
    expenseMinor: number;
    intensity: 0 | 1 | 2 | 3 | 4;
    isToday: boolean;
  }>;
}

export function computeSpendingCalendar(
  records: RecordEntity[],
  anchorDate: Date,
  selectedAccountIds: string[],
  archivedAccountIds: Set<string>,
  displayCurrency: CurrencyCode,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
): { monthLabel: string; weeks: CalendarWeekRow[]; maxDailyMinor: number } {
  const year = anchorDate.getFullYear();
  const month = anchorDate.getMonth();
  const daysInMonth = getDaysInMonth(year, month);
  const todayKey = toLocalDateKey(new Date().toISOString());

  const acctFilter = selectedAccountIds.length > 0 ? new Set(selectedAccountIds) : null;
  const dailyMap = new Map<string, number>();
  let maxDailyMinor = 0;

  for (const r of records) {
    if (r.deletedAt || r.type !== 'expense') continue;
    if (!acctFilter && archivedAccountIds.has(r.accountId)) continue;
    if (acctFilter && !acctFilter.has(r.accountId)) continue;
    const dk = toLocalDateKey(r.occurredAt);
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    if (!dk.startsWith(prefix)) continue;
    const amt = toTargetMinor(r, displayCurrency, fxToInr);
    const next = (dailyMap.get(dk) ?? 0) + amt;
    dailyMap.set(dk, next);
    if (next > maxDailyMinor) maxDailyMinor = next;
  }

  const firstDayDow = new Date(year, month, 1).getDay(); // 0=Sun..6=Sat
  const weeks: CalendarWeekRow[] = [];
  let currentDay = 1 - firstDayDow;

  while (currentDay <= daysInMonth) {
    const sampleDate = new Date(year, month, Math.max(1, Math.min(daysInMonth, currentDay)));
    const weekNumber = getISOWeekNumber(sampleDate);
    const days: CalendarWeekRow['days'] = [];
    for (let dow = 0; dow < 7; dow++) {
      const d = currentDay + dow;
      if (d < 1 || d > daysInMonth) {
        days.push({ dateKey: null, dayNum: null, expenseMinor: 0, intensity: 0, isToday: false });
      } else {
        const dk = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const exp = dailyMap.get(dk) ?? 0;
        let intensity: 0 | 1 | 2 | 3 | 4 = 0;
        if (exp > 0 && maxDailyMinor > 0) {
          const ratio = exp / maxDailyMinor;
          if (ratio >= 0.75) intensity = 4;
          else if (ratio >= 0.45) intensity = 3;
          else if (ratio >= 0.2) intensity = 2;
          else intensity = 1;
        }
        days.push({ dateKey: dk, dayNum: d, expenseMinor: exp, intensity, isToday: dk === todayKey });
      }
    }
    weeks.push({ weekNumber, days });
    currentDay += 7;
  }

  const monthLabel = FMT_MONTH_YEAR_LONG.format(new Date(year, month, 1));
  return { monthLabel, weeks, maxDailyMinor };
}

export interface GaugeMetrics {
  balanceMinor: number;
  balanceScore: number; // 0..100
  balanceStatus: 'Healthy' | 'Watch' | 'Alert';
  cashFlowMinor: number;
  cashFlowScore: number;
  cashFlowStatus: 'Positive' | 'Tight' | 'Deficit';
  spendingMinor: number;
  spendingBudgetMinor: number;
  spendingPct: number;
  spendingScore: number;
  spendingStatus: 'On Track' | 'Watch' | 'Over Limit';
}

export function computeHealthGauges(params: {
  accounts: AccountEntity[];
  allRecords: RecordEntity[];
  windowRecords: RecordEntity[];
  budgets: BudgetEntity[];
  selectedAccountIds: string[];
  displayCurrency: CurrencyCode;
  fxToInr: Record<CurrencyCode, number>;
  warnPct: number;
  alertPct: number;
}): GaugeMetrics {
  const { accounts, allRecords, windowRecords, budgets, selectedAccountIds, displayCurrency, fxToInr, warnPct, alertPct } = params;

  const activeAccounts = accounts.filter(
    (a) => !a.deletedAt && (selectedAccountIds.length > 0 ? selectedAccountIds.includes(a.id) : !a.archived),
  );
  const balMap = deriveAllAccountBalancesMinor(activeAccounts, allRecords, displayCurrency, fxToInr);
  let balanceMinor = 0;
  for (const val of balMap.values()) balanceMinor += val;

  let inc = 0;
  let exp = 0;
  for (const r of windowRecords) {
    if (r.type === 'transfer') continue;
    const amt = toTargetMinor(r, displayCurrency, fxToInr);
    if (r.type === 'income') inc += amt;
    else if (r.type === 'expense') exp += amt;
  }
  const cashFlowMinor = inc - exp;

  // Budget baseline or trailing 3-month average fallback
  const totalBudgetInr = budgets.filter((b) => !b.deletedAt).reduce((s, b) => s + b.limitMinor, 0);
  let spendingBudgetMinor = convertMinor(totalBudgetInr, 'INR', displayCurrency, fxToInr);
  if (spendingBudgetMinor <= 0) {
    const ninetyDaysAgo = Date.now() - 90 * 86400000;
    let trailing90 = 0;
    for (const r of allRecords) {
      if (!r.deletedAt && r.type === 'expense' && new Date(r.occurredAt).getTime() >= ninetyDaysAgo) {
        trailing90 += toTargetMinor(r, displayCurrency, fxToInr);
      }
    }
    spendingBudgetMinor = Math.max(100, Math.round(trailing90 / 3));
  }

  const spendingPct = spendingBudgetMinor > 0 ? (exp / spendingBudgetMinor) * 100 : 0;
  const spendingStatus: GaugeMetrics['spendingStatus'] =
    spendingPct >= alertPct ? 'Over Limit' : spendingPct >= warnPct ? 'Watch' : 'On Track';
  // Gauge angle: high score = green (right), low score = red (left)
  const spendingScore = Math.max(5, Math.min(95, Math.round(100 - Math.min(100, spendingPct * 0.85))));

  const balanceStatus: GaugeMetrics['balanceStatus'] =
    balanceMinor <= 0 ? 'Alert' : balanceMinor < spendingBudgetMinor ? 'Watch' : 'Healthy';
  const balanceScore =
    balanceMinor <= 0 ? 15 : Math.max(30, Math.min(94, Math.round((balanceMinor / Math.max(1, spendingBudgetMinor * 4)) * 100)));

  const cashFlowStatus: GaugeMetrics['cashFlowStatus'] =
    cashFlowMinor < 0 ? 'Deficit' : inc > 0 && cashFlowMinor / inc < 0.15 ? 'Tight' : 'Positive';
  const cashFlowScore =
    cashFlowMinor < 0
      ? 22
      : inc > 0
        ? Math.max(45, Math.min(94, Math.round(50 + (cashFlowMinor / inc) * 45)))
        : 50;

  return {
    balanceMinor,
    balanceScore,
    balanceStatus,
    cashFlowMinor,
    cashFlowScore,
    cashFlowStatus,
    spendingMinor: exp,
    spendingBudgetMinor,
    spendingPct: Math.round(spendingPct * 10) / 10,
    spendingScore,
    spendingStatus,
  };
}
