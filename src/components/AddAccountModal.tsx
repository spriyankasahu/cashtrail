import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from './AppContext.tsx';
import {
  triggerHaptic,
  useBodyScrollLock,
  useSwipeDownToClose,
  useVisualViewportBounds,
} from '../hooks/useMobileNative.ts';
import { upsertEntityLocal } from '../local/db.ts';
import { generateUuidV7, majorToMinor } from '../shared/money.ts';
import type { AccountEntity, AccountType, CurrencyCode } from '../shared/types.ts';

const ACCOUNT_COLORS = [
  '#1D4ED8',
  '#0284C7',
  '#059669',
  '#0D9488',
  '#1E293B',
  '#7C3AED',
  '#D97706',
  '#BE123C',
];

export function AddAccountModal() {
  const { accountModalOpen, editingAccount, closeAccountModal, activeWorkspace, prefs, showToast } = useApp();

  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [currency, setCurrency] = useState<CurrencyCode>(prefs.displayCurrency);
  const [openingMajor, setOpeningMajor] = useState('0');
  const [institution, setInstitution] = useState('');
  const [color, setColor] = useState(ACCOUNT_COLORS[0]);
  const [archived, setArchived] = useState(false);

  const isSheetOpen = Boolean(accountModalOpen && activeWorkspace);
  useBodyScrollLock(isSheetOpen);
  const vp = useVisualViewportBounds(isSheetOpen);
  const sheetSwipe = useSwipeDownToClose(closeAccountModal);

  useEffect(() => {
    if (!accountModalOpen) return;
    if (editingAccount) {
      setName(editingAccount.name);
      setType(editingAccount.type);
      setCurrency(editingAccount.currency);
      setOpeningMajor((editingAccount.openingBalanceMinor / 100).toFixed(2));
      setInstitution(editingAccount.institution);
      setColor(editingAccount.color);
      setArchived(editingAccount.archived);
    } else {
      setName('');
      setType('bank');
      setCurrency(prefs.displayCurrency);
      setOpeningMajor('0');
      setInstitution('');
      setColor(ACCOUNT_COLORS[0]);
      setArchived(false);
    }
  }, [accountModalOpen, editingAccount, prefs.displayCurrency]);

  if (!accountModalOpen || !activeWorkspace) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const nowIso = new Date().toISOString();
    const acc: AccountEntity = {
      id: editingAccount ? editingAccount.id : generateUuidV7(),
      workspaceId: activeWorkspace.id,
      name: name.trim(),
      type,
      currency,
      openingBalanceMinor: majorToMinor(openingMajor),
      color,
      institution: institution.trim(),
      archived,
      createdAt: editingAccount?.createdAt ?? nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: editingAccount?.version ?? 1,
    };
    await upsertEntityLocal('accounts', acc);
    triggerHaptic('success');
    showToast(editingAccount ? 'Account updated.' : `Account "${acc.name}" created.`, 'success');
    closeAccountModal();
  };

  return (
    <div
      style={vp.backdropStyle}
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] md:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeAccountModal();
      }}
    >
      <div
        style={{
          transform: sheetSwipe.offsetY > 0 ? `translate3d(0, ${sheetSwipe.offsetY}px, 0)` : undefined,
          transition: sheetSwipe.isDragging ? 'none' : 'transform 220ms cubic-bezier(0.32, 0.72, 0, 1)',
        }}
        className="animate-sheet-up w-full max-w-md max-h-[94%] md:max-h-[90vh] bg-white dark:bg-slate-900 rounded-t-[26px] md:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        <div
          {...sheetSwipe.dragHandlers}
          className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 select-none md:touch-auto touch-none"
        >
          <div className="md:hidden pt-2.5 pb-0.5 flex justify-center">
            <div className="w-9 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
          </div>
          <div className="flex items-center justify-between px-6 py-3 md:py-4">
            <h2 id="account-modal-title" className="text-lg font-bold text-slate-900 dark:text-white font-display">
              {editingAccount ? 'Edit Account' : 'Add Account'}
            </h2>
            <button
              type="button"
              onClick={closeAccountModal}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="w-full min-w-0 flex-1 min-h-0 overflow-y-auto overflow-x-hidden ios-scroll p-5 sm:p-6 space-y-4">
          <div>
            <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Account Name *
            </label>
            <input
              id="acc-name"
              required
              type="text"
              placeholder="e.g., HDFC Savings, Cash Wallet"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Type
              </label>
              <select
                id="acc-type"
                value={type}
                onChange={(e) => setType(e.target.value as AccountType)}
                className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              >
                <option value="bank">Bank Account</option>
                <option value="cash">Cash</option>
                <option value="credit">Credit Card</option>
              </select>
            </div>
            <div>
              <label htmlFor="acc-curr" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Currency
              </label>
              <select
                id="acc-curr"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-opening" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Opening Balance
              </label>
              <input
                id="acc-opening"
                type="number"
                step="0.01"
                value={openingMajor}
                onChange={(e) => setOpeningMajor(e.target.value)}
                className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="acc-inst" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Institution
              </label>
              <input
                id="acc-inst"
                type="text"
                placeholder="e.g., HDFC Bank"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Card Color
            </span>
            <div className="flex items-center gap-2.5 flex-wrap">
              {ACCOUNT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                  className={`w-8 h-8 rounded-full transition-transform ${
                    color === c ? 'ring-2 ring-offset-2 ring-emerald-500 scale-110 dark:ring-offset-slate-900' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {editingAccount && (
            <label className="inline-flex items-center gap-2.5 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span className="text-sm text-slate-700 dark:text-slate-300">
                Archive account (exclude from net totals, keep history)
              </span>
            </label>
          )}

          <div className="pt-2 flex gap-2.5 pb-safe">
            <button
              type="button"
              onClick={closeAccountModal}
              className="flex-1 h-12 rounded-2xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] transition-transform"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 h-12 rounded-2xl bg-[#009965] hover:bg-[#008256] text-white text-sm font-semibold shadow-sm active:scale-[0.98] transition-transform"
            >
              {editingAccount ? 'Save Account' : 'Create Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
