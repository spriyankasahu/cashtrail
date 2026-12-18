import React, { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, ArrowRight, Pencil, Plus } from 'lucide-react';
import { useApp } from './AppContext.tsx';
import { AccountTypeIcon } from './CategoryIcon.tsx';
import { getUiTokens } from './uiStyles.ts';
import { upsertEntityLocal } from '../local/db.ts';
import { deriveAllAccountBalancesMinor, formatMinor } from '../shared/money.ts';
import type { AccountEntity } from '../shared/types.ts';

export function AccountsView() {
  const {
    accounts,
    records,
    prefs,
    uiStyle,
    fxRatesToInr,
    openAddAccount,
    openEditAccount,
    setSelectedAccountIds,
    setActiveTab,
    showToast,
  } = useApp();

  const ui = getUiTokens(uiStyle);
  const [showArchived, setShowArchived] = useState(false);
  const cur = prefs.displayCurrency;

  const visibleAccounts = useMemo(
    () => accounts.filter((a) => !a.deletedAt && (showArchived ? true : !a.archived)),
    [accounts, showArchived],
  );

  const balances = useMemo(
    () => deriveAllAccountBalancesMinor(accounts, records, cur, fxRatesToInr),
    [accounts, records, cur, fxRatesToInr],
  );

  const activeTotals = useMemo(() => {
    let cash = 0;
    let bank = 0;
    let credit = 0;
    for (const a of accounts) {
      if (a.archived || a.deletedAt) continue;
      const b = balances.get(a.id) ?? 0;
      if (a.type === 'cash') cash += b;
      else if (a.type === 'bank') bank += b;
      else credit += b;
    }
    return { cash, bank, credit, net: cash + bank + credit };
  }, [accounts, balances]);

  const toggleArchive = async (acc: AccountEntity) => {
    await upsertEntityLocal('accounts', { ...acc, archived: !acc.archived });
    showToast(
      acc.archived
        ? `Restored "${acc.name}" into active net totals.`
        : `Archived "${acc.name}". Excluded from totals; history preserved.`,
      'info',
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6">
      {/* Summary & Controls Sidebar */}
      <aside className={`lg:col-span-3 h-fit space-y-5 ${ui.card} ${ui.cardPad}`}>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-semibold font-display">
            Accounts
          </h1>
          <button
            type="button"
            onClick={openAddAccount}
            className={`h-9 px-3.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${ui.primaryCta}`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        <label className="flex items-center gap-3 cursor-pointer select-none">
          <button
            type="button"
            role="switch"
            aria-checked={showArchived}
            onClick={() => setShowArchived((v) => !v)}
            className={`w-10 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
              showArchived ? 'bg-[#009965]' : 'bg-slate-200 dark:bg-zinc-700'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                showArchived ? 'translate-x-4' : ''
              }`}
            />
          </button>
          <span className="text-xs font-medium text-slate-600 dark:text-zinc-300">
            Show Archived
          </span>
        </label>

        <div className="pt-4 border-t border-slate-100 dark:border-zinc-800 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className={ui.mutedText}>Cash</span>
            <span className="font-mono tabular-nums font-medium">
              {formatMinor(activeTotals.cash, cur)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className={ui.mutedText}>Bank Accounts</span>
            <span className="font-mono tabular-nums font-medium">
              {formatMinor(activeTotals.bank, cur)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className={ui.mutedText}>Credit Cards</span>
            <span className="font-mono tabular-nums font-medium">
              {formatMinor(activeTotals.credit, cur)}
            </span>
          </div>
          <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between text-sm">
            <span className="font-semibold">Total Net</span>
            <span className="font-mono tabular-nums font-semibold">
              {formatMinor(activeTotals.net, cur)}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Accounts List */}
      <section className="lg:col-span-9">
        {visibleAccounts.length > 0 ? (
          <div className={`${ui.card} divide-y ${ui.borderDivider} overflow-hidden`}>
            {visibleAccounts.map((acc) => {
              const bal = balances.get(acc.id) ?? 0;
              const recCount = records.filter((r) => !r.deletedAt && r.accountId === acc.id).length;
              return (
                <div
                  key={acc.id}
                  className={`px-4 sm:px-5 ${uiStyle === 'compact' ? 'py-3' : 'py-4'} flex flex-wrap sm:flex-nowrap items-center justify-between gap-4 transition-colors hover:bg-slate-50/70 dark:hover:bg-zinc-800/40 ${
                    acc.archived ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        ui.accountMode === 'solid'
                          ? 'text-white'
                          : 'border border-slate-200/80 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950'
                      }`}
                      style={
                        ui.accountMode === 'solid'
                          ? { backgroundColor: acc.color }
                          : { color: acc.color }
                      }
                    >
                      <AccountTypeIcon type={acc.type} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {acc.name}
                        {acc.archived && (
                          <span className="ml-2 text-xs font-normal text-slate-400">
                            · Archived
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        {acc.type === 'cash' ? 'Cash' : acc.type === 'credit' ? 'Credit Card' : 'Bank Account'}
                        {acc.institution ? ` · ${acc.institution}` : ''}
                        {' · '}
                        {recCount} records
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 ml-auto">
                    <div className="text-right">
                      <div className="text-sm sm:text-base font-semibold font-mono tabular-nums text-slate-950 dark:text-white">
                        {formatMinor(bal, cur)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {acc.currency}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 pl-2 border-l border-slate-100 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => openEditAccount(acc)}
                        title="Edit account"
                        aria-label={`Edit ${acc.name}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleArchive(acc)}
                        title={acc.archived ? 'Restore account' : 'Archive account'}
                        aria-label={acc.archived ? `Restore ${acc.name}` : `Archive ${acc.name}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        {acc.archived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAccountIds([acc.id]);
                          setActiveTab('records');
                        }}
                        title="View account records"
                        aria-label={`View records for ${acc.name}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-slate-200/80 dark:border-zinc-800 p-10 text-center">
            <p className="text-sm text-slate-500 dark:text-zinc-400">No accounts match this view.</p>
            <button
              type="button"
              onClick={openAddAccount}
              className="mt-3 px-4 py-2 rounded-lg bg-[#009965] text-white text-xs font-semibold cursor-pointer"
            >
              + Create Account
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
