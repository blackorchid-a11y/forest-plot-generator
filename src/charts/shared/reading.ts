import type { Issue } from '@core/chart/contract';
import { resolveSeries, type SeriesSettings } from '@core/chart/series';
import type { RowView, TableView } from '@core/data/dataset';
import { typedDecimals } from '@core/data/parse';
import type { Moments } from '@core/stats/compare';
import { tQuantile } from '@core/stats/distributions';
import { DEFAULT_STYLE } from '@core/style';

// Reading measurements, and published means with their spread, from a table.

/** The spread that comes with a published mean. */
export const SPREADS = ['sd', 'sem', 'ci'] as const;
export type Spread = (typeof SPREADS)[number];

/** Headings of a column that names the subjects; without them, patient numbers could be taken for values. */
export const SUBJECT_ALIASES = [
  'id', 'subject', 'patient', 'subjectid', 'patientid', 'participant', 'participantid', 'studyid', 'animal', 'pair', 'mouse', 'pt', 'ptid', 'patientno', 'patientnumber',
  'subjectno', 'subjectnumber', 'recordid', 'paciente', 'sujeto'
];

/** Groups that are shown, in the order wanted. */
export const visible = (names: readonly string[], settings: SeriesSettings): string[] =>
  resolveSeries(names, settings, DEFAULT_STYLE).filter((s) => !s.hidden).map((s) => s.name);

/** Whether an optional column holds anything: one left blank throughout is as good as none. */
export const isFilled = (table: TableView, role: string): boolean => table.has(role) && table.rows.some((row) => row.text(role));

export class Reader {
  /** Most decimals typed in a value. */
  decimals = 0;
  constructor(private readonly issues: Issue[], private readonly log: boolean) {}

  complain(row: RowView, message: string, role?: string): void {
    this.issues.push({ severity: 'warning', message: `Row ${row.index + 1}: ${message}`, rowId: row.id, role });
  }

  /** The number in a cell, or null when it is blank or no use. `flag` marks a column, which only makes sense for a role with one column. */
  number(row: RowView, role: string, nth = 0, flag: string | undefined = role): number | null {
    const typed = row.number(role, nth);
    if (typed.bad) this.complain(row, `“${row.text(role, nth)}” is not a number.`, flag);
    if (typed.bound) {
      this.complain(row, `“${row.text(role, nth)}” is a limit and not a value, so it is left out.`, flag);
      return null;
    }
    if (typed.value !== null) this.decimals = Math.max(this.decimals, typedDecimals(row.text(role, nth)));
    return typed.value;
  }

  /** Whether the axis can show a value. */
  fits(row: RowView, value: number, role?: string): boolean {
    if (!this.log || value > 0) return true;
    this.complain(row, `${value} cannot be shown on a logarithmic axis, so it is left out.`, role);
    return false;
  }

  /** N and SD for a mean that was typed in, worked out from its SEM or interval when need be. */
  moments(row: RowView, mean: number, spread: Spread, level: number): Moments {
    const out: Moments = { n: NaN, mean, sd: NaN };
    const n = this.number(row, 'n');
    if (n !== null) {
      if (n >= 1 && Number.isInteger(n)) out.n = n;
      else this.complain(row, 'N has to be a whole number of 1 or more.', 'n');
    }
    if (spread === 'ci') {
      const low = this.number(row, 'low');
      const high = this.number(row, 'high');
      if (low === null || high === null) return out;
      if (!(low <= mean && mean <= high)) {
        this.complain(row, 'the mean has to lie between the lower and upper limit.', 'mean');
        return out;
      }
      // The other way round from a t interval, which is how a mean's interval is made.
      if (out.n > 1) out.sd = ((high - low) / 2 / tQuantile((1 + level) / 2, out.n - 1)) * Math.sqrt(out.n);
      if (Math.abs(high - mean - (mean - low)) > (high - low) * 0.1) {
        this.complain(row, 'the mean is not in the middle of its interval, so the SD calculated from it is rough.', 'low');
      }
      return out;
    }
    const typed = this.number(row, spread);
    if (typed === null) return out;
    if (typed < 0) this.complain(row, `${spread.toUpperCase()} cannot be below 0.`, spread);
    else out.sd = spread === 'sd' ? typed : typed * Math.sqrt(out.n);
    return out;
  }
}
