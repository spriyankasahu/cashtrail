import { majorToMinor } from './money.ts';
import type { AutoRuleEntity, CurrencyCode, PaymentStatus, PaymentType, RecordEntity, RecordType } from './types.ts';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralize spreadsheet formula injection payloads on CSV export
 * by prefixing cells beginning with =, +, -, @, tab, or CR with an apostrophe.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * RFC 4180 compliant CSV parser handling UTF-8 BOM, quoted commas, escaped quotes, and embedded line breaks.
 */
export function parseCsvText(input: string, maxRows = 10000): string[][] {
  const clean = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
        if (rows.length >= maxRows + 1) break;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        if (rows.length >= maxRows + 1) break;
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export interface ParsedCsvRow {
  rowIndex: number;
  dateIso: string;
  type: RecordType;
  amountMinor: number;
  currency: CurrencyCode;
  categoryName: string;
  note: string;
  payer: string;
  paymentType: PaymentType;
  paymentStatus: PaymentStatus;
  dedupeKey: string;
}

export interface CsvParseSummary {
  validRows: ParsedCsvRow[];
  skippedErrors: Array<{ rowIndex: number; reason: string }>;
  duplicateCount: number;
}

function normalizeDateString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // ISO YYYY-MM-DD or YYYY-MM-DD HH:mm
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const dt = new Date(trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T'));
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const hour = dmy[4] ? Number(dmy[4]) : 12;
    const min = dmy[5] ? Number(dmy[5]) : 0;
    const dt = new Date(year, month - 1, day, hour, min, 0);
    if (!Number.isNaN(dt.getTime()) && dt.getMonth() === month - 1 && dt.getDate() === day) {
      return dt.toISOString();
    }
  }
  const fallback = new Date(trimmed);
  if (!Number.isNaN(fallback.getTime())) return fallback.toISOString();
  return null;
}

export function parseCsvRecords(
  csvText: string,
  existingRecords: RecordEntity[],
  defaultCurrency: CurrencyCode,
): CsvParseSummary {
  const matrix = parseCsvText(csvText, 10000);
  if (matrix.length < 2) {
    return { validRows: [], skippedErrors: [{ rowIndex: 1, reason: 'CSV must include a header row and at least one data row.' }], duplicateCount: 0 };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const colIdx = (names: string[]) => headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));

  const dateCol = colIdx(['date', 'occurred', 'time']);
  const typeCol = colIdx(['type', 'record type']);
  const amountCol = colIdx(['amount', 'value', 'sum']);
  const currencyCol = colIdx(['currency', 'curr']);
  const categoryCol = colIdx(['category', 'cat']);
  const noteCol = colIdx(['note', 'description', 'memo']);
  const payerCol = colIdx(['payer', 'payee', 'merchant']);
  const paymentCol = colIdx(['payment type', 'method']);

  if (amountCol === -1 || dateCol === -1) {
    return {
      validRows: [],
      skippedErrors: [{ rowIndex: 1, reason: 'Required columns "Date" and "Amount" were not found in header.' }],
      duplicateCount: 0,
    };
  }

  const existingFingerprints = new Set(
    existingRecords
      .filter((r) => !r.deletedAt)
      .map((r) => `${r.occurredAt.slice(0, 10)}|${r.type}|${r.amountMinor}|${r.note.trim().toLowerCase()}`),
  );
  const batchFingerprints = new Set<string>();

  const validRows: ParsedCsvRow[] = [];
  const skippedErrors: Array<{ rowIndex: number; reason: string }> = [];
  let duplicateCount = 0;

  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    const rowIndex = i + 1;
    const rawDate = row[dateCol] ?? '';
    const rawAmount = (row[amountCol] ?? '').replace(/[₹$€,\s]/g, '');
    const parsedNum = Number(rawAmount);

    const dateIso = normalizeDateString(rawDate);
    if (!dateIso) {
      skippedErrors.push({ rowIndex, reason: `Invalid date "${rawDate}"` });
      continue;
    }
    if (!Number.isFinite(parsedNum) || parsedNum === 0) {
      skippedErrors.push({ rowIndex, reason: `Invalid or zero amount "${row[amountCol] ?? ''}"` });
      continue;
    }

    const rawType = (typeCol >= 0 ? row[typeCol] : '').trim().toLowerCase();
    let type: RecordType = parsedNum < 0 ? 'expense' : 'income';
    if (rawType.includes('expense') || rawType === 'debit') type = 'expense';
    else if (rawType.includes('income') || rawType === 'credit') type = 'income';
    else if (rawType.includes('transfer')) type = 'transfer';

    const amountMinor = Math.abs(majorToMinor(parsedNum));
    if (amountMinor <= 0) {
      skippedErrors.push({ rowIndex, reason: 'Amount rounds to zero' });
      continue;
    }

    const rawCurr = (currencyCol >= 0 ? row[currencyCol] : '').trim().toUpperCase();
    const currency: CurrencyCode = rawCurr === 'USD' || rawCurr === 'EUR' || rawCurr === 'INR' ? rawCurr : defaultCurrency;
    const categoryName = (categoryCol >= 0 ? row[categoryCol] : '').trim() || (type === 'income' ? 'Income' : 'Others');
    const note = (noteCol >= 0 ? row[noteCol] : '').trim().replace(/^'/, '');
    const payer = (payerCol >= 0 ? row[payerCol] : '').trim().replace(/^'/, '');
    const rawPay = (paymentCol >= 0 ? row[paymentCol] : '').trim();
    const validPaymentTypes: PaymentType[] = ['Cash', 'Debit Card', 'Credit Card', 'Bank Transfer', 'UPI / Mobile', 'Voucher'];
    const paymentType: PaymentType = validPaymentTypes.find((p) => p.toLowerCase() === rawPay.toLowerCase()) ?? 'Bank Transfer';

    const dedupeKey = `${dateIso.slice(0, 10)}|${type}|${amountMinor}|${note.toLowerCase()}`;
    if (existingFingerprints.has(dedupeKey) || batchFingerprints.has(dedupeKey)) {
      duplicateCount++;
      continue;
    }
    batchFingerprints.add(dedupeKey);

    validRows.push({
      rowIndex,
      dateIso,
      type,
      amountMinor,
      currency,
      categoryName,
      note,
      payer,
      paymentType,
      paymentStatus: 'Cleared',
      dedupeKey,
    });
  }

  return { validRows, skippedErrors, duplicateCount };
}

export function exportRecordsToCsv(
  records: RecordEntity[],
  accountMap: Map<string, string>,
  categoryMap: Map<string, string>,
  labelMap: Map<string, string>,
): string {
  const header = ['Date', 'Type', 'Amount', 'Currency', 'Account', 'Category', 'Payer', 'Note', 'Labels', 'Payment Type', 'Payment Status'];
  const lines = [header.map(sanitizeCsvCell).join(',')];

  for (const r of records) {
    if (r.deletedAt) continue;
    const signedMajor = (r.type === 'expense' || r.transferDirection === 'out' ? -r.amountMinor : r.amountMinor) / 100;
    const labelNames = r.labelIds.map((id) => labelMap.get(id) ?? '').filter(Boolean).join('; ');
    const cols = [
      r.occurredAt,
      r.type,
      signedMajor.toFixed(2),
      r.currency,
      accountMap.get(r.accountId) ?? '',
      categoryMap.get(r.categoryId) ?? '',
      r.payer,
      r.note,
      labelNames,
      r.paymentType,
      r.paymentStatus,
    ];
    lines.push(cols.map(sanitizeCsvCell).join(','));
  }

  return lines.join('\r\n');
}

/**
 * Priority-ordered, accent/case-insensitive keyword rule matcher.
 */
function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function matchAutoRule(
  text: string,
  recordType: RecordType,
  rules: AutoRuleEntity[],
): AutoRuleEntity | null {
  const cleanText = normalizeSearchText(text);
  if (!cleanText.trim()) return null;

  const sorted = [...rules]
    .filter((r) => !r.deletedAt && (r.recordType === 'all' || r.recordType === recordType))
    .sort((a, b) => a.priority - b.priority);

  for (const rule of sorted) {
    const matched = rule.keywords.some((kw) => {
      const nkw = normalizeSearchText(kw).trim();
      return nkw.length > 0 && cleanText.includes(nkw);
    });
    if (matched) return rule;
  }
  return null;
}
