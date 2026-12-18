import type { AccountEntity, CurrencyCode, RecordEntity } from './types.ts';

/**
 * Offline-cached FX rates relative to INR (1 unit of currency in INR).
 * Stored as fixed deterministic rates for offline conversion; refreshed when online.
 */
export const DEFAULT_FX_TO_INR: Record<CurrencyCode, number> = {
  INR: 1,
  USD: 84.5,
  EUR: 91.2,
};

export const CURRENCY_META: Record<
  CurrencyCode,
  { symbol: string; name: string; locale: string; minorDigits: number }
> = {
  INR: { symbol: '₹', name: 'Indian Rupee', locale: 'en-IN', minorDigits: 2 },
  USD: { symbol: '$', name: 'US Dollar', locale: 'en-US', minorDigits: 2 },
  EUR: { symbol: '€', name: 'Euro', locale: 'de-DE', minorDigits: 2 },
};

/**
 * Half-up rounding to integer minor units (e.g. 0.005 -> 1 paise/cent).
 * Avoids JS floating point drift by rounding cleanly at boundary.
 */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  return sign * Math.floor(Math.abs(value) + 0.5 + 1e-10);
}

/**
 * Convert major decimal string/number input (e.g., "1234.56") to integer minor units.
 */
export function majorToMinor(major: number | string): number {
  const num = typeof major === 'string' ? Number(major.replace(/,/g, '').trim()) : major;
  if (!Number.isFinite(num)) return 0;
  return roundHalfUp(num * 100);
}

/**
 * Convert integer minor units to major numeric value for chart ticks/inputs.
 */
export function minorToMajor(minor: number): number {
  return minor / 100;
}

/**
 * Convert an integer minor amount from one currency to another using half-up rounding once.
 */
export function convertMinor(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
  overrideFromRateToInr?: number,
): number {
  if (from === to) return Math.trunc(amountMinor);
  const fromRate = overrideFromRateToInr && overrideFromRateToInr > 0 ? overrideFromRateToInr : fxToInr[from];
  const toRate = fxToInr[to];
  if (!fromRate || !toRate) return Math.trunc(amountMinor);
  const inrMinorExact = amountMinor * fromRate;
  return roundHalfUp(inrMinorExact / toRate);
}

/**
 * Signed delta a record applies to its own account (in the record's native currency minor units).
 */
export function getSignedRecordDeltaMinor(record: Pick<RecordEntity, 'type' | 'amountMinor' | 'transferDirection'>): number {
  if (record.type === 'income') return Math.abs(record.amountMinor);
  if (record.type === 'expense') return -Math.abs(record.amountMinor);
  // Transfer: two linked legs ('out' debits source, 'in' credits destination)
  if (record.transferDirection === 'in') return Math.abs(record.amountMinor);
  return -Math.abs(record.amountMinor);
}

/**
 * Derive an account's exact balance in the target display currency (or native account currency)
 * from openingBalanceMinor + signed sum of all non-deleted records.
 */
export function deriveAccountBalanceMinor(
  account: Pick<AccountEntity, 'id' | 'openingBalanceMinor' | 'currency'>,
  records: RecordEntity[],
  targetCurrency: CurrencyCode = account.currency,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
): number {
  const openingInTarget = convertMinor(account.openingBalanceMinor, account.currency, targetCurrency, fxToInr);
  let total = openingInTarget;

  for (const r of records) {
    if (r.deletedAt || r.accountId !== account.id) continue;
    const signedNative = getSignedRecordDeltaMinor(r);
    const converted =
      r.currency === targetCurrency
        ? signedNative
        : convertMinor(signedNative, r.currency, targetCurrency, fxToInr, r.fxRateAtEntry);
    total += converted;
  }
  return total;
}

/**
 * Single-pass O(accounts + records) balance derivation for all provided accounts.
 * Avoids scanning the entire records list once per account.
 */
export function deriveAllAccountBalancesMinor(
  accounts: Array<Pick<AccountEntity, 'id' | 'openingBalanceMinor' | 'currency'>>,
  records: RecordEntity[],
  targetCurrency: CurrencyCode,
  fxToInr: Record<CurrencyCode, number> = DEFAULT_FX_TO_INR,
): Map<string, number> {
  const balances = new Map<string, number>();
  for (const a of accounts) {
    balances.set(a.id, convertMinor(a.openingBalanceMinor, a.currency, targetCurrency, fxToInr));
  }
  for (const r of records) {
    if (r.deletedAt) continue;
    const current = balances.get(r.accountId);
    if (current === undefined) continue;
    const signedNative = getSignedRecordDeltaMinor(r);
    const converted =
      r.currency === targetCurrency
        ? signedNative
        : convertMinor(signedNative, r.currency, targetCurrency, fxToInr, r.fxRateAtEntry);
    balances.set(r.accountId, current + converted);
  }
  return balances;
}

/**
 * Format integer minor units using Intl.NumberFormat with Indian digit grouping for INR.
 */
export function formatMinor(
  amountMinor: number,
  currency: CurrencyCode,
  options?: { compact?: boolean; showSign?: boolean; hideDecimalsIfWhole?: boolean },
): string {
  const meta = CURRENCY_META[currency];
  const major = amountMinor / 100;
  const absMajor = Math.abs(major);
  const isNeg = amountMinor < 0;
  const signPrefix = isNeg ? '-' : options?.showSign && amountMinor > 0 ? '+' : '';

  if (options?.compact) {
    if (currency === 'INR') {
      if (absMajor >= 1_00_00_000) {
        return `${signPrefix}${meta.symbol}${(absMajor / 1_00_00_000).toFixed(2)}Cr`;
      }
      if (absMajor >= 1_00_000) {
        return `${signPrefix}${meta.symbol}${(absMajor / 1_00_000).toFixed(2)}L`;
      }
      if (absMajor >= 1_000) {
        return `${signPrefix}${meta.symbol}${(absMajor / 1_000).toFixed(1)}K`;
      }
    } else {
      if (absMajor >= 1_000_000) {
        return `${signPrefix}${meta.symbol}${(absMajor / 1_000_000).toFixed(2)}M`;
      }
      if (absMajor >= 1_000) {
        return `${signPrefix}${meta.symbol}${(absMajor / 1_000).toFixed(1)}K`;
      }
    }
  }

  const isWhole = Math.abs(amountMinor) % 100 === 0;
  const minFrac = options?.hideDecimalsIfWhole && isWhole ? 0 : 2;
  const formatted = getCachedCurrencyFormatter(currency, meta.locale, minFrac).format(absMajor);

  return `${signPrefix}${formatted}`;
}

const currencyFormatterCache = new Map<string, Intl.NumberFormat>();

function getCachedCurrencyFormatter(
  currency: CurrencyCode,
  locale: string,
  minFrac: number,
): Intl.NumberFormat {
  const key = `${currency}:${minFrac}`;
  let fmt = currencyFormatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: minFrac,
      maximumFractionDigits: 2,
    });
    currencyFormatterCache.set(key, fmt);
  }
  return fmt;
}

/**
 * Generate a monotonic, sortable UUIDv7 string (RFC 9562).
 */
let lastTs = 0;
let seq = 0;

export function generateUuidV7(): string {
  let now = Date.now();
  if (now === lastTs) {
    seq = (seq + 1) & 0xfff;
    if (seq === 0) now += 1;
  } else {
    lastTs = now;
    seq = Math.floor(Math.random() * 0x100);
  }

  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }

  // 48-bit big-endian Unix ms timestamp
  bytes[0] = (now / 2 ** 40) & 0xff;
  bytes[1] = (now / 2 ** 32) & 0xff;
  bytes[2] = (now / 2 ** 24) & 0xff;
  bytes[3] = (now / 2 ** 16) & 0xff;
  bytes[4] = (now / 2 ** 8) & 0xff;
  bytes[5] = now & 0xff;

  // version 7 + 12-bit sequence
  bytes[6] = 0x70 | ((seq >> 8) & 0x0f);
  bytes[7] = seq & 0xff;

  // variant 10xx
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
