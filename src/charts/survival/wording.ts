import { type Series } from '@core/chart/series';
import { formatFixed, formatPLabel, type NumberFormat } from '@core/format/numbers';
import type { Estimate } from '@core/stats/survival';
import type { GroupTest, SurvivalResult } from './compute';
import type { SurvivalSpec, TimeUnit } from './spec';

// What things are called, in one place for the figure, the results and the
// settings, so that they cannot disagree.

export const TEST_NAMES: Record<SurvivalResult['test'], { short: string; long: string }> = {
  logrank: { short: 'Log-rank', long: 'log-rank test' },
  gehan: { short: 'Gehan–Breslow', long: 'Gehan–Breslow (generalised Wilcoxon) test' },
  tarone: { short: 'Tarone–Ware', long: 'Tarone–Ware test' },
  peto: { short: 'Peto–Peto', long: 'Peto–Peto test' },
  gray: { short: 'Gray’s test', long: 'Gray’s test' }
};

export const HAZARD_NAMES: Record<SurvivalResult['hazard'], { short: string; long: string }> = {
  cox: { short: 'HR', long: 'hazard ratio' },
  cause: { short: 'csHR', long: 'cause-specific hazard ratio' },
  subdistribution: { short: 'sHR', long: 'subdistribution hazard ratio' }
};

/** Follow-up that never got as far as the quantity asked for. */
export const NOT_REACHED = 'NR';

/** Lower case for a word used inside a sentence, but not for "HIV" or "β". */
export const lower = (value: string): string => (/^[A-Z][a-z]/.test(value) ? value[0]!.toLowerCase() + value.slice(1) : value);

export const capital = (value: string): string => value.slice(0, 1).toUpperCase() + value.slice(1);

/** Whether an event code says what happened; "1" or "yes" does not. */
const isWord = (name: string): boolean => /\p{L}{3}/u.test(name) && !/^(yes|event|true|case)$/i.test(name.trim());

export const causeLabel = (series: Pick<Series, 'label' | 'name'>): string =>
  (series.label !== series.name || isWord(series.name) ? series.label : `Event ${series.name}`.trim());

export const unitName = (unit: TimeUnit | null, count = 2): string => (!unit ? '' : count === 1 ? unit.slice(0, -1) : unit);

export const timeTitle = (unit: TimeUnit | null): string => (unit ? `Time (${unit})` : 'Time');

export function valueTitle(spec: SurvivalSpec, causes: readonly Series[]): string {
  if (spec.kind === 'competing') {
    const main = causes[0];
    const named = main && !spec.allCauses && (main.label !== main.name || isWord(main.name)) ? ` of ${lower(main.label)}` : '';
    return `Cumulative incidence${named}${spec.percent ? ' (%)' : ''}`;
  }
  if (spec.direction === 'survival') return spec.percent ? 'Survival (%)' : 'Survival probability';
  return spec.percent ? 'Patients with the event (%)' : 'Probability of the event';
}

const joinInterval = (low: string, high: string, format: NumberFormat): string =>
  (format.interval === 'dash' ? `${low}–${high}` : format.interval === 'to' ? `${low} to ${high}` : `${low}${format.decimalMark === ',' ? ';' : ','} ${high}`);

/** Either end of an interval can be undefined, as when a median's upper limit was not reached. */
export function intervalText({ low, high }: Pick<Estimate, 'low' | 'high'>, decimals: number, format: NumberFormat, missing = NOT_REACHED): string {
  if (low < 0 || high < 0) return `${formatFixed(low, decimals, format)} to ${formatFixed(high, decimals, format)}`;
  return joinInterval(formatFixed(low, decimals, format) || missing, formatFixed(high, decimals, format) || missing, format);
}

/** No interval can be worked out, as without any event. A median that has a value always has one. */
const unknown = (e: Estimate): boolean => Number.isNaN(e.low) && Number.isNaN(e.high);

/** "24.1 (18.0–NR)", or just "NR". */
export const estimateText = (e: Estimate, decimals: number, format: NumberFormat, missing = NOT_REACHED): string =>
  (Number.isNaN(e.value) ? missing : unknown(e) ? formatFixed(e.value, decimals, format) : `${formatFixed(e.value, decimals, format)} (${intervalText(e, decimals, format, missing)})`);

/** One decimal for times, none once they run into the hundreds and two below 1. */
export const timeDecimals = (longest: number): number => (longest >= 200 ? 0 : longest < 2 ? 2 : 1);

export const percentLevel = (spec: SurvivalSpec): number => Math.round(spec.level * 100);

/** "Stratified log-rank *P* = 0.012" */
export function testLabel(test: GroupTest, result: SurvivalResult, format: NumberFormat): string {
  const name = TEST_NAMES[result.test].short;
  return `${result.strata > 1 ? `Stratified ${lower(name)}` : name} ${formatPLabel(test.p, format)}`;
}

/** "*P* for trend = 0.012" */
export const trendLabel = (test: GroupTest, format: NumberFormat): string => formatPLabel(test.p, format, `${format.pSymbol} for trend`);

export const medianName = (percent: number): string => (percent === 50 ? 'Median' : `Time to ${percent}%`);
