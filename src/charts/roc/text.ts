import { formatEstimate, formatFixed, formatPercent, type NumberFormat } from '@core/format/numbers';
import type { RocCurveResult, RocResult } from './compute';
import type { RocSpec } from './spec';

// How areas, cut-offs and fractions are written, in the figure and the results.

export const areaDecimals = (spec: RocSpec): number => spec.decimals ?? 2;

/** A sensitivity or similar: "0.81", or "81%" on a percentage axis. */
export const fraction = (value: number, spec: RocSpec, format: NumberFormat): string =>
  (spec.percent ? formatPercent(value, Math.max(0, areaDecimals(spec) - 2), format) : formatFixed(value, areaDecimals(spec), format));

export const levelText = (spec: RocSpec): string => `${Math.round(spec.level * 100)}% CI`;

/** "AUC", or what stands in its place. */
export const areaName = (spec: RocSpec, result: Pick<RocResult, 'curves'>): string => (isPartial(spec, result) ? 'Partial AUC' : 'AUC');

/** Whether the figure shows a part of the area; limits that make no sense give the whole one. */
export const isPartial = (spec: RocSpec, result: Pick<RocResult, 'curves'>): boolean =>
  spec.area === 'partial' && spec.partialTo > spec.partialFrom && result.curves.length > 0;

export function areaText(curve: RocCurveResult, spec: RocSpec, format: NumberFormat, { interval = spec.showInterval } = {}): string {
  const { value, low, high } = curve.area;
  const decimals = areaDecimals(spec);
  if (Number.isNaN(value)) return '–';
  return interval && !Number.isNaN(low) ? formatEstimate(value, low, high, { decimals }, format) : formatFixed(value, decimals, format);
}

const round = (value: number, places: number, up: boolean): number => {
  const scaled = Number((value * 10 ** places).toPrecision(14));
  return (up ? Math.ceil(scaled) : Math.floor(scaled)) / 10 ** places;
};

/**
 * The cut-off with as few decimals as leave every patient on the same side,
 * but at least three significant digits, so that a model's 0.4372819 reads 0.437.
 */
export function readableCutoff(curve: RocCurveResult): { value: number; decimals: number } {
  const { value, next } = curve.cutoff!;
  const { decimals } = curve;
  // A typed cut-off, or the lowest value of all, has no neighbour to keep away from.
  if (!Number.isFinite(next)) return { value, decimals: decimalsOf(value) };
  const lower = curve.data.direction === 'lower';
  const enough = Math.max(0, 2 - Math.floor(Math.log10(Math.abs(value) || 1)));
  for (let places = Math.min(enough, decimals); places < decimals; places += 1) {
    const rounded = round(value, places, lower);
    if (lower ? rounded < next : rounded > next) return { value: rounded, decimals: places };
  }
  return { value, decimals };
}

const decimalsOf = (value: number): number => /\.(\d+)$/.exec(String(value))?.[1]?.length ?? 0;

/** "≥0.21 µg/L" */
export function cutoffText(curve: RocCurveResult, format: NumberFormat): string {
  const { value, decimals } = readableCutoff(curve);
  return `${curve.data.direction === 'higher' ? '≥' : '≤'}${formatFixed(value, decimals, format)}${curve.unit ? `\u00A0${curve.unit}` : ''}`;
}

/** The lines of the label beside a marked cut-off. */
export function cutoffLabel(curve: RocCurveResult, spec: RocSpec, format: NumberFormat): string[] {
  const { sensitivity, specificity } = curve.cutoff!;
  const value = cutoffText(curve, format);
  const pair = format.decimalMark === ',' ? '; ' : ', ';
  switch (spec.cutoffLabel) {
    case 'none': return [];
    case 'value': return [value];
    case 'short': return [`${value} (${fraction(specificity, spec, format)}${pair}${fraction(sensitivity, spec, format)})`];
    case 'words': return [value, `Sensitivity ${fraction(sensitivity, spec, format)}`, `Specificity ${fraction(specificity, spec, format)}`];
  }
}
