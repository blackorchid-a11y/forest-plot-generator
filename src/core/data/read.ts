import type { RowView } from './dataset';
import { parseNumber } from './parse';

/** "1,204" is ambiguous in general, but not where only whole numbers make sense, such as a number of patients. */
export const parseCount = (raw: string) => parseNumber(/^\s*\d{1,3}(,\d{3})+\s*$/.test(raw) ? raw.replace(/,/g, '') : raw);

/**
 * The number in a cell and what is wrong with it, if anything. A limit such as
 * "<5" is not a value: only P values may be read with row.number() instead.
 */
export function readNumber(row: RowView, role: string, { nth = 0, count = false } = {}): { value: number | null; problem: string | null } {
  const text = row.text(role, nth);
  const { value, bound, bad } = count ? parseCount(text) : row.number(role, nth);
  if (bad) return { value: null, problem: `“${text}” is not a number.` };
  if (bound) return { value: null, problem: `“${text}” is a limit and not a value, so it is left out.` };
  return { value, problem: null };
}
