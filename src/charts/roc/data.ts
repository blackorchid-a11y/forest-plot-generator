import { type Direction, type Roc, rocCurve } from '@core/stats/roc';

/** The patients behind a curve, by row of the table. */
export interface CurveData {
  name: string;
  /** Column and group of patients that the curve is about. */
  marker: string;
  group: string;
  cases: number[];
  controls: number[];
  /** Test result in every row of the table. */
  values: (number | null)[];
  direction: Direction;
}

/** The curve of some of the patients. */
export const curveOver = (data: CurveData, cases: readonly number[], controls: readonly number[]): Roc | null =>
  rocCurve(cases.map((i) => data.values[i]!), controls.map((i) => data.values[i]!), data.direction);

const same = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
export const samePatients = (a: CurveData, b: CurveData): boolean => same(a.cases, b.cases) && same(a.controls, b.controls);

const VAGUE = /^(outcome|disease|diagnosis|status|case|event|class|label|target|condition|response|gold ?standard|reference( standard)?|truth|disease ?status|y|enfermedad|diagn[oó]stico)\W*\d*$/i;

/** What the patients have, from the heading of the outcome column: "Myocardial infarction" → "myocardial infarction". */
export function diseaseName(heading: string): string {
  const name = heading.trim();
  if (!name || VAGUE.test(name)) return 'the disease';
  return /^[A-Z][a-z]+(\s|$)/.test(name) && !/['’]s\b/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name;
}
