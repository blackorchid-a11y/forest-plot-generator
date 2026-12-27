import type { BaseResult, Issue } from '@core/chart/contract';
import type { RowView, TableView } from '@core/data/dataset';
import { typedDecimals } from '@core/data/parse';
import { normalTwoSided } from '@core/stats/distributions';
import {
  type Effect, effectFromCounts, effectFromInterval, effectFromMeans, pool, type Pooled, type PoolingMethod, type PoolOptions,
  subgroupDifference, type SubgroupTest, type TwoByTwo, type TwoMeans
} from '@core/stats/meta';
import { type ForestSpec, isRatioMeasure } from './spec';

/** An estimate on the scale it is shown on (ratios not logged). */
export interface Interval {
  value: number;
  low: number;
  high: number;
}

export interface ForestRow {
  id: string;
  label: string;
  section: string;
  /** Null when the row's numbers cannot be used; the row is still listed. */
  interval: Interval | null;
  effect: Effect | null;
  p: number | null;
  pBound: '<' | '>' | null;
  weight: number | null;
  n: number | null;
  counts: TwoByTwo | null;
  means: TwoMeans | null;
  extras: string[];
  summary: boolean;
  bold: boolean;
  color: string | null;
  interaction: number | null;
}

export interface PooledRow {
  pooled: Pooled;
  interval: Interval;
  prediction: { low: number; high: number } | null;
  n: number | null;
  counts: TwoByTwo | null;
}

export interface ForestSection {
  name: string;
  rows: ForestRow[];
  pooled: PooledRow | null;
  interaction: { p: number; test: SubgroupTest | null } | null;
}

export interface ForestResult extends BaseResult {
  ratio: boolean;
  nullValue: number;
  sections: ForestSection[];
  overall: PooledRow | null;
  subgroupTest: SubgroupTest | null;
  /** Decimals for estimates: as typed, or 2 for calculated ones. */
  decimals: number;
  /** Decimals for group means and SDs, as typed. */
  meanDecimals: number;
  studyCount: number;
  /** Method in use, which can differ from the one asked for. */
  method: PoolingMethod;
  extraTitles: { id: string; name: string }[];
}

const nullFor = (ratio: boolean) => (ratio ? 1 : 0);

function readRow(row: RowView, spec: ForestSpec, ratio: boolean, extraCount: number, issues: Issue[]): ForestRow {
  const name = row.text('label');
  const shown = name || `Row ${row.index + 1}`;
  const complain = (message: string, role?: string) => issues.push({ severity: 'warning', message: `${shown}: ${message}`, rowId: row.id, role });
  const out: ForestRow = {
    id: row.id, label: name, section: row.text('subgroup'), interval: null, effect: null, p: null, pBound: null, weight: null, n: null,
    counts: null, means: null, extras: Array.from({ length: extraCount }, (_, i) => row.text('extra', i)),
    summary: Boolean(row.format.summary), bold: Boolean(row.format.bold), color: row.format.color ?? null, interaction: null
  };
  const read = (role: string): number | null => {
    const cell = row.number(role);
    if (cell.bad) complain(`“${row.text(role)}” is not a number.`, role);
    return cell.value;
  };
  const back = (effect: Effect): Interval => {
    // Intervals from raw data use the same level as the rest of the figure.
    const f = ratio ? Math.exp : (x: number) => x;
    const half = zFor(spec.level) * Math.sqrt(effect.v);
    return { value: f(effect.y), low: f(effect.y - half), high: f(effect.y + half) };
  };
  const interactionCell = row.number('pInteraction');
  out.interaction = interactionCell.value;

  if (spec.input === 'counts') {
    const [e1, n1, e2, n2] = ['e1', 'n1', 'e2', 'n2'].map(read);
    if (e1 === null || n1 === null || e2 === null || n2 === null) {
      if ([e1, n1, e2, n2].some((v) => v !== null)) complain('needs events and totals for both groups.');
      return out;
    }
    const counts = { e1: e1!, n1: n1!, e2: e2!, n2: n2! };
    if (counts.e1 > counts.n1 || counts.e2 > counts.n2) {
      complain('has more events than participants.', counts.e1 > counts.n1 ? 'e1' : 'e2');
      return out;
    }
    if (Object.values(counts).some((v) => v < 0 || !Number.isInteger(v)) || counts.n1 === 0 || counts.n2 === 0) {
      complain('needs whole numbers, with totals above 0.');
      return out;
    }
    out.counts = counts;
    out.n = counts.n1 + counts.n2;
    const measure = spec.measure as 'OR' | 'RR' | 'RD' | 'PETO';
    out.effect = effectFromCounts(counts, measure);
    if (!out.effect) complain('has no events in either group, so it is listed but gives no estimate.');
  } else if (spec.input === 'means') {
    const values = ['m1', 'sd1', 'n1', 'm2', 'sd2', 'n2'].map(read);
    if (values.some((v) => v === null)) {
      if (values.some((v) => v !== null)) complain('needs mean, SD and N for both groups.');
      return out;
    }
    const [m1, sd1, n1, m2, sd2, n2] = values as [number, number, number, number, number, number];
    out.means = { m1, sd1, n1, m2, sd2, n2 };
    out.n = n1 + n2;
    out.effect = effectFromMeans(out.means, spec.measure as 'MD' | 'SMD');
    if (!out.effect) complain('needs at least 2 participants per group and an SD above 0.');
  } else {
    const [value, low, high] = [read('estimate'), read('low'), read('high')];
    out.n = read('n');
    const p = row.number('p');
    if (p.bad) complain(`P value “${row.text('p')}” is not a number.`, 'p');
    out.p = p.value;
    out.pBound = p.bound;
    if (value === null || low === null || high === null) {
      if (value !== null || low !== null || high !== null) complain('needs an estimate and both ends of the interval.');
      return out;
    }
    if (ratio && (value <= 0 || low <= 0 || high <= 0)) {
      complain('a ratio and its interval have to be above 0.');
      return out;
    }
    if (low > high || value < low || value > high) {
      complain('the estimate has to lie between the lower and upper limit.');
      return out;
    }
    out.interval = { value, low, high };
    out.effect = effectFromInterval(value, low, high, ratio, spec.level);
    if (out.p === null && out.effect) out.p = normalTwoSided(out.effect.y / Math.sqrt(out.effect.v));
    return out;
  }
  if (out.effect) {
    out.interval = back(out.effect);
    out.p = normalTwoSided(out.effect.y / Math.sqrt(out.effect.v));
  }
  return out;
}

const zFor = (level: number): number => (level === 0.95 ? 1.959963984540054 : level === 0.9 ? 1.6448536269514722 : 2.5758293035489004);

const RANDOM: PoolingMethod[] = ['reml', 'dl', 'pm'];

export function forestCompute(table: TableView, spec: ForestSpec): ForestResult {
  const issues: Issue[] = [];
  const ratio = isRatioMeasure(spec.measure);
  const extraTitles = table.columns('extra').map(({ id, name }) => ({ id, name }));
  const rows = table.rows.map((row) => readRow(row, spec, ratio, extraTitles.length, issues));

  let method: PoolingMethod = spec.method;
  if (method === 'mh' && (spec.input !== 'counts' || spec.measure === 'PETO')) method = 'fixed';
  if (method === 'peto' || (spec.measure === 'PETO' && method === 'mh')) method = 'fixed';

  const result: ForestResult = {
    issues, ratio, nullValue: spec.nullValue ?? nullFor(ratio), sections: [], overall: null, subgroupTest: null, decimals: 2, meanDecimals: 1,
    studyCount: 0, method, extraTitles
  };
  if (ratio && result.nullValue <= 0) result.nullValue = 1;

  if (spec.decimals !== null) result.decimals = spec.decimals;
  else if (spec.input === 'estimates') {
    const typed = table.rows.flatMap((row) => ['estimate', 'low', 'high'].map((role) => typedDecimals(row.text(role))));
    result.decimals = Math.min(3, Math.max(1, ...typed));
  } else if (spec.measure === 'RD') result.decimals = 3;
  if (spec.input === 'means') {
    result.meanDecimals = Math.min(3, Math.max(0, ...table.rows.flatMap((row) =>
      ['m1', 'sd1', 'm2', 'sd2'].map((role) => typedDecimals(row.text(role))))));
  }

  const studies = rows.filter((r) => !r.summary && r.effect);
  result.studyCount = studies.length;
  if (!rows.some((r) => r.interval)) {
    result.empty = rows.length
      ? 'No row has the numbers this graph needs yet. The table below marks what is missing.'
      : 'Type or paste your data in the table below, or import a file.';
    return result;
  }

  const options: PoolOptions = {
    method, hartungKnapp: spec.hartungKnapp && RANDOM.includes(method), level: spec.level,
    measure: spec.measure === 'BETA' || spec.measure.startsWith('CUSTOM') ? 'MD' : (spec.measure as PoolOptions['measure'])
  };
  const poolRows = (list: ForestRow[]): PooledRow | null => {
    const usable = list.filter((r): r is ForestRow & { effect: Effect } => !r.summary && r.effect !== null);
    if (!usable.length) return null;
    const pooled = pool(usable.map((r) => r.effect), {
      ...options, tables: usable.every((r) => r.counts) ? usable.map((r) => r.counts!) : undefined
    });
    if (!pooled) return null;
    const f = ratio ? Math.exp : (x: number) => x;
    const counted = usable.filter((r) => r.counts);
    return {
      pooled,
      interval: { value: f(pooled.y), low: f(pooled.low), high: f(pooled.high) },
      prediction: spec.prediction && pooled.prediction ? { low: f(pooled.prediction.low), high: f(pooled.prediction.high) } : null,
      n: usable.every((r) => r.n !== null) ? usable.reduce((a, r) => a + r.n!, 0) : null,
      counts: counted.length === usable.length ? counted.reduce((a, r) => ({
        e1: a.e1 + r.counts!.e1, n1: a.n1 + r.counts!.n1, e2: a.e2 + r.counts!.e2, n2: a.n2 + r.counts!.n2
      }), { e1: 0, n1: 0, e2: 0, n2: 0 }) : null
    };
  };

  const sections = new Map<string, ForestRow[]>();
  for (const row of rows) {
    const list = sections.get(row.section);
    if (list) list.push(row); else sections.set(row.section, [row]);
  }
  const named = [...sections.keys()].filter(Boolean);

  const pooling = spec.analysis !== 'none';
  const overall = pooling ? poolRows(rows) : null;
  if (pooling && overall) {
    // Weights always refer to the whole analysis, so that they add up to 100%.
    studies.forEach((row, i) => { row.weight = overall.pooled.weights[i] ?? null; });
    if (studies.length === 1) issues.push({ severity: 'info', message: 'With a single study there is nothing to pool, so the summary repeats it.' });
    if (spec.prediction && RANDOM.includes(method) && studies.length < 3) {
      issues.push({ severity: 'info', message: 'A prediction interval needs at least 3 studies.' });
    }
    if (spec.prediction && !RANDOM.includes(method)) {
      issues.push({ severity: 'info', message: 'A prediction interval needs a random-effects model.' });
    }
  } else {
    const total = studies.reduce((a, r) => a + 1 / r.effect!.v, 0);
    studies.forEach((row) => { row.weight = (100 / row.effect!.v) / total; });
  }

  const sorted = (list: ForestRow[]): ForestRow[] => {
    if (spec.sort === 'table') return list;
    const direction = spec.sortDescending ? -1 : 1;
    const key = (r: ForestRow): number => (spec.sort === 'weight' ? r.weight : r.interval?.value) ?? Infinity;
    return [...list].sort((a, b) => {
      if (a.summary !== b.summary) return a.summary ? 1 : -1;
      if (spec.sort === 'label') return direction * a.label.localeCompare(b.label, undefined, { numeric: true });
      if (!a.interval || !b.interval) return a.interval ? -1 : b.interval ? 1 : 0;
      return direction * (key(a) - key(b));
    });
  };

  if (spec.analysis === 'leaveOneOut' || spec.analysis === 'cumulative') {
    if (studies.length < 2) {
      result.empty = 'This view needs at least 2 studies.';
      return result;
    }
    const ordered = sorted(studies);
    const derived = ordered.map((row, i): ForestRow => {
      const subset = spec.analysis === 'cumulative' ? ordered.slice(0, i + 1) : ordered.filter((r) => r !== row);
      const p = poolRows(subset);
      return {
        ...row,
        interval: p?.interval ?? null, effect: p ? { y: p.pooled.y, v: p.pooled.se ** 2 } : null, p: p?.pooled.p ?? null, pBound: null,
        weight: null, section: '', n: p?.n ?? null, counts: p?.counts ?? null, means: null
      };
    });
    result.sections = [{ name: '', rows: derived, pooled: null, interaction: null }];
    result.overall = overall;
    return result;
  }

  result.sections = [...sections].map(([name, list]) => {
    const effects = list.filter((r) => !r.summary && r.effect).map((r) => ({ y: r.effect!.y, se: Math.sqrt(r.effect!.v) }));
    const given = list.find((r) => r.interaction !== null)?.interaction ?? null;
    let interaction: ForestSection['interaction'] = null;
    if (spec.interaction && name) {
      const test = subgroupDifference(effects);
      if (given !== null) interaction = { p: given, test: null };
      else if (test) interaction = { p: test.p, test };
    }
    return {
      name, rows: sorted(list), interaction,
      pooled: pooling && spec.poolSubgroups && named.length > 0 && name !== '' ? poolRows(list) : null
    };
  });
  result.overall = spec.showOverall || named.length === 0 ? overall : null;
  if (pooling && spec.poolSubgroups && spec.subgroupTest && named.length > 1) {
    result.subgroupTest = subgroupDifference(result.sections.filter((s) => s.pooled)
      .map((s) => ({ y: s.pooled!.pooled.y, se: s.pooled!.pooled.se })));
  }
  return result;
}
