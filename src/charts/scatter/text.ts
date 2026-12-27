import { formatCount, formatFixed, formatInterval, formatPLabel, formatPValue, formatSignificant, MINUS, type NumberFormat } from '@core/format/numbers';
import type { CorrelationMethod } from '@core/stats/correlation';
import type { PointSet, ScatterResult } from './compute';
import { comparisonOf, type Curve } from './fit';
import type { FitShape, ScatterSpec } from './spec';

export const SYMBOLS: Record<CorrelationMethod, string> = { pearson: '*r*', spearman: '*r*~s~', kendall: 'τ' };

export const CORRELATION_NAMES: Record<CorrelationMethod, string> = {
  pearson: 'Pearson’s correlation', spearman: 'Spearman’s rank correlation', kendall: 'Kendall’s rank correlation'
};

export const FIT_NAMES: Record<FitShape, string> = {
  linear: 'Straight line', quadratic: 'Quadratic curve', cubic: 'Cubic curve', loess: 'LOESS curve', deming: 'Deming regression', passing: 'Passing–Bablok regression'
};

/** Two decimals, or as many as show that a correlation is not quite 1. */
export function coefficient(r: number, format: NumberFormat): string {
  let decimals = 2;
  while (decimals < 6 && Math.abs(r) < 1 && Math.abs(Number(r.toFixed(decimals))) === 1) decimals += 1;
  return formatFixed(r, decimals, format);
}

export const slopeP = (curve: Curve | null): number | null => curve?.polynomial?.p ?? null;

/** "y = 1.24 + 0.35x − 0.012x²", with the logarithms that were fitted. */
export function equation(curve: Curve, result: Pick<ScatterResult, 'logX' | 'logY'>, format: NumberFormat): string | null {
  const values = curve.polynomial?.coefficients.map((c) => c.value) ?? (comparisonOf(curve) && [comparisonOf(curve)!.intercept, comparisonOf(curve)!.slope]);
  if (!values) return null;
  const digits = (v: number) => formatSignificant(Math.abs(v), 3, format);
  // A long equation only breaks before a plus or minus sign.
  let out = `${result.logY ? 'log~10~\u00A0' : ''}*y* = ${values[0]! < 0 ? MINUS : ''}${digits(values[0]!)}`;
  const x = result.logX ? (power: number) => `\u00A0×\u00A0${power > 1 ? '(' : ''}log~10~\u00A0*x*${power > 1 ? `)^${power}^` : ''}` 
    // The thin space also lets the markup see where the italic starts.
    : (power: number) => `\u2009*x*${power > 1 ? `^${power}^` : ''}`;
  values.slice(1).forEach((v, i) => { out += ` ${v < 0 ? MINUS : '+'}\u00A0${digits(v)}${x(i + 1)}`; });
  return out;
}

function setLines(set: PointSet, result: ScatterResult, spec: ScatterSpec, format: NumberFormat): string[] {
  const { text } = spec;
  const first: string[] = [];
  const second: string[] = [];
  const c = set.correlation;
  if (text.r && c) {
    const interval = text.ci && Number.isFinite(c.low) ? ` (${Math.round(spec.level * 100)}% CI ${formatInterval(c.low, c.high, { decimals: 2, brackets: 'none' }, format)})` : '';
    first.push(`${SYMBOLS[c.method]} = ${coefficient(c.r, format)}${interval}`);
  }
  const p = c?.p ?? slopeP(set.curve);
  if (text.p && p !== null) first.push(formatPLabel(p, format));
  if (text.equation && set.curve) {
    const e = equation(set.curve, result, format);
    if (e) second.push(e);
  }
  const fit = set.curve?.polynomial;
  if (text.r2 && fit && Number.isFinite(fit.r2)) second.push(`*R*^2^ = ${coefficient(fit.r2, format)}`);
  if (text.n) (first.length ? first : second).push(`*n* = ${formatCount(set.n)}`);
  const join = format.decimalMark === ',' ? '; ' : ', ';
  return [first, second].filter((l) => l.length).map((l) => l.join(join));
}

/** The results written in the figure; each group's follow its name. */
export function statLines(result: ScatterResult, spec: ScatterSpec, label: (group: string) => string, format: NumberFormat): string[] {
  const lines = result.sets.flatMap((set) => {
    const own = setLines(set, result, spec, format);
    return set.group === null || !own.length ? own : [`${label(set.group)}: ${own.join('; ')}`];
  });
  if (result.partial) {
    if (spec.text.r) lines.push(`Adjusted *r* = ${coefficient(result.partial.test.r, format)}, ${formatPLabel(result.partial.test.p, format)}`);
  }
  if (result.comparison && spec.text.slopes) lines.push(`Equal slopes: ${formatPLabel(result.comparison.slopes.p, format)}`);
  return lines;
}

export const pText = (p: number | null | undefined, format: NumberFormat): string => (p === null || p === undefined ? '' : formatPValue(p, format));
