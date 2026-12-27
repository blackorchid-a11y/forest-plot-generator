import { formatCount, formatFixed, formatInterval, formatPValue, type NumberFormat } from '@core/format/numbers';
import type { ForestResult, ForestRow, PooledRow } from './compute';
import { type ColumnKey, type ColumnSetting, type ForestSpec, measureShort } from './spec';

// The text columns either side of the plot: which there are, what heads them
// and what each row shows.

/** A cell may be split so that rows line up on the split, e.g. "12" | "/120". */
export interface Cell {
  left?: string;
  text: string;
}

export interface ColumnDef {
  key: string;
  side: 'left' | 'right';
  /** Automatic heading. */
  heading: string;
  /** Heading in use. */
  title: string;
  align: 'start' | 'end';
  show: boolean;
  /** Name for the settings list, where headings such as "n/N" say too little. */
  name: string;
}

const builtIn = (spec: ForestSpec, result: Pick<ForestResult, 'extraTitles'> & { hasP: boolean; hasN: boolean }): Omit<ColumnDef, 'title'>[] => {
  const pooling = spec.analysis === 'pool';
  const percent = `${Math.round(spec.level * 100)}% CI`;
  const columns: Omit<ColumnDef, 'title'>[] = [{
    key: 'label', side: 'left', align: 'start', show: true, name: 'Name',
    heading: spec.analysis !== 'none' ? 'Study' : spec.interaction || spec.input !== 'estimates' ? 'Subgroup' : 'Variable'
  }];
  if (spec.input === 'counts') {
    columns.push({ key: 'events1', side: 'left', align: 'start', show: true, name: `Events, ${spec.arm1}`, heading: `${spec.arm1}\n*n*/*N*` });
    columns.push({ key: 'events2', side: 'left', align: 'start', show: true, name: `Events, ${spec.arm2}`, heading: `${spec.arm2}\n*n*/*N*` });
  }
  if (spec.input === 'means') {
    columns.push({ key: 'mean1', side: 'left', align: 'start', show: true, name: `Mean, ${spec.arm1}`, heading: `${spec.arm1}\nMean (SD), *n*` });
    columns.push({ key: 'mean2', side: 'left', align: 'start', show: true, name: `Mean, ${spec.arm2}`, heading: `${spec.arm2}\nMean (SD), *n*` });
  }
  columns.push({ key: 'n', side: 'left', align: 'end', show: result.hasN && spec.input === 'estimates', name: 'Participants', heading: '*N*' });
  for (const extra of result.extraTitles) {
    columns.push({ key: `extra:${extra.id}`, side: 'left', align: 'start', show: true, name: extra.name, heading: extra.name });
  }
  columns.push({ key: 'estimate', side: 'right', align: 'start', show: true, name: 'Estimate and interval', heading: `${measureShort(spec)} (${percent})` });
  columns.push({
    key: 'p', side: 'right', align: 'start', name: 'P value', heading: '*P*',
    show: spec.input === 'estimates' && spec.analysis === 'none' && result.hasP
  });
  columns.push({ key: 'weight', side: 'right', align: 'end', show: pooling, name: 'Weight', heading: 'Weight' });
  columns.push({ key: 'interaction', side: 'right', align: 'start', show: spec.interaction, name: 'P for interaction', heading: '*P* for\ninteraction' });
  return columns;
};

export const columnInputs = (result: ForestResult): { extraTitles: ForestResult['extraTitles']; hasP: boolean; hasN: boolean } => {
  const rows = result.sections.flatMap((s) => s.rows);
  return { extraTitles: result.extraTitles, hasP: rows.some((r) => r.p !== null), hasN: rows.some((r) => r.n !== null) };
};

/** All columns in display order, with the user's settings applied. */
export function forestColumns(spec: ForestSpec, result: ForestResult): ColumnDef[] {
  const defaults = builtIn(spec, columnInputs(result));
  const byKey = new Map(defaults.map((c) => [c.key, c]));
  const apply = (column: Omit<ColumnDef, 'title'>, setting?: ColumnSetting): ColumnDef => ({
    ...column,
    side: column.key === 'label' ? 'left' : setting?.side ?? column.side,
    title: setting?.title.trim() ? setting.title : column.heading,
    show: setting ? setting.show : column.show
  });
  const out: ColumnDef[] = [];
  const settings = new Map(spec.columns.map((s) => [s.key, s]));
  // Touched columns come in the user's order; the rest keep their usual place
  // after the column that normally precedes them.
  for (const setting of spec.columns) {
    const column = byKey.get(setting.key);
    if (column) out.push(apply(column, setting));
  }
  defaults.forEach((column, i) => {
    if (settings.has(column.key)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j -= 1) {
      const found = out.findIndex((c) => c.key === defaults[j]!.key);
      if (found >= 0) { at = found + 1; break; }
    }
    out.splice(at, 0, apply(column));
  });
  return out;
}

const pCell = (p: number, bound: '<' | '>' | null, format: NumberFormat): Cell => {
  const value = bound ? `${bound}${formatFixed(p, p < 0.01 ? 3 : 2, format)}` : formatPValue(p, format);
  return /^[<>]/.test(value) ? { left: value[0], text: value.slice(1) } : { left: '', text: value };
};

export function studyCell(key: string, row: ForestRow, spec: ForestSpec, result: ForestResult, format: NumberFormat): Cell {
  const { decimals } = result;
  switch (key as ColumnKey) {
    case 'label':
      return { text: row.label };
    case 'events1':
      return row.counts ? { left: formatCount(row.counts.e1), text: `/${formatCount(row.counts.n1)}` } : { text: '' };
    case 'events2':
      return row.counts ? { left: formatCount(row.counts.e2), text: `/${formatCount(row.counts.n2)}` } : { text: '' };
    case 'mean1':
      return row.means ? meanCell(row.means.m1, row.means.sd1, row.means.n1, result.meanDecimals, format) : { text: '' };
    case 'mean2':
      return row.means ? meanCell(row.means.m2, row.means.sd2, row.means.n2, result.meanDecimals, format) : { text: '' };
    case 'n':
      return { text: row.n === null ? '' : formatCount(row.n) };
    case 'estimate':
      if (row.reference) return { text: `${formatFixed(result.ratio ? 1 : 0, decimals, format)} (reference)` };
      return row.interval ? estimateCell(row.interval, decimals, format) : { text: 'Not estimable' };
    case 'p':
      return row.p === null ? { text: '' } : pCell(row.p, row.pBound, format);
    case 'weight':
      return { text: row.weight === null || row.summary || spec.analysis !== 'pool' ? '' : `${formatFixed(row.weight, 1, format)}%` };
    case 'interaction':
      return { text: '' };
    default: {
      const index = result.extraTitles.findIndex((e) => `extra:${e.id}` === key);
      return { text: index >= 0 ? row.extras[index] ?? '' : '' };
    }
  }
}

const meanCell = (m: number, sd: number, n: number, places: number, format: NumberFormat): Cell => ({
  left: formatFixed(m, places, format), text: ` (${formatFixed(sd, places, format)}), ${formatCount(n)}`
});

export const estimateCell = (
  interval: { value: number; low: number; high: number }, decimals: number, format: NumberFormat
): Cell => ({
  left: formatFixed(interval.value, decimals, format),
  text: ` ${formatInterval(interval.low, interval.high, { decimals }, format)}`
});

export function pooledCell(
  key: string, row: PooledRow, result: ForestResult, format: NumberFormat, { weight, label }: { weight: number | null; label: string }
): Cell {
  switch (key as ColumnKey) {
    case 'label':
      return { text: label };
    case 'events1':
      return row.counts ? { left: formatCount(row.counts.e1), text: `/${formatCount(row.counts.n1)}` } : { text: '' };
    case 'events2':
      return row.counts ? { left: formatCount(row.counts.e2), text: `/${formatCount(row.counts.n2)}` } : { text: '' };
    case 'n':
      return { text: row.n === null ? '' : formatCount(row.n) };
    case 'estimate':
      return estimateCell(row.interval, result.decimals, format);
    case 'p':
      return pCell(row.pooled.p, null, format);
    case 'weight':
      return { text: weight === null ? '' : `${formatFixed(weight, 1, format)}%` };
    default:
      return { text: '' };
  }
}
