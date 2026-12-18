import type { DateRangePreset, RecurrenceFrequency } from './types.ts';

export function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

/**
 * Format an ISO UTC timestamp as YYYY-MM-DD in the user's local timezone.
 */
export function toLocalDateKey(isoUtc: string): string {
  const d = new Date(isoUtc);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const TIME_FMT = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const HEADING_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

const SHORT_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
});

const MONTH_YEAR_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
});

export function toLocalTimeString(isoUtc: string): string {
  const d = new Date(isoUtc);
  return TIME_FMT.format(d);
}

export function formatDateHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return HEADING_DATE_FMT.format(dt);
}

export function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return SHORT_DATE_FMT.format(dt);
}

export function formatMonthYear(date: Date): string {
  return MONTH_YEAR_FMT.format(date);
}

export function getDaysInMonth(year: number, monthZeroIndexed: number): number {
  return new Date(year, monthZeroIndexed + 1, 0).getDate();
}

/**
 * Advance a YYYY-MM-DD due date cleanly by recurrence frequency.
 * Clamps day-of-month to the last day of shorter months (e.g., Jan 31 -> Feb 28/29).
 */
export function advanceDueDate(dueDate: string, frequency: RecurrenceFrequency): string {
  if (frequency === 'one-time') return dueDate;
  const [year, month, day] = dueDate.split('-').map(Number);
  const monthsToAdd = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const totalMonths = (month - 1) + monthsToAdd;
  const targetYear = year + Math.floor(totalMonths / 12);
  const targetMonthZero = totalMonths % 12;
  const maxDay = getDaysInMonth(targetYear, targetMonthZero);
  const clampedDay = Math.min(day, maxDay);
  return `${targetYear}-${String(targetMonthZero + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export interface DateRangeWindow {
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
  yearAgoStart: Date;
  yearAgoEnd: Date;
  label: string;
}

/**
 * Compute start/end boundaries plus previous period and same-period-last-year windows
 * (handling leap days cleanly).
 */
export function computeDateRange(
  preset: DateRangePreset,
  offsetSteps: number,
  customStart?: string,
  customEnd?: string,
  anchorNow: Date = new Date(),
): DateRangeWindow {
  const todayEnd = new Date(
    anchorNow.getFullYear(),
    anchorNow.getMonth(),
    anchorNow.getDate(),
    23,
    59,
    59,
    999,
  );

  let start: Date;
  let end: Date;
  let label = '';

  if (preset === 'this_month') {
    const baseMonth = anchorNow.getMonth() + offsetSteps;
    start = new Date(anchorNow.getFullYear(), baseMonth, 1, 0, 0, 0, 0);
    end = new Date(start.getFullYear(), start.getMonth() + 1, 0, 23, 59, 59, 999);
    label = offsetSteps === 0 ? 'This month' : MONTH_YEAR_FMT.format(start);
  } else if (preset === '7D') {
    end = new Date(todayEnd.getTime() + offsetSteps * 7 * 86400000);
    start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6, 0, 0, 0, 0);
    label = offsetSteps === 0 ? 'Last 7 days' : `${formatShortDate(toLocalDateKey(start.toISOString()))} – ${formatShortDate(toLocalDateKey(end.toISOString()))}`;
  } else if (preset === '30D') {
    end = new Date(todayEnd.getTime() + offsetSteps * 30 * 86400000);
    start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 29, 0, 0, 0, 0);
    label = offsetSteps === 0 ? 'Last 30 days' : `${formatShortDate(toLocalDateKey(start.toISOString()))} – ${formatShortDate(toLocalDateKey(end.toISOString()))}`;
  } else if (preset === '12M') {
    const targetEndMonth = anchorNow.getMonth() + offsetSteps * 12;
    end = new Date(anchorNow.getFullYear(), targetEndMonth + 1, 0, 23, 59, 59, 999);
    start = new Date(end.getFullYear(), end.getMonth() - 11, 1, 0, 0, 0, 0);
    label = offsetSteps === 0 ? 'Last 12 months' : `${start.getFullYear()} – ${end.getFullYear()}`;
  } else {
    const sRaw = customStart ? new Date(`${customStart}T00:00:00`) : new Date(todayEnd.getTime() - 29 * 86400000);
    const eRaw = customEnd ? new Date(`${customEnd}T23:59:59.999`) : todayEnd;
    if (sRaw.getTime() <= eRaw.getTime()) {
      start = sRaw;
      end = eRaw;
    } else {
      start = new Date(eRaw.getFullYear(), eRaw.getMonth(), eRaw.getDate(), 0, 0, 0, 0);
      end = new Date(sRaw.getFullYear(), sRaw.getMonth(), sRaw.getDate(), 23, 59, 59, 999);
    }
    label = `${formatShortDate(toLocalDateKey(start.toISOString()))} – ${formatShortDate(toLocalDateKey(end.toISOString()))}`;
  }

  let prevStart: Date;
  let prevEnd: Date;
  if (preset === 'this_month') {
    prevStart = new Date(start.getFullYear(), start.getMonth() - 1, 1, 0, 0, 0, 0);
    prevEnd = new Date(prevStart.getFullYear(), prevStart.getMonth() + 1, 0, 23, 59, 59, 999);
  } else {
    const spanMs = end.getTime() - start.getTime() + 1;
    prevEnd = new Date(start.getTime() - 1);
    prevStart = new Date(prevEnd.getTime() - spanMs + 1);
  }

  // Same period a year ago (clamping Feb 29 -> Feb 28 cleanly)
  const yStartDay = Math.min(start.getDate(), getDaysInMonth(start.getFullYear() - 1, start.getMonth()));
  const yEndDay = Math.min(end.getDate(), getDaysInMonth(end.getFullYear() - 1, end.getMonth()));
  const yearAgoStart = new Date(start.getFullYear() - 1, start.getMonth(), yStartDay, 0, 0, 0, 0);
  const yearAgoEnd = new Date(end.getFullYear() - 1, end.getMonth(), yEndDay, 23, 59, 59, 999);

  return { start, end, prevStart, prevEnd, yearAgoStart, yearAgoEnd, label };
}

export function getISOWeekNumber(date: Date): number {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}
