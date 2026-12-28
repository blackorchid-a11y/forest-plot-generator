import { parseBinary, parseInterval } from './parse';
import { parseCount } from './read';

// What the cells of a column look like, for matching columns to a graph.

export interface ColumnFacts {
  /** Simplified heading: lower case, letters and digits only. */
  name: string;
  /** The same without what stands in brackets, such as a unit. */
  bare: string;
  empty: boolean;
  numeric: boolean;
  /** Only whole numbers from 0. */
  whole: boolean;
  /** Different values. */
  distinct: number;
  /** Some values come back, as the names of groups do. */
  repeats: boolean;
  /** Two values, such as yes and no or 0 and 1. */
  twoValues: boolean;
  /** Numbers the rows or the patients, so it is never a measurement. */
  counter: boolean;
}

export const normaliseHeader = (header: string): string => header
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const isNumeric = (cell: string): boolean => parseCount(cell).value !== null || parseInterval(cell) !== null;

const COUNTER = /^(id|no|nr|num|number|row|index|case|mrn|(study|patient|subject|participant|record|case|person|animal)s?(id|no|nr|num|number|code)?|(pt|ptid|paciente|sujeto|numero))$/;

export function columnFacts(heading: string, cells: readonly string[]): ColumnFacts {
  const filled = cells.map((c) => c.trim()).filter(Boolean);
  const values = filled.map((c) => parseCount(c).value);
  const different = new Set(filled.map((c) => c.toLowerCase()));
  const numeric = filled.length > 0 && filled.filter(isNumeric).length >= filled.length * 0.6;
  const whole = numeric && values.every((v) => v !== null && Number.isInteger(v) && v >= 0);
  const name = normaliseHeader(heading);
  // Without a heading, 1, 2, 3… numbers the rows. With one, it could be a day or a dose.
  const inOrder = (name === '' || /^column\d+$/.test(name)) && whole && filled.length > 2 && values.every((v, i) => i === 0 || v === values[i - 1]! + 1);
  return {
    name, bare: normaliseHeader(heading.replace(/[([{].*$/, '')), empty: filled.length === 0, numeric, whole, distinct: different.size,
    repeats: different.size < filled.length, twoValues: different.size === 2 && filled.length > 2 && (whole || filled.every((c) => parseBinary(c) !== null) || !numeric),
    counter: COUNTER.test(name) || inOrder
  };
}
