import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload, AlertTriangle } from 'lucide-react';
import { useApp } from './AppContext.tsx';
import { getUiTokens } from './uiStyles.ts';
import { bulkInsertRecordsLocal } from '../local/db.ts';
import { exportRecordsToCsv, matchAutoRule, parseCsvRecords, type CsvParseSummary } from '../shared/csv.ts';
import { getLocalTimezone } from '../shared/dates.ts';
import { DEFAULT_FX_TO_INR, formatMinor, generateUuidV7 } from '../shared/money.ts';
import type { RecordEntity } from '../shared/types.ts';

const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB client cap

export function ImportsView() {
  const {
    activeWorkspace,
    accounts,
    categories,
    labels,
    records,
    autoRules,
    prefs,
    fxRatesToInr,
    uiStyle,
    openAddAccount,
    showToast,
  } = useApp();

  const ui = getUiTokens(uiStyle);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived && !a.deletedAt), [accounts]);
  const [targetAccountId, setTargetAccountId] = useState(activeAccounts[0]?.id ?? '');
  const effectiveTargetAccountId = activeAccounts.some((a) => a.id === targetAccountId)
    ? targetAccountId
    : (activeAccounts[0]?.id ?? '');
  const [fileName, setFileName] = useState('');
  const [summary, setSummary] = useState<CsvParseSummary | null>(null);
  const [importing, setImporting] = useState(false);

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv') && !file.type.includes('text')) {
      showToast('Please select a valid .csv file.', 'error');
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      showToast('File exceeds the 2 MB CSV import limit.', 'error');
      return;
    }
    const text = await file.text();
    const parsed = parseCsvRecords(text, records, prefs.displayCurrency);
    setFileName(file.name);
    setSummary(parsed);
  };

  const handleDownloadSample = () => {
    const sample = [
      'Date,Type,Amount,Currency,Category,Payer,Note,Payment Type',
      `${new Date().toISOString().slice(0, 10)},expense,-450.00,INR,Food & Drinks,Swiggy,Swiggy lunch bowl,UPI / Mobile`,
      `${new Date().toISOString().slice(0, 10)},expense,-1200.00,INR,Transportation,Uber India,Uber airport ride,Credit Card`,
      `${new Date().toISOString().slice(0, 10)},income,25000.00,INR,Income,Consulting Client,Sprint milestone payout,Bank Transfer`,
    ].join('\r\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cashtrail-sample-import.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAll = () => {
    const accMap = new Map(accounts.map((a) => [a.id, a.name]));
    const catMap = new Map(categories.map((c) => [c.id, c.name]));
    const lblMap = new Map(labels.map((l) => [l.id, l.name]));
    const csv = exportRecordsToCsv(records, accMap, catMap, lblMap);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cashtrail-backup-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported full formula-safe CSV backup.', 'success');
  };

  const handleCommitImport = async () => {
    if (!activeWorkspace || !summary || summary.validRows.length === 0) return;
    const acctId = effectiveTargetAccountId;
    if (!acctId) {
      showToast('Create an account before importing records.', 'warning');
      return;
    }

    setImporting(true);
    try {
      const nowIso = new Date().toISOString();
      const tz = getLocalTimezone();
      const fallbackCat = categories.find((c) => c.name === 'Others') ?? categories[0];
      const categoryByLowerName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));

      const batch: RecordEntity[] = summary.validRows.map((row) => {
        let catId = categoryByLowerName.get(row.categoryName.toLowerCase()) ?? fallbackCat?.id ?? '';
        let labelIds: string[] = [];

        // Apply Automatic Rules during CSV import
        const matchedRule = matchAutoRule(`${row.note} ${row.payer}`, row.type, autoRules);
        if (matchedRule) {
          catId = matchedRule.categoryId;
          labelIds = matchedRule.labelIds;
        }

        return {
          id: generateUuidV7(),
          workspaceId: activeWorkspace.id,
          accountId: acctId,
          type: row.type,
          amountMinor: row.amountMinor,
          currency: row.currency,
          fxRateAtEntry: fxRatesToInr[row.currency] ?? DEFAULT_FX_TO_INR[row.currency],
          categoryId: catId,
          occurredAt: row.dateIso,
          timezone: tz,
          note: row.note,
          payer: row.payer,
          paymentType: row.paymentType,
          paymentStatus: row.paymentStatus,
          labelIds,
          transferGroupId: null,
          transferDirection: null,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
          version: 1,
        };
      });

      await bulkInsertRecordsLocal(batch);

      showToast(
        `Imported ${batch.length} records${summary.duplicateCount ? ` (${summary.duplicateCount} duplicates skipped)` : ''}.`,
        'success',
      );
      setSummary(null);
      setFileName('');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6">
      <aside className={`lg:col-span-3 ${ui.card} ${ui.cardPad} h-fit space-y-4`}>
        <h1 className="text-xl font-bold font-display pb-3 border-b border-slate-100 dark:border-zinc-800">
          Imports
        </h1>

        <div>
          <label htmlFor="imp-acct" className="block text-xs font-semibold opacity-80 mb-1.5">
            Target Account
          </label>
          <select
            id="imp-acct"
            value={effectiveTargetAccountId}
            onChange={(e) => setTargetAccountId(e.target.value)}
            className={`w-full h-10 px-3 text-sm ${ui.inputBase}`}
          >
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2 pt-2">
          <button
            type="button"
            onClick={handleDownloadSample}
            className={`w-full h-10 text-xs font-semibold hover:opacity-85 inline-flex items-center justify-center gap-1.5 cursor-pointer ${ui.inputBase}`}
          >
            <Download className="w-4 h-4" /> Download Sample CSV
          </button>
          <button
            type="button"
            onClick={handleExportAll}
            className="w-full h-10 rounded-lg border border-emerald-600 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export All Records CSV
          </button>
        </div>
      </aside>

      <section className={`lg:col-span-9 ${ui.card} p-6 sm:p-8 flex flex-col items-center justify-center min-h-[420px]`}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => void handleFileChange(e.target.files?.[0])}
        />

        {!summary ? (
          <div className="max-w-md text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
              <FileSpreadsheet className="w-9 h-9" />
            </div>
            <div>
              <h2 className="text-base font-bold font-display">
                Import CSV transactions
              </h2>
              <p className={`mt-1.5 text-sm ${ui.mutedText}`}>
                Upload a CSV file up to 2 MB. Automatic rules will categorize matching notes, and duplicate rows are automatically detected and skipped.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`px-6 h-11 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${ui.primaryCta}`}
              >
                <Upload className="w-4 h-4" /> Select CSV File
              </button>
              <button
                type="button"
                onClick={openAddAccount}
                className={`px-5 h-11 text-sm font-semibold hover:opacity-85 cursor-pointer ${ui.inputBase}`}
              >
                Create account
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-zinc-800">
              <div>
                <h2 className="text-base font-bold font-display">
                  Preview: {fileName}
                </h2>
                <p className={`text-xs mt-0.5 ${ui.mutedText}`}>
                  {summary.validRows.length} ready to import · {summary.duplicateCount} duplicates skipped · {summary.skippedErrors.length} invalid rows
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSummary(null);
                    setFileName('');
                  }}
                  className={`px-4 h-10 text-xs font-semibold cursor-pointer ${ui.inputBase}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing || summary.validRows.length === 0}
                  onClick={() => void handleCommitImport()}
                  className={`px-5 h-10 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${ui.primaryCta}`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {importing ? 'Importing...' : `Import ${summary.validRows.length} Records`}
                </button>
              </div>
            </div>

            {summary.skippedErrors.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Skipped rows ({summary.skippedErrors.length})
                </div>
                {summary.skippedErrors.slice(0, 5).map((e) => (
                  <div key={e.rowIndex}>
                    Row {e.rowIndex}: {e.reason}
                  </div>
                ))}
              </div>
            )}

            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-xs">
                <thead>
                  <tr className={`text-left border-b border-slate-100 dark:border-zinc-800 ${ui.mutedText}`}>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Note / Payer</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${ui.borderDivider}`}>
                  {summary.validRows.slice(0, 20).map((r) => (
                    <tr key={r.rowIndex}>
                      <td className="py-2 pr-3 font-mono">{r.dateIso.slice(0, 10)}</td>
                      <td className="py-2 pr-3 capitalize">{r.type}</td>
                      <td className="py-2 pr-3">{r.categoryName}</td>
                      <td className="py-2 pr-3 truncate max-w-[220px]">{r.note || r.payer}</td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold">
                        {formatMinor(r.type === 'expense' ? -r.amountMinor : r.amountMinor, r.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
