import { z } from 'zod';

/**
 * Shared zod primitives, to stop re-declaring the same field validation
 * inline in every route schema (currency codes, ISO date strings, etc).
 */

/** 3-letter ISO currency code, e.g. 'KES', 'USD'. No default applied here -
 * callers that want KES as a default should do `currencyCodeSchema.default('KES')`. */
export const currencyCodeSchema = z.string().length(3);

/** A string that must parse as a valid date (not necessarily YYYY-MM-DD -
 * accepts anything `Date.parse` understands), used for entryDate/
 * reversalDate/reverseDate/transactionDate fields across b1-b4 routes. */
export const isoDateStringSchema = z.string().refine((d) => !isNaN(Date.parse(d)), 'Invalid date');

/**
 * Month-bounds helper: given a 'YYYY-MM' string, returns the inclusive
 * start date and the exclusive end date (first day of the following
 * month), correctly rolling over into the next year for December.
 *
 * Centralizes the month-math previously duplicated inside
 * BudgetsService (as a private method) and reimplemented ad-hoc elsewhere.
 */
export function getMonthBounds(month: string): { start: string; end: string } {
  const [yearStr, monthStr] = month.split('-');
  const year = parseInt(yearStr, 10);
  const mon = parseInt(monthStr, 10);
  const start = `${month}-01`;
  const nextMonth = mon === 12 ? 1 : mon + 1;
  const nextYear = mon === 12 ? year + 1 : year;
  const end = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
  return { start, end };
}

/**
 * Resolves an optional (startDate, endDate) query pair to concrete Date
 * objects, defaulting to "January 1st of the current year" through
 * "today" when omitted. This exact default-range logic was duplicated
 * across the balance-sheet/income-statement/cash-flow/equity-statement
 * report endpoints in b6Routes.ts.
 */
export function resolveDateRange(query: { startDate?: string; endDate?: string }): {
  startDate: Date;
  endDate: Date;
} {
  const today = new Date();
  const startOfYear = new Date(today.getFullYear(), 0, 1);
  return {
    startDate: query.startDate ? new Date(query.startDate) : startOfYear,
    endDate: query.endDate ? new Date(query.endDate) : today,
  };
}
