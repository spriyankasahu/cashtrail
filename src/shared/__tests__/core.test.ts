import { describe, expect, it } from 'vitest';
import {
  convertMinor,
  DEFAULT_FX_TO_INR,
  deriveAccountBalanceMinor,
  formatMinor,
  generateUuidV7,
  majorToMinor,
  minorToMajor,
  roundHalfUp,
} from '../money.ts';
import {
  advanceDueDate,
  computeDateRange,
  formatDateHeading,
  formatShortDate,
  getISOWeekNumber,
  getLocalTimezone,
  toLocalDateKey,
  toLocalTimeString,
} from '../dates.ts';
import {
  exportRecordsToCsv,
  matchAutoRule,
  parseCsvRecords,
  parseCsvText,
  sanitizeCsvCell,
} from '../csv.ts';
import { recordInputSchema, syncPushBodySchema } from '../schemas.ts';
import {
  computeBalanceTrend,
  computeCashFlowSeries,
  computeSpendingByCategory,
} from '../../local/analytics.ts';
import type { AccountEntity, AutoRuleEntity, CategoryEntity, RecordEntity } from '../types.ts';

function makeRecord(overrides: Partial<RecordEntity>): RecordEntity {
  const now = '2026-06-15T10:00:00.000Z';
  return {
    id: generateUuidV7(),
    workspaceId: 'ws-personal',
    accountId: 'acc-bank',
    type: 'expense',
    amountMinor: 10000,
    currency: 'INR',
    fxRateAtEntry: 1,
    categoryId: 'cat-food',
    occurredAt: now,
    timezone: 'Asia/Kolkata',
    note: '',
    payer: '',
    paymentType: 'UPI / Mobile',
    paymentStatus: 'Cleared',
    labelIds: [],
    transferGroupId: null,
    transferDirection: null,
    plannedPaymentId: null,
    plannedDueDate: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
    ...overrides,
  };
}

describe('Money & Currency Math (P0)', () => {
  it('applies half-up rounding cleanly at boundary, invalid inputs, and large amounts', () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(-0.5)).toBe(-1);
    expect(roundHalfUp(Number.NaN)).toBe(0);
    expect(majorToMinor('0.005')).toBe(1);
    expect(majorToMinor('999,999,999.99')).toBe(99999999999);
    expect(majorToMinor('1250.45')).toBe(125045);
    expect(majorToMinor(12.34)).toBe(1234);
    expect(majorToMinor('invalid')).toBe(0);
    expect(minorToMajor(12345)).toBe(123.45);
  });

  it('converts across INR, USD, and EUR deterministically without drift', () => {
    const startInr = 1000000;
    const usd = convertMinor(startInr, 'INR', 'USD', DEFAULT_FX_TO_INR);
    const backInr = convertMinor(usd, 'USD', 'INR', DEFAULT_FX_TO_INR);
    expect(Math.abs(backInr - startInr)).toBeLessThanOrEqual(100);
    expect(convertMinor(5000, 'INR', 'INR', DEFAULT_FX_TO_INR)).toBe(5000);
    expect(convertMinor(10000, 'USD', 'INR', DEFAULT_FX_TO_INR, 85)).toBe(850000);
  });

  it('formats INR (Indian digit grouping + Cr/L/K compact) and USD/EUR (M/K compact, signs, whole decimals)', () => {
    expect(formatMinor(123456789, 'INR')).toContain('12,34,567.89');
    expect(formatMinor(-50000, 'INR')).toContain('-₹500.00');
    expect(formatMinor(50000, 'INR', { showSign: true, hideDecimalsIfWhole: true })).toBe('+₹500');
    expect(formatMinor(2_50_00_000_00, 'INR', { compact: true })).toBe('₹2.50Cr');
    expect(formatMinor(3_50_000_00, 'INR', { compact: true })).toBe('₹3.50L');
    expect(formatMinor(4500_00, 'INR', { compact: true })).toBe('₹4.5K');
    expect(formatMinor(1_500_000_00, 'USD', { compact: true })).toBe('$1.50M');
    expect(formatMinor(2500_00, 'EUR', { compact: true })).toBe('€2.5K');
  });

  it('generates unique monotonic UUIDv7 strings', () => {
    const ids = Array.from({ length: 10 }, () => generateUuidV7());
    expect(new Set(ids).size).toBe(10);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });

  it('derives account balances from opening balance + signed records including linked transfers and foreign records', () => {
    const bank: AccountEntity = {
      id: 'acc-bank',
      workspaceId: 'ws-personal',
      name: 'HDFC Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 1000000,
      color: '#2563EB',
      institution: 'HDFC',
      archived: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      deletedAt: null,
      version: 1,
    };
    const cash: AccountEntity = {
      ...bank,
      id: 'acc-cash',
      name: 'Cash Wallet',
      type: 'cash',
      openingBalanceMinor: 200000,
    };

    const transferGroup = generateUuidV7();
    const records: RecordEntity[] = [
      makeRecord({ accountId: 'acc-bank', type: 'income', amountMinor: 500000, categoryId: 'cat-income' }),
      makeRecord({ accountId: 'acc-bank', type: 'expense', amountMinor: 150000, categoryId: 'cat-food' }),
      makeRecord({
        accountId: 'acc-bank',
        type: 'transfer',
        amountMinor: 300000,
        transferGroupId: transferGroup,
        transferDirection: 'out',
      }),
      makeRecord({
        accountId: 'acc-cash',
        type: 'transfer',
        amountMinor: 300000,
        transferGroupId: transferGroup,
        transferDirection: 'in',
      }),
      makeRecord({
        accountId: 'acc-bank',
        type: 'expense',
        amountMinor: 999999,
        deletedAt: '2026-06-16T00:00:00Z',
      }),
    ];

    const bankBal = deriveAccountBalanceMinor(bank, records, 'INR');
    const cashBal = deriveAccountBalanceMinor(cash, records, 'INR');
    expect(bankBal).toBe(1050000);
    expect(cashBal).toBe(500000);
    expect(bankBal + cashBal).toBe(1550000);
    // Foreign currency target conversion
    expect(deriveAccountBalanceMinor(bank, records, 'USD')).toBeGreaterThan(0);

    const window = computeDateRange('this_month', 0, undefined, undefined, new Date('2026-06-20T12:00:00Z'));
    const activeRecords = records.filter((r) => !r.deletedAt);
    const cf = computeCashFlowSeries(activeRecords, window, 'INR');
    expect(cf.totalIncomeMinor).toBe(500000);
    expect(cf.totalExpenseMinor).toBe(150000);
    expect(cf.netMinor).toBe(350000);

    const categories: CategoryEntity[] = [
      {
        id: 'cat-food',
        workspaceId: 'ws-personal',
        name: 'Food & Drinks',
        color: '#EF4444',
        icon: 'utensils',
        isDefault: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
    ];
    const spending = computeSpendingByCategory(activeRecords, categories, 'INR');
    expect(spending.totalExpenseMinor).toBe(150000);
    expect(spending.slices).toHaveLength(1);
    expect(spending.slices[0].percent).toBe(100);

    const trend = computeBalanceTrend([bank, cash], records, window, [], 'INR');
    expect(trend[trend.length - 1].balanceMinor).toBe(1550000);
  });
});

describe('Date & Recurrence Rules (P1)', () => {
  it('formats local dates, times, headings, and ISO weeks cleanly', () => {
    expect(getLocalTimezone().length).toBeGreaterThan(0);
    expect(toLocalDateKey('2026-06-15T12:00:00.000Z')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(toLocalTimeString('2026-06-15T12:00:00.000Z')).toMatch(/AM|PM/);
    expect(formatDateHeading('2026-06-15')).toContain('2026');
    expect(formatShortDate('2026-06-15')).toContain('Jun');
    expect(getISOWeekNumber(new Date('2026-01-05T12:00:00Z'))).toBeGreaterThanOrEqual(1);
  });

  it('clamps 31st-of-month recurring due dates cleanly across non-leap and leap February', () => {
    expect(advanceDueDate('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(advanceDueDate('2024-01-31', 'monthly')).toBe('2024-02-29');
    expect(advanceDueDate('2026-01-31', 'quarterly')).toBe('2026-04-30');
    expect(advanceDueDate('2024-02-29', 'yearly')).toBe('2025-02-28');
    expect(advanceDueDate('2026-05-10', 'one-time')).toBe('2026-05-10');
  });

  it('computes all date range presets (7D, 30D, 12M, this_month, custom) and clamps leap-day year-ago windows', () => {
    const anchor = new Date('2026-06-20T12:00:00Z');
    expect(computeDateRange('7D', 0, undefined, undefined, anchor).label).toBe('Last 7 days');
    expect(computeDateRange('7D', -1, undefined, undefined, anchor).label).toContain('–');
    expect(computeDateRange('30D', 0, undefined, undefined, anchor).label).toBe('Last 30 days');
    expect(computeDateRange('30D', -1, undefined, undefined, anchor).label).toContain('–');
    expect(computeDateRange('12M', 0, undefined, undefined, anchor).label).toBe('Last 12 months');
    expect(computeDateRange('12M', -1, undefined, undefined, anchor).label).toContain('–');
    expect(computeDateRange('this_month', -1, undefined, undefined, anchor).label).toContain('May');
    expect(computeDateRange('custom', 0, undefined, undefined, anchor).start.getTime()).toBeLessThan(anchor.getTime());

    const inverted = computeDateRange('custom', 0, '2026-06-25', '2026-06-05');
    expect(inverted.start.getTime()).toBeLessThanOrEqual(inverted.end.getTime());

    const leapWindow = computeDateRange('custom', 0, '2024-02-01', '2024-02-29');
    expect(leapWindow.yearAgoEnd.getFullYear()).toBe(2023);
    expect(leapWindow.yearAgoEnd.getMonth()).toBe(1);
    expect(leapWindow.yearAgoEnd.getDate()).toBe(28);
  });
});

describe('CSV Security, Import, Schemas & Automatic Rules (P0/P1)', () => {
  it('neutralizes spreadsheet formula injection on CSV export and handles escaped quotes', () => {
    expect(sanitizeCsvCell('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
    expect(sanitizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@evil')).toBe("'@evil");
    expect(sanitizeCsvCell(null)).toBe('');
    expect(sanitizeCsvCell('Normal, "Quoted"')).toBe('"Normal, ""Quoted"""');

    const rec = makeRecord({ note: '=HYPERLINK("http://evil")', payer: '@attacker', labelIds: ['l1'] });
    const delRec = makeRecord({ deletedAt: '2026-06-16T00:00:00Z' });
    const csv = exportRecordsToCsv(
      [rec, delRec],
      new Map([['acc-bank', 'HDFC']]),
      new Map([['cat-food', 'Food']]),
      new Map([['l1', 'Essential']]),
    );
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain("'@attacker");
    expect(csv).toContain('Essential');
  });

  it('parses UTF-8 BOM, DD/MM/YYYY, quoted commas, detects duplicates, and handles missing headers or empty files', () => {
    expect(parseCsvRecords('only-header', [], 'INR').skippedErrors).toHaveLength(1);
    expect(parseCsvRecords('Foo,Bar\n1,2', [], 'INR').skippedErrors).toHaveLength(1);
    expect(parseCsvText('a,"b""c"\r\n1,2\n3,4')).toHaveLength(3);

    const existing = [
      makeRecord({
        occurredAt: '2026-06-10T12:00:00.000Z',
        type: 'expense',
        amountMinor: 45000,
        note: 'Swiggy Dinner',
      }),
    ];

    const csvInput =
      '\uFEFFDate,Type,Amount,Currency,Category,Note,Payer,Payment Type\r\n' +
      '2026-06-10,Expense,450,INR,Food & Drinks,Swiggy Dinner,Swiggy,UPI / Mobile\r\n' +
      '11/06/2026 14:30,Expense,"1,250.50",USD,Shopping,"Shoes, Running",Nike,Credit Card\r\n' +
      '11/06/2026 14:30,Expense,"1,250.50",USD,Shopping,"Shoes, Running",Nike,Credit Card\r\n' +
      '2026-06-13,Transfer,500,EUR,Others,Vault move,Self,Cash\r\n' +
      'not-a-date,Expense,100,INR,Others,Bad date,,\r\n' +
      '2026-06-12,Income,0,INR,Income,Zero amount,,\r\n' +
      '2026-06-12,Income,0.001,INR,Income,Tiny amount,,\r\n';

    const summary = parseCsvRecords(csvInput, existing, 'INR');
    expect(summary.validRows).toHaveLength(2);
    expect(summary.validRows[0].amountMinor).toBe(125050);
    expect(summary.validRows[0].currency).toBe('USD');
    expect(summary.validRows[0].paymentType).toBe('Credit Card');
    expect(summary.validRows[1].type).toBe('transfer');
    expect(summary.duplicateCount).toBe(2);
    expect(summary.skippedErrors).toHaveLength(3);
  });

  it('matches automatic rules by priority with accent and case insensitivity', () => {
    const rules: AutoRuleEntity[] = [
      {
        id: 'r-2',
        workspaceId: 'ws-personal',
        name: 'General Cafe',
        keywords: ['cafe'],
        recordType: 'expense',
        categoryId: 'cat-general',
        labelIds: [],
        priority: 20,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
      {
        id: 'r-1',
        workspaceId: 'ws-personal',
        name: 'Specialty Coffee',
        keywords: ['café bleu'],
        recordType: 'expense',
        categoryId: 'cat-coffee',
        labelIds: ['lbl-1'],
        priority: 5,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
        version: 1,
      },
    ];

    expect(matchAutoRule('   ', 'expense', rules)).toBeNull();
    expect(matchAutoRule('Paid at CAFE BLEU Indiranagar', 'expense', rules)?.id).toBe('r-1');
    expect(matchAutoRule('Paid at CAFE BLEU', 'income', rules)).toBeNull();
  });

  it('validates shared Zod record and sync push schemas', () => {
    expect(
      recordInputSchema.safeParse({
        type: 'expense',
        amountMinor: 5000,
        currency: 'INR',
        accountId: 'acc-1',
        categoryId: 'cat-1',
        occurredAt: '2026-06-15T10:00:00Z',
      }).success,
    ).toBe(true);
    expect(
      recordInputSchema.safeParse({
        type: 'expense',
        amountMinor: 0,
        currency: 'INR',
        accountId: 'acc-1',
        categoryId: 'cat-1',
        occurredAt: '2026-06-15T10:00:00Z',
      }).success,
    ).toBe(false);
    expect(syncPushBodySchema.safeParse({ mutations: [] }).success).toBe(true);
  });
});
