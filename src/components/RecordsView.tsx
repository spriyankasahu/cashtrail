import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from './AppContext.tsx';
import { CategoryIconCircle } from './CategoryIcon.tsx';
import { getUiTokens } from './uiStyles.ts';
import {
  useBodyScrollLock,
  useSwipeDownToClose,
  useVisualViewportBounds,
} from '../hooks/useMobileNative.ts';
import { exportRecordsToCsv } from '../shared/csv.ts';
import { formatDateHeading, toLocalDateKey, toLocalTimeString } from '../shared/dates.ts';
import { convertMinor, formatMinor } from '../shared/money.ts';
import type { CurrencyCode, RecordEntity, RecordType } from '../shared/types.ts';

type SortOption = 'newest' | 'oldest' | 'amount_desc' | 'amount_asc';

const PAGE_SIZE = 100;

export function RecordsView() {
  const {
    accounts,
    categories,
    labels,
    records,
    prefs,
    uiStyle,
    fxRatesToInr,
    datePreset,
    setDatePreset,
    dateOffset,
    setDateOffset,
    dateWindow,
    selectedAccountIds,
    setSelectedAccountIds,
    selectedCategoryId,
    setSelectedCategoryId,
    openAddRecord,
    openEditRecord,
    deleteRecordWithUndo,
    deleteRecordsWithUndo,
    showToast,
  } = useApp();

  const ui = getUiTokens(uiStyle);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [labelFilter, setLabelFilter] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState<'' | CurrencyCode>('');
  const [typeFilter, setTypeFilter] = useState<'' | RecordType>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileSelectMode, setMobileSelectMode] = useState(false);

  useBodyScrollLock(mobileFiltersOpen);
  const filterVp = useVisualViewportBounds(mobileFiltersOpen);
  const filterSwipe = useSwipeDownToClose(() => setMobileFiltersOpen(false));

  // Mobile swipe tracking per row
  const touchStartX = useRef<number | null>(null);
  const [swipedRowId, setSwipedRowId] = useState<string | null>(null);

  const cur = prefs.displayCurrency;
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const lblMap = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Reset pagination when filters, period, or sort order change
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [deferredSearch, dateWindow, selectedAccountIds, selectedCategoryId, labelFilter, currencyFilter, typeFilter, sortBy]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const startMs = dateWindow.start.getTime();
    const endMs = dateWindow.end.getTime();
    const acctSet = selectedAccountIds.length > 0 ? new Set(selectedAccountIds) : null;

    const list = records.filter((r) => {
      if (r.deletedAt) return false;
      const t = Date.parse(r.occurredAt);
      if (t < startMs || t > endMs) return false;
      if (acctSet && !acctSet.has(r.accountId)) return false;
      if (selectedCategoryId && r.categoryId !== selectedCategoryId) return false;
      if (labelFilter && !r.labelIds.includes(labelFilter)) return false;
      if (currencyFilter && r.currency !== currencyFilter) return false;
      if (typeFilter && r.type !== typeFilter) return false;
      if (q) {
        const catName = catMap.get(r.categoryId)?.name.toLowerCase() ?? '';
        const accName = accMap.get(r.accountId)?.name.toLowerCase() ?? '';
        const match =
          r.note.toLowerCase().includes(q) ||
          r.payer.toLowerCase().includes(q) ||
          catName.includes(q) ||
          accName.includes(q);
        if (!match) return false;
      }
      return true;
    });

    if (sortBy === 'newest') {
      list.sort((a, b) => (b.occurredAt > a.occurredAt ? 1 : b.occurredAt < a.occurredAt ? -1 : 0));
    } else if (sortBy === 'oldest') {
      list.sort((a, b) => (a.occurredAt > b.occurredAt ? 1 : a.occurredAt < b.occurredAt ? -1 : 0));
    } else {
      const amtCache = new Map<string, number>();
      for (const r of list) {
        amtCache.set(r.id, convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry));
      }
      list.sort((a, b) => {
        const am = amtCache.get(a.id) ?? 0;
        const bm = amtCache.get(b.id) ?? 0;
        return sortBy === 'amount_desc' ? bm - am : am - bm;
      });
    }

    return list;
  }, [
    records,
    deferredSearch,
    dateWindow,
    selectedAccountIds,
    selectedCategoryId,
    labelFilter,
    currencyFilter,
    typeFilter,
    sortBy,
    catMap,
    accMap,
    cur,
    fxRatesToInr,
  ]);

  const visibleRecords = useMemo(() => filtered.slice(0, visibleLimit), [filtered, visibleLimit]);
  const remainingCount = Math.max(0, filtered.length - visibleRecords.length);

  // Group visible records by local YYYY-MM-DD (keeps DOM bounded for large ledgers)
  const groupedByDate = useMemo(() => {
    const groups = new Map<string, { dateKey: string; records: RecordEntity[]; subtotalMinor: number }>();
    for (const r of visibleRecords) {
      const dk = toLocalDateKey(r.occurredAt);
      const existing = groups.get(dk) ?? { dateKey: dk, records: [], subtotalMinor: 0 };
      existing.records.push(r);
      if (r.type !== 'transfer') {
        const amt = convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry);
        existing.subtotalMinor += r.type === 'income' ? amt : -amt;
      }
      groups.set(dk, existing);
    }
    return Array.from(groups.values());
  }, [visibleRecords, cur, fxRatesToInr]);

  const totalNetMinor = useMemo(() => {
    let sum = 0;
    for (const r of filtered) {
      if (r.type === 'transfer') continue;
      const amt = convertMinor(r.amountMinor, r.currency, cur, fxRatesToInr, r.fxRateAtEntry);
      sum += r.type === 'income' ? amt : -amt;
    }
    return sum;
  }, [filtered, cur, fxRatesToInr]);

  const resetAllFilters = () => {
    setSearch('');
    setSortBy('newest');
    setSelectedAccountIds([]);
    setSelectedCategoryId(null);
    setLabelFilter('');
    setCurrencyFilter('');
    setTypeFilter('');
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((r) => r.id));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const targets = filtered.filter((r) => selectedIdSet.has(r.id));
    await deleteRecordsWithUndo(targets);
    setSelectedIds([]);
    setMobileSelectMode(false);
  };

  const handleExportCsv = () => {
    const list = selectedIds.length > 0 ? filtered.filter((r) => selectedIdSet.has(r.id)) : filtered;
    const accNameMap = new Map(accounts.map((a) => [a.id, a.name]));
    const catNameMap = new Map(categories.map((c) => [c.id, c.name]));
    const lblNameMap = new Map(labels.map((l) => [l.id, l.name]));
    const csv = exportRecordsToCsv(list, accNameMap, catNameMap, lblNameMap);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cashtrail-records-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${list.length} records to CSV.`, 'success');
  };

  // Density spacing classes matching Settings -> Record list density & Compact UI style
  const rowPadding =
    uiStyle === 'compact' || prefs.recordDensity === 'high'
      ? 'py-2 px-3.5 sm:px-4'
      : prefs.recordDensity === 'low'
        ? 'py-4 px-4 sm:px-5'
        : 'py-3.5 px-3.5 sm:px-4';

  const filterFormContent = (
    <div className="space-y-4">
      <div>
        <label htmlFor="rec-search" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
          Search
        </label>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="rec-search"
            type="text"
            placeholder="Note, payer, category..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-11 pl-9 pr-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      <div>
        <label htmlFor="rec-sort" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
          Sort by
        </label>
        <select
          id="rec-sort"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortOption)}
          className="w-full h-11 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
        >
          <option value="newest">Time (newest first)</option>
          <option value="oldest">Time (oldest first)</option>
          <option value="amount_desc">Amount (highest first)</option>
          <option value="amount_asc">Amount (lowest first)</option>
        </select>
      </div>

      <div>
        <label htmlFor="rec-acct" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
          Accounts
        </label>
        <select
          id="rec-acct"
          value={selectedAccountIds[0] ?? ''}
          onChange={(e) => setSelectedAccountIds(e.target.value ? [e.target.value] : [])}
          className="w-full h-11 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
        >
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} {a.archived ? '(Archived)' : ''}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="rec-cat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
          Categories
        </label>
        <select
          id="rec-cat"
          value={selectedCategoryId ?? ''}
          onChange={(e) => setSelectedCategoryId(e.target.value || null)}
          className="w-full h-11 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="rec-lbl" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
          Labels
        </label>
        <select
          id="rec-lbl"
          value={labelFilter}
          onChange={(e) => setLabelFilter(e.target.value)}
          className="w-full h-11 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
        >
          <option value="">All labels</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="rec-curr" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Currencies
          </label>
          <select
            id="rec-curr"
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value as '' | CurrencyCode)}
            className="w-full h-11 px-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
          >
            <option value="">All</option>
            <option value="INR">INR</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
          </select>
        </div>
        <div>
          <label htmlFor="rec-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Record types
          </label>
          <select
            id="rec-type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as '' | RecordType)}
            className="w-full h-11 px-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
          >
            <option value="">All</option>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
            <option value="transfer">Transfer</option>
          </select>
        </div>
      </div>

      <button
        type="button"
        onClick={resetAllFilters}
        className="w-full h-11 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-semibold transition-colors cursor-pointer"
      >
        Reset Filter
      </button>
    </div>
  );

  const activeFilterCount =
    (search ? 1 : 0) +
    (selectedAccountIds.length > 0 ? 1 : 0) +
    (selectedCategoryId ? 1 : 0) +
    (labelFilter ? 1 : 0) +
    (currencyFilter ? 1 : 0) +
    (typeFilter ? 1 : 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6">
      {/* Desktop Sticky Left Filter Sidebar */}
      <aside className={`hidden lg:block lg:col-span-3 h-fit sticky top-20 ${ui.card} ${ui.cardPad}`}>
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-lg font-semibold font-display">
            Records
          </h1>
          <button
            type="button"
            onClick={() => openAddRecord()}
            aria-label="Add record"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 inline-flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        {filterFormContent}
      </aside>

      {/* Main Date-Grouped Ledger */}
      <section className="lg:col-span-9 space-y-4">
        {/* Mobile & Tablet Quick Search + Filter Trigger */}
        <div className="lg:hidden flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search records"
              placeholder="Search records..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`w-full h-10 pl-10 pr-9 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${ui.inputBase}`}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="w-8 h-8 rounded-full inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 absolute right-1 top-1/2 -translate-y-1/2"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className={`h-10 px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors ${
              activeFilterCount > 0
                ? 'bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-zinc-950'
                : 'bg-white dark:bg-zinc-900 border-slate-200/80 dark:border-zinc-800 text-slate-700 dark:text-zinc-200'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>
        </div>

        {/* Top Period Bar + Export */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => setDateOffset((n) => n - 1)}
              aria-label="Previous period"
              className="w-9 h-9 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 inline-flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              aria-label="Period preset"
              value={datePreset}
              onChange={(e) => {
                setDatePreset(e.target.value as typeof datePreset);
                setDateOffset(0);
              }}
              className="flex-1 sm:flex-initial h-9 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-xs font-medium text-slate-800 dark:text-zinc-200"
            >
              <option value="this_month">This month ({dateWindow.label})</option>
              <option value="7D">Last 7 days</option>
              <option value="30D">Last 30 days</option>
              <option value="12M">Last 12 months</option>
            </select>
            <button
              type="button"
              onClick={() => setDateOffset((n) => n + 1)}
              aria-label="Next period"
              className="w-9 h-9 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 inline-flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="h-9 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
            <span className="sm:hidden">CSV</span>
          </button>
        </div>

        {/* Plain Unboxed Summary & Bulk Action Row */}
        <div className="px-1 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2.5">
            <label className={`${mobileSelectMode ? 'inline-flex' : 'hidden sm:inline-flex'} items-center gap-2 cursor-pointer text-slate-600 dark:text-zinc-400`}>
              <input
                type="checkbox"
                checked={filtered.length > 0 && selectedIds.length === filtered.length}
                onChange={toggleSelectAll}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>
                <strong className="text-slate-900 dark:text-white">{filtered.length}</strong> records
              </span>
            </label>

            {!mobileSelectMode && (
              <span className="sm:hidden text-slate-500 dark:text-zinc-400">
                <strong className="text-slate-900 dark:text-white">{filtered.length}</strong> records
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setMobileSelectMode((v) => {
                  if (v) setSelectedIds([]);
                  return !v;
                });
              }}
              className="sm:hidden text-xs font-medium text-slate-600 dark:text-zinc-300 underline underline-offset-2"
            >
              {mobileSelectMode ? 'Done' : 'Select'}
            </button>

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="font-medium text-slate-700 dark:text-zinc-200 hover:underline cursor-pointer"
                >
                  Export ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkDelete()}
                  className="font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Delete ({selectedIds.length})
                </button>
              </div>
            )}
          </div>

          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
            {formatMinor(totalNetMinor, cur, { showSign: true })}
          </div>
        </div>

        {/* Date-Grouped Record Cards */}
        {groupedByDate.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 sm:p-12 text-center">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No records match your filters
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try widening your date range, clearing filters, or adding a new record.
            </p>
            <div className="mt-4 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-4 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Reset Filters
              </button>
              <button
                type="button"
                onClick={() => openAddRecord()}
                className="px-4 h-10 rounded-xl bg-[#009965] text-white text-xs font-semibold"
              >
                + Add Record
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedByDate.map((grp) => (
              <div key={grp.dateKey} className="space-y-1.5">
                {/* Clean Unboxed Day Header */}
                <div className="flex items-center justify-between px-1 pt-1">
                  <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    {formatDateHeading(grp.dateKey)}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    {formatMinor(grp.subtotalMinor, cur, { showSign: true })}
                  </span>
                </div>

                {/* Grouped Card for Day's Records */}
                <div className={`${ui.card} divide-y ${ui.borderDivider} overflow-hidden`}>
                  {grp.records.map((rec) => {
                    const cat = catMap.get(rec.categoryId);
                    const acc = accMap.get(rec.accountId);
                    const amtDisplay = convertMinor(rec.amountMinor, rec.currency, cur, fxRatesToInr, rec.fxRateAtEntry);
                    const isPos = rec.type === 'income' || rec.transferDirection === 'in';
                    const checked = selectedIdSet.has(rec.id);

                    const toggleRowSelect = () => {
                      setSelectedIds((prev) =>
                        checked ? prev.filter((x) => x !== rec.id) : [...prev, rec.id],
                      );
                    };

                    return (
                      <div
                        key={rec.id}
                        onTouchStart={(e) => {
                          touchStartX.current = e.touches[0].clientX;
                        }}
                        onTouchEnd={(e) => {
                          if (touchStartX.current == null) return;
                          const dx = e.changedTouches[0].clientX - touchStartX.current;
                          if (dx < -55) {
                            setSwipedRowId(rec.id);
                          } else if (dx > 55) {
                            setSwipedRowId(null);
                          }
                          touchStartX.current = null;
                        }}
                        onClick={() => {
                          if (swipedRowId === rec.id) {
                            setSwipedRowId(null);
                            return;
                          }
                          if (mobileSelectMode) {
                            toggleRowSelect();
                            return;
                          }
                          if (window.innerWidth < 640) {
                            openEditRecord(rec);
                          }
                        }}
                        className={`${rowPadding} flex items-center gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 active:bg-slate-100/80 dark:active:bg-slate-800/70 transition-colors cursor-pointer sm:cursor-default`}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${rec.note || cat?.name}`}
                          checked={checked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={toggleRowSelect}
                          className={`${mobileSelectMode ? 'inline-block' : 'hidden sm:inline-block'} w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0`}
                        />

                        <CategoryIconCircle
                          icon={cat?.icon ?? 'tag'}
                          color={cat?.color ?? '#64748B'}
                          size={prefs.recordDensity === 'high' ? 'sm' : 'md'}
                        />

                        <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-12 gap-0.5 md:gap-3 items-center">
                          <div className="md:col-span-3 min-w-0">
                            <div className="text-[15px] sm:text-sm font-semibold text-slate-900 dark:text-white truncate leading-snug">
                              {cat?.name ?? 'Others'}
                            </div>
                            <div className="md:hidden text-[13px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {acc?.name}{rec.note || rec.payer ? ` · ${rec.note || rec.payer}` : ''}
                            </div>
                          </div>

                          <div className="hidden md:flex md:col-span-3 items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: acc?.color ?? '#2563EB' }}
                            />
                            <span className="truncate">{acc?.name ?? 'Account'}</span>
                          </div>

                          <div className="hidden md:block md:col-span-4 text-xs text-slate-500 dark:text-slate-400 truncate">
                            {rec.note || rec.payer || rec.paymentType}
                          </div>

                          <div className="hidden md:flex md:col-span-2 items-center gap-1 flex-wrap justify-end">
                            {rec.labelIds.slice(0, 2).map((lid) => {
                              const l = lblMap.get(lid);
                              if (!l) return null;
                              return (
                                <span
                                  key={lid}
                                  className="px-2 py-0.5 rounded text-[10px] font-semibold text-white whitespace-nowrap"
                                  style={{ backgroundColor: l.color }}
                                >
                                  {l.name}
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        <div className="text-right shrink-0 ml-1.5">
                          <div
                            className={`text-[15px] sm:text-sm font-bold font-mono tabular-nums tracking-[-0.02em] ${
                              rec.type === 'transfer'
                                ? 'text-sky-600 dark:text-sky-400'
                                : isPos
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatMinor(isPos ? amtDisplay : -amtDisplay, cur, { showSign: true })}
                          </div>
                          <div className="text-[12px] sm:text-[11px] font-sans tabular-nums text-slate-400">
                            {toLocalTimeString(rec.occurredAt)}
                          </div>
                        </div>

                        {swipedRowId === rec.id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSwipedRowId(null);
                              void deleteRecordWithUndo(rec);
                            }}
                            className="sm:hidden px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold shrink-0"
                          >
                            Delete
                          </button>
                        )}

                        <div className="hidden sm:flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditRecord(rec);
                            }}
                            aria-label="Edit record"
                            className="min-h-[38px] min-w-[38px] rounded-xl inline-flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void deleteRecordWithUndo(rec);
                            }}
                            aria-label="Delete record"
                            className="min-h-[38px] min-w-[38px] rounded-xl inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {remainingCount > 0 && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                  className={`h-10 px-5 text-xs font-semibold hover:opacity-85 cursor-pointer ${ui.inputBase}`}
                >
                  Show more records ({remainingCount} remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Mobile Filter Bottom Sheet */}
      {mobileFiltersOpen && (
        <div
          style={filterVp.backdropStyle}
          className="lg:hidden fixed inset-0 z-[60] flex items-end bg-slate-950/55 backdrop-blur-[2px] overflow-hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileFiltersOpen(false);
          }}
        >
          <div
            style={{
              transform: filterSwipe.offsetY > 0 ? `translate3d(0, ${filterSwipe.offsetY}px, 0)` : undefined,
              transition: filterSwipe.isDragging ? 'none' : 'transform 220ms cubic-bezier(0.32, 0.72, 0, 1)',
            }}
            className={`animate-sheet-up w-full ${
              filterVp.keyboardOpen ? 'h-full rounded-t-2xl' : 'max-h-[88%] rounded-t-[26px]'
            } bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden`}
          >
            <div {...filterSwipe.dragHandlers} className="shrink-0 select-none touch-none">
              <div className="pt-2.5 pb-1 flex justify-center">
                <div className="w-9 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
              </div>
              <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100 dark:border-slate-800">
                <h2 className="text-base font-bold text-slate-900 dark:text-white font-display">
                  Filter Records
                </h2>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(false)}
                  aria-label="Close filters"
                  className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 min-w-0 p-5 overflow-y-auto overflow-x-hidden ios-scroll">{filterFormContent}</div>
            <div className="shrink-0 p-4 border-t border-slate-100 dark:border-slate-800 pb-safe bg-white/95 dark:bg-slate-900/95 ios-vibrancy">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="w-full h-12 rounded-2xl bg-[#009965] hover:bg-[#008256] text-white text-sm font-semibold active:scale-[0.98] transition-transform"
              >
                Apply Filters ({filtered.length} records)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
