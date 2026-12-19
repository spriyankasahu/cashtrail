import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Plus,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useApp } from './AppContext.tsx';
import { AccountTypeIcon, CategoryIconCircle } from './CategoryIcon.tsx';
import {
  triggerHaptic,
  useBodyScrollLock,
  useSwipeDownToClose,
  useVisualViewportBounds,
} from '../hooks/useMobileNative.ts';
import {
  createLinkedTransferLocal,
  updateLinkedTransferLocal,
  upsertEntityLocal,
} from '../local/db.ts';
import { matchAutoRule } from '../shared/csv.ts';
import { getLocalTimezone } from '../shared/dates.ts';
import { CURRENCY_META, generateUuidV7, majorToMinor } from '../shared/money.ts';
import type {
  CurrencyCode,
  PaymentStatus,
  PaymentType,
  RecordEntity,
  RecordType,
  TemplateEntity,
} from '../shared/types.ts';

const PAYMENT_TYPES: PaymentType[] = [
  'UPI / Mobile',
  'Cash',
  'Debit Card',
  'Credit Card',
  'Bank Transfer',
  'Voucher',
];
const PAYMENT_STATUSES: PaymentStatus[] = ['Cleared', 'Reconciled', 'Uncleared'];
const LAST_ENTRY_STORAGE_KEY = 'cashtrail_last_entry_v1';

interface LastEntryPreference {
  accountId?: string;
  paymentType?: PaymentType;
}

function readLastEntryPrefs(workspaceId: string): LastEntryPreference | null {
  try {
    const raw = localStorage.getItem(LAST_ENTRY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, LastEntryPreference>;
    const entry = parsed?.[workspaceId];
    return entry && typeof entry === 'object' ? entry : null;
  } catch {
    return null;
  }
}

function writeLastEntryPrefs(workspaceId: string, entry: LastEntryPreference): void {
  try {
    const raw = localStorage.getItem(LAST_ENTRY_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, LastEntryPreference>) : {};
    const next = parsed && typeof parsed === 'object' ? { ...parsed, [workspaceId]: entry } : { [workspaceId]: entry };
    localStorage.setItem(LAST_ENTRY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore restricted storage environments
  }
}

function toDateTimeLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AddRecordModal() {
  const {
    recordModalOpen,
    editingRecord,
    closeRecordModal,
    presetModalAccountId,
    presetModalRecordType,
    activeWorkspace,
    accounts,
    categories,
    labels,
    templates,
    autoRules,
    prefs,
    fxRatesToInr,
    openAddAccount,
    showToast,
  } = useApp();

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.archived && !a.deletedAt),
    [accounts],
  );

  const [type, setType] = useState<RecordType>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(prefs.displayCurrency);
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [toAmountStr, setToAmountStr] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [manualCategoryPicked, setManualCategoryPicked] = useState(false);
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [dateTimeStr, setDateTimeStr] = useState(toDateTimeLocalInput(new Date().toISOString()));
  const [note, setNote] = useState('');
  const [payer, setPayer] = useState('');
  const [paymentType, setPaymentType] = useState<PaymentType>('UPI / Mobile');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Cleared');
  const [createTemplate, setCreateTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  // Inline label creation
  const [addingLabel, setAddingLabel] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');

  // Mobile expandable details
  const [mobileShowDetails, setMobileShowDetails] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ruleBanner, setRuleBanner] = useState<string | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  const isSheetOpen = Boolean(recordModalOpen && activeWorkspace);
  useBodyScrollLock(isSheetOpen);
  const vp = useVisualViewportBounds(isSheetOpen);
  const sheetSwipe = useSwipeDownToClose(closeRecordModal);

  useEffect(() => {
    if (!recordModalOpen) return;
    setErrorMsg(null);
    setRuleBanner(null);
    setAddingLabel(false);
    setNewLabelName('');
    setCreateTemplate(false);
    setTemplateName('');
    setSelectedTemplateId('');
    setMobileShowDetails(Boolean(editingRecord));

    if (editingRecord) {
      setType(editingRecord.type);
      setAmountStr((editingRecord.amountMinor / 100).toFixed(2));
      setCurrency(editingRecord.currency);
      setAccountId(editingRecord.accountId);
      setToAccountId(activeAccounts.find((a) => a.id !== editingRecord.accountId)?.id ?? '');
      setToAmountStr('');
      setCategoryId(editingRecord.categoryId);
      setManualCategoryPicked(true);
      setSelectedLabels(editingRecord.labelIds ?? []);
      setDateTimeStr(toDateTimeLocalInput(editingRecord.occurredAt));
      setNote(editingRecord.note);
      setPayer(editingRecord.payer);
      setPaymentType(editingRecord.paymentType);
      setPaymentStatus(editingRecord.paymentStatus);
    } else {
      const savedEntry = activeWorkspace ? readLastEntryPrefs(activeWorkspace.id) : null;
      const presetAcctValid =
        presetModalAccountId && activeAccounts.some((a) => a.id === presetModalAccountId)
          ? presetModalAccountId
          : null;
      const savedAcctValid =
        savedEntry?.accountId && activeAccounts.some((a) => a.id === savedEntry.accountId)
          ? savedEntry.accountId
          : null;
      const defAcct = presetAcctValid || savedAcctValid || activeAccounts[0]?.id || '';
      const secondAcct = activeAccounts.find((a) => a.id !== defAcct)?.id || '';
      const initialType: RecordType = presetModalRecordType ?? 'expense';
      const incCat = categories.find((c) => c.name.toLowerCase().includes('income'));
      const defPaymentType: PaymentType =
        savedEntry?.paymentType && PAYMENT_TYPES.includes(savedEntry.paymentType)
          ? savedEntry.paymentType
          : 'UPI / Mobile';
      setType(initialType);
      setAmountStr('');
      setCurrency(prefs.displayCurrency);
      setAccountId(defAcct);
      setToAccountId(secondAcct);
      setToAmountStr('');
      setCategoryId(initialType === 'income' && incCat ? incCat.id : (categories[0]?.id ?? ''));
      setManualCategoryPicked(false);
      setSelectedLabels([]);
      setDateTimeStr(toDateTimeLocalInput(new Date().toISOString()));
      setNote('');
      setPayer('');
      setPaymentType(defPaymentType);
      setPaymentStatus('Cleared');
    }
  }, [
    recordModalOpen,
    editingRecord,
    presetModalAccountId,
    presetModalRecordType,
    activeWorkspace,
    activeAccounts,
    categories,
    prefs.displayCurrency,
  ]);

  // Focus amount input after sheet entrance animation settles so mobile viewports do not jump mid-transform
  useEffect(() => {
    if (!recordModalOpen || editingRecord) return;
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus({ preventScroll: true });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [recordModalOpen, editingRecord]);

  // Automatic Rule Matching (never overwrites a category chosen manually!)
  useEffect(() => {
    if (!recordModalOpen || editingRecord || manualCategoryPicked) return;
    const text = `${note} ${payer}`.trim();
    if (!text) {
      setRuleBanner(null);
      return;
    }
    const matched = matchAutoRule(text, type, autoRules);
    if (matched) {
      setCategoryId(matched.categoryId);
      if (matched.labelIds.length > 0) {
        setSelectedLabels((prev) => Array.from(new Set([...prev, ...matched.labelIds])));
      }
      const catName = categories.find((c) => c.id === matched.categoryId)?.name ?? 'category';
      setRuleBanner(`Auto-rule "${matched.name}" applied → ${catName}`);
    } else {
      setRuleBanner(null);
    }
  }, [note, payer, type, autoRules, manualCategoryPicked, editingRecord, recordModalOpen, categories]);

  // Trap Escape key
  useEffect(() => {
    if (!recordModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRecordModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [recordModalOpen, closeRecordModal]);

  if (!recordModalOpen || !activeWorkspace) return null;

  const applyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setType(tpl.type);
    setAmountStr((tpl.amountMinor / 100).toFixed(2));
    setCurrency(tpl.currency);
    if (activeAccounts.some((a) => a.id === tpl.accountId)) {
      setAccountId(tpl.accountId);
    }
    setCategoryId(tpl.categoryId);
    setManualCategoryPicked(true);
    setSelectedLabels(tpl.labelIds);
    setPayer(tpl.payer);
    setNote(tpl.note);
    setPaymentType(tpl.paymentType);
  };

  const handleCreateInlineLabel = async () => {
    const trimmed = newLabelName.trim();
    if (!trimmed) return;
    const palette = ['#059669', '#2563EB', '#D97706', '#C026D3', '#0D9488', '#E11D48'];
    const nowIso = new Date().toISOString();
    const created = await upsertEntityLocal('labels', {
      id: generateUuidV7(),
      workspaceId: activeWorkspace.id,
      name: trimmed,
      color: palette[labels.length % palette.length],
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
      version: 1,
    });
    setSelectedLabels((prev) => [...prev, created.id]);
    setNewLabelName('');
    setAddingLabel(false);
    showToast(`Label "${trimmed}" added`, 'success');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const amountMinor = majorToMinor(amountStr);
    if (amountMinor <= 0) {
      setErrorMsg('Please enter an amount greater than 0.');
      return;
    }
    if (!accountId) {
      setErrorMsg('Please choose an account.');
      return;
    }
    if (type !== 'transfer' && !categoryId) {
      setErrorMsg('Please select a category.');
      return;
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      setErrorMsg('Choose a different destination account for a transfer.');
      return;
    }

    const parsedDate = new Date(dateTimeStr);
    if (!dateTimeStr || Number.isNaN(parsedDate.getTime())) {
      setErrorMsg('Please enter a valid date and time.');
      return;
    }
    const occurredIso = parsedDate.toISOString();
    const nowIso = new Date().toISOString();

    if (type === 'transfer' && !editingRecord) {
      const targetAcct = activeAccounts.find((a) => a.id === toAccountId);
      const toMinor = toAmountStr.trim() ? majorToMinor(toAmountStr) : amountMinor;
      await createLinkedTransferLocal({
        workspaceId: activeWorkspace.id,
        fromAccountId: accountId,
        toAccountId,
        fromAmountMinor: amountMinor,
        toAmountMinor: toMinor > 0 ? toMinor : amountMinor,
        fromCurrency: currency,
        toCurrency: targetAcct?.currency ?? currency,
        fxRatesToInr,
        categoryId: categoryId || categories[0]?.id || '',
        occurredAt: occurredIso,
        note: note.trim() || 'Account transfer',
        payer: payer.trim() || 'Self Transfer',
        paymentType,
        paymentStatus,
        labelIds: selectedLabels,
      });
      writeLastEntryPrefs(activeWorkspace.id, { accountId, paymentType });
      showToast('Transfer recorded across both accounts.', 'success');
    } else {
      const entity: RecordEntity = {
        id: editingRecord ? editingRecord.id : generateUuidV7(),
        workspaceId: activeWorkspace.id,
        accountId,
        type,
        amountMinor,
        currency,
        fxRateAtEntry: fxRatesToInr[currency] ?? 1,
        categoryId: categoryId || categories[0]?.id || '',
        occurredAt: occurredIso,
        timezone: editingRecord?.timezone ?? getLocalTimezone(),
        note: note.trim(),
        payer: payer.trim(),
        paymentType,
        paymentStatus,
        labelIds: selectedLabels,
        transferGroupId: editingRecord?.transferGroupId ?? null,
        transferDirection: editingRecord?.transferDirection ?? null,
        createdAt: editingRecord?.createdAt ?? nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        version: editingRecord?.version ?? 1,
      };
      if (editingRecord?.transferGroupId) {
        await updateLinkedTransferLocal(entity);
        showToast('Transfer updated across both accounts.', 'success');
      } else {
        await upsertEntityLocal('records', entity);
        if (!editingRecord) {
          writeLastEntryPrefs(activeWorkspace.id, { accountId, paymentType });
        }
        showToast(editingRecord ? 'Record updated.' : 'Record added.', 'success');
      }
    }

    if (createTemplate) {
      const tpl: TemplateEntity = {
        id: generateUuidV7(),
        workspaceId: activeWorkspace.id,
        name:
          templateName.trim() ||
          note.trim() ||
          payer.trim() ||
          categories.find((c) => c.id === categoryId)?.name ||
          'Quick Template',
        type,
        amountMinor,
        currency,
        categoryId: categoryId || categories[0]?.id || '',
        accountId,
        labelIds: selectedLabels,
        payer: payer.trim(),
        note: note.trim(),
        paymentType,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        version: 1,
      };
      await upsertEntityLocal('templates', tpl);
      showToast(`Saved template "${tpl.name}"`, 'info');
    }

    triggerHaptic('success');
    closeRecordModal();
  };

  const selectedAccount = activeAccounts.find((a) => a.id === accountId);

  return (
    <div
      style={vp.backdropStyle}
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] md:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-record-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeRecordModal();
      }}
    >
      <div
        style={{
          transform: sheetSwipe.offsetY > 0 ? `translate3d(0, ${sheetSwipe.offsetY}px, 0)` : undefined,
          transition: sheetSwipe.isDragging ? 'none' : 'transform 220ms cubic-bezier(0.32, 0.72, 0, 1)',
        }}
        className={`animate-sheet-up w-full max-w-[880px] ${
          vp.keyboardOpen ? 'h-full rounded-t-2xl' : 'max-h-[94%] rounded-t-[26px]'
        } md:h-auto md:max-h-[90vh] bg-white dark:bg-slate-900 md:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden`}
      >
        {/* Mobile Swipe-Down Grab Handle + Header */}
        <div
          {...sheetSwipe.dragHandlers}
          className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 select-none md:touch-auto touch-none"
        >
          <div className="md:hidden pt-2 pb-0.5 flex justify-center">
            <div className="w-9 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
          </div>
          <div className="flex items-center justify-between px-4 md:px-6 py-2.5 md:py-4">
            <h2 id="add-record-title" className="text-[17px] md:text-lg font-bold text-slate-900 dark:text-white font-display">
              {editingRecord ? 'Edit record' : 'Add record'}
            </h2>
            <button
              type="button"
              onClick={closeRecordModal}
              aria-label="Close modal"
              className="min-h-[40px] min-w-[40px] md:min-h-[44px] md:min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Two-Pane Scrollable Form Body + Pinned Non-Scrolling Mobile Footer */}
        <form onSubmit={handleSubmit} className="w-full min-w-0 flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="w-full min-w-0 flex-1 min-h-0 overflow-y-auto overflow-x-hidden ios-scroll grid grid-cols-1 md:grid-cols-12">
            {/* Left Primary Column */}
            <div className="min-w-0 max-w-full md:col-span-6 bg-[#F4F6F8] dark:bg-slate-950/60 p-4 sm:p-5 md:p-6 space-y-4">
            {/* Color-Coded Segmented Switch: Expense (Red) | Income (Emerald) | Transfer (Blue) */}
            <div className="grid grid-cols-3 p-1 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              {(['expense', 'income', 'transfer'] as const).map((tabType) => {
                const active = type === tabType;
                const activeClasses =
                  tabType === 'expense'
                    ? 'bg-[#EF4444] text-white shadow-sm'
                    : tabType === 'income'
                      ? 'bg-[#009965] text-white shadow-sm'
                      : 'bg-[#2563EB] text-white shadow-sm';
                return (
                  <button
                    key={tabType}
                    type="button"
                    disabled={Boolean(editingRecord && editingRecord.type === 'transfer')}
                    onClick={() => {
                      setType(tabType);
                      if (tabType === 'income') {
                        const incCat = categories.find((c) => c.name.toLowerCase().includes('income'));
                        if (incCat && !manualCategoryPicked) setCategoryId(incCat.id);
                      }
                    }}
                    className={`h-10 rounded-xl text-sm font-semibold capitalize transition-all whitespace-nowrap active:scale-[0.98] ${
                      active
                        ? activeClasses
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tabType}
                  </button>
                );
              })}
            </div>

            {editingRecord?.transferGroupId && (
              <p className="text-[11px] leading-relaxed text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border border-sky-200/80 dark:border-sky-900 rounded-xl px-3 py-2">
                Linked transfer — edits to date, note, payment details, and same-currency amount stay synced on the paired account.
              </p>
            )}

            {/* Hero Amount + Currency Card */}
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="record-amount" className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Amount <span className="text-rose-500">*</span>
                </label>
                <select
                  aria-label="Currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 font-mono text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`text-2xl sm:text-3xl font-mono font-bold select-none ${
                    type === 'expense'
                      ? 'text-rose-500'
                      : type === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-sky-600 dark:text-sky-400'
                  }`}
                >
                  {CURRENCY_META[currency].symbol}
                </span>
                <input
                  ref={amountInputRef}
                  id="record-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  enterKeyHint="done"
                  autoComplete="off"
                  placeholder="0.00"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  className="w-full h-12 bg-transparent font-mono tabular-nums text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white placeholder:text-slate-300 dark:placeholder:text-slate-700 focus:outline-none"
                />
              </div>
            </div>

            {/* Template Selector */}
            {!editingRecord && templates.length > 0 && (
              <div className="flex items-center gap-2 min-w-0 max-w-full">
                <select
                  aria-label="Select template"
                  value={selectedTemplateId}
                  onChange={(e) => applyTemplate(e.target.value)}
                  className="flex-1 min-w-0 max-w-full h-11 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">Quick fill from template...</option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} ({CURRENCY_META[tpl.currency].symbol}{(tpl.amountMinor / 100).toFixed(0)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setCreateTemplate((v) => !v)}
                  title="Save as template"
                  aria-label="Toggle save as template"
                  className={`h-11 w-11 shrink-0 rounded-xl inline-flex items-center justify-center transition-colors ${
                    createTemplate
                      ? 'bg-emerald-700 text-white'
                      : 'bg-[#009965] hover:bg-[#008256] text-white'
                  }`}
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
            )}

            {/* Account */}
            <div>
              <label htmlFor="record-account" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {type === 'transfer' ? 'From account' : 'Account'}
              </label>
              {activeAccounts.length === 0 ? (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-center justify-between gap-2">
                  <span className="text-xs text-amber-900 dark:text-amber-200 font-medium">
                    Add an account before recording transactions.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      closeRecordModal();
                      openAddAccount();
                    }}
                    className="px-3 h-8 rounded-full bg-[#009965] text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    + Add Account
                  </button>
                </div>
              ) : (
                <div className="relative flex items-center min-w-0 max-w-full">
                  {selectedAccount && (
                    <span
                      className="absolute left-2.5 w-7 h-7 rounded-md text-white inline-flex items-center justify-center pointer-events-none"
                      style={{ backgroundColor: selectedAccount.color }}
                    >
                      <AccountTypeIcon type={selectedAccount.type} className="w-4 h-4" />
                    </span>
                  )}
                  <select
                    id="record-account"
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full min-w-0 max-w-full h-11 pl-11 pr-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.currency})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Destination Account for Transfer */}
            {type === 'transfer' && !editingRecord && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="record-to-account" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    To account <span className="text-rose-500">*</span>
                  </label>
                  <select
                    id="record-to-account"
                    value={toAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {activeAccounts
                      .filter((a) => a.id !== accountId)
                      .map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.currency})
                        </option>
                      ))}
                  </select>
                </div>
                {activeAccounts.find((a) => a.id === toAccountId)?.currency !== currency && (
                  <div>
                    <label htmlFor="record-to-amount" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Received amount (cross-currency leg, optional)
                    </label>
                    <input
                      id="record-to-amount"
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      enterKeyHint="done"
                      placeholder="Auto-match source amount"
                      value={toAmountStr}
                      onChange={(e) => setToAmountStr(e.target.value)}
                      className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Category */}
            <div>
              <label htmlFor="record-category" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Category <span className="text-rose-500">*</span>
              </label>
              <div className="relative flex items-center min-w-0 max-w-full">
                {(() => {
                  const cat = categories.find((c) => c.id === categoryId);
                  return cat ? (
                    <span className="absolute left-2.5 pointer-events-none">
                      <CategoryIconCircle icon={cat.icon} color={cat.color} size="sm" />
                    </span>
                  ) : null;
                })()}
                <select
                  id="record-category"
                  value={categoryId}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                    setManualCategoryPicked(true);
                    setRuleBanner(null);
                  }}
                  className="w-full min-w-0 max-w-full h-11 pl-11 pr-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">Choose category</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              {ruleBanner && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{ruleBanner}</span>
                </p>
              )}
            </div>

            {/* Labels + Inline Creator */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Labels
              </label>
              <div className="flex items-start gap-2 min-w-0 max-w-full">
                <div className="flex-1 min-w-0 min-h-[44px] p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-wrap gap-1.5 items-center">
                  {labels.map((lbl) => {
                    const active = selectedLabels.includes(lbl.id);
                    return (
                      <button
                        key={lbl.id}
                        type="button"
                        onClick={() =>
                          setSelectedLabels((prev) =>
                            active ? prev.filter((id) => id !== lbl.id) : [...prev, lbl.id],
                          )
                        }
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                        style={active ? { backgroundColor: lbl.color } : undefined}
                      >
                        {lbl.name}
                      </button>
                    );
                  })}
                  {labels.length === 0 && (
                    <span className="text-xs text-slate-400 px-1 inline-flex items-center gap-1">
                      <Tag className="w-3.5 h-3.5" /> No labels yet
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setAddingLabel((v) => !v)}
                  aria-label="Create new label"
                  className="h-11 w-11 shrink-0 rounded-lg bg-[#009965] hover:bg-[#008256] text-white inline-flex items-center justify-center transition-colors"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              {addingLabel && (
                <div className="mt-2 flex gap-2 min-w-0 max-w-full">
                  <input
                    type="text"
                    placeholder="New label name..."
                    value={newLabelName}
                    onChange={(e) => setNewLabelName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreateInlineLabel();
                      }
                    }}
                    className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateInlineLabel()}
                    className="px-4 h-10 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Date & Time */}
            <div className="min-w-0 max-w-full">
              <label htmlFor="record-datetime" className="block text-[13px] md:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Date &amp; Time
              </label>
              <div className="relative min-w-0 max-w-full overflow-hidden rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus-within:ring-2 focus-within:ring-emerald-500">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                <input
                  id="record-datetime"
                  type="datetime-local"
                  value={dateTimeStr}
                  onChange={(e) => setDateTimeStr(e.target.value)}
                  className="flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 pl-10 pr-3 bg-transparent font-sans tabular-nums text-[16px] md:text-sm text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
            </div>

            {/* Create template checkbox */}
            <div className="space-y-2">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none min-h-[36px]">
                <input
                  type="checkbox"
                  checked={createTemplate}
                  onChange={(e) => setCreateTemplate(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">
                  Create template from this record
                </span>
              </label>
              {createTemplate && (
                <input
                  type="text"
                  placeholder="Template name (e.g., Weekly Groceries)"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              )}
            </div>

            {/* Mobile toggle for Other Details */}
            <button
              type="button"
              onClick={() => setMobileShowDetails((v) => !v)}
              className="md:hidden w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center justify-between active:bg-slate-50 dark:active:bg-slate-800"
            >
              <span>Other details (Note, Payer, Payment)</span>
              {mobileShowDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {errorMsg && (
              <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {errorMsg}
              </p>
            )}

            {/* Desktop Primary CTA */}
            <div className="hidden md:block pt-1">
              <button
                type="submit"
                className="w-full h-12 rounded-2xl bg-[#009965] hover:bg-[#008256] text-white font-semibold text-sm shadow-sm transition-colors active:scale-[0.99] cursor-pointer"
              >
                {editingRecord ? 'Save changes' : 'Add record'}
              </button>
            </div>
          </div>

          {/* Right Column: Other Details */}
          <div
            className={`min-w-0 max-w-full md:col-span-6 bg-white dark:bg-slate-900 p-4 sm:p-5 md:p-6 space-y-4 ${
              mobileShowDetails ? 'block' : 'hidden md:block'
            }`}
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">
              Other details
            </h3>

            <div>
              <label htmlFor="record-note" className="block text-[13px] md:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Note
              </label>
              <textarea
                id="record-note"
                rows={3}
                placeholder="Describe your record (e.g., Swiggy dinner, Uber airport)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[16px] md:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
              />
            </div>

            <div>
              <label htmlFor="record-payer" className="block text-[13px] md:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Payer / Merchant
              </label>
              <input
                id="record-payer"
                type="text"
                placeholder="e.g., Blue Tokai, Landlord, Employer"
                value={payer}
                onChange={(e) => setPayer(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[16px] md:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label htmlFor="record-payment-type" className="block text-[13px] md:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Payment type
              </label>
              <select
                id="record-payment-type"
                value={paymentType}
                onChange={(e) => setPaymentType(e.target.value as PaymentType)}
                className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[16px] md:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {PAYMENT_TYPES.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="record-payment-status" className="block text-[13px] md:text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Payment status
              </label>
              <select
                id="record-payment-status"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="w-full h-11 px-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[16px] md:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {PAYMENT_STATUSES.map((ps) => (
                  <option key={ps} value={ps}>
                    {ps}
                  </option>
                ))}
              </select>
            </div>
          </div>
          </div>

          {/* Mobile Pinned Bottom Submit Bar (Outside Scroll Container to Prevent Keyboard Jitter) */}
          <div
            className={`md:hidden shrink-0 px-4 ${
              vp.keyboardOpen ? 'py-2' : 'py-3 pb-safe'
            } bg-white/95 dark:bg-slate-900/95 ios-vibrancy border-t border-slate-200/80 dark:border-slate-800`}
          >
            <button
              type="submit"
              className={`w-full ${
                vp.keyboardOpen ? 'h-11' : 'h-12'
              } rounded-2xl bg-[#009965] hover:bg-[#008256] text-white font-semibold text-[16px] shadow-lg shadow-emerald-600/20 active:scale-[0.98] transition-all cursor-pointer`}
            >
              {editingRecord ? 'Save changes' : 'Add record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
