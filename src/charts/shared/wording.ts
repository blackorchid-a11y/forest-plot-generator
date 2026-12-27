import { formatFixed, formatPLabel, type NumberFormat } from '@core/format/numbers';
import { plainText } from '@core/text/rich';

// Short texts about tests that several graphs use.

/** Stars as most journals use them. */
export const stars = (p: number, symbol = '*'): string => (p < 0.05 ? symbol.repeat(p < 0.0001 ? 4 : p < 0.001 ? 3 : p < 0.01 ? 2 : 1) : 'ns');

/** "P < 0.05" as plain text, in the journal's style. */
export const limitText = (relation: '<' | '≥', limit: number, format: NumberFormat): string => {
  const value = String(limit).replace(format.leadingZeroP ? /^$/ : /^0/, '').replace('.', format.decimalMark);
  return `${plainText(format.pSymbol)} ${relation} ${value}`;
};

/** The threshold that goes with a confidence level: 0.05 for 95%. Intervals of 90% do not make P < 0.1 a finding. */
const threshold = (level: number): number => Math.min(0.05, Number((1 - level).toFixed(2)));
export const thresholdText = (level: number, format: NumberFormat): string => limitText('<', threshold(level), format);

/** What the stars mean. The backslashes keep them from being read as bold text. */
export const starKey = (format: NumberFormat, symbol = '*'): string =>
  [0.05, 0.01, 0.001, 0.0001].map((v, i) => `${`\\${symbol}`.repeat(i + 1)} ${limitText('<', v, format)}`).join('; ');

export const isSignificant = (p: number, level: number): boolean => p < threshold(level) - 1e-12;

export const formatDf = (df: number, decimals: number, format: NumberFormat): string => formatFixed(df, Math.abs(df - Math.round(df)) < 1e-9 ? 0 : decimals, format);

/** "*F*(2, 57) = 8.21" or "χ²(2) = 9.3". */
export const statisticText = (t: { statistic: number; df1: number; df2: number | null }, format: NumberFormat): string => {
  const mark = format.decimalMark === ',' ? ';' : ',';
  const df = (v: number) => formatDf(v, 1, format);
  return `${t.df2 === null ? `χ²(${df(t.df1)})` : `*F*(${df(t.df1)}${mark} ${df(t.df2)})`} = ${formatFixed(t.statistic, 2, format)}`;
};

/** "Dose" in the middle of a sentence is "dose", but "CKD stage" stays. */
export const lower = (value: string): string => (/^[A-Z][^A-Z]/.test(value) || /^[A-Z]$/.test(value) ? value[0]!.toLowerCase() + value.slice(1) : value);

/** Keeps "*P* < 0.001" on one line. */
export const together = (text: string): string => text.replace(/ /g, '\u00A0');

export const pTogether = (p: number, format: NumberFormat): string => together(formatPLabel(p, format));
