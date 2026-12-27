import type { BaseResult, Issue } from '@core/chart/contract';
import { distinct, nameGroups, seriesStyle } from '@core/chart/series';
import type { TableView } from '@core/data/dataset';
import { typedDecimals } from '@core/data/parse';
import { measureMismatch } from '@core/meta/recognise';
import { isRatioMeasure, readStudy, zFor } from '@core/meta/studies';
import {
  type AsymmetryTest, beggTest, eggerTest, harbordTest, mixedEggerTest, peese, petersTest, type RandomMethod, trimAndFill, type TrimFill
} from '@core/stats/bias';
import { type Effect, pool, type Pooled, type PoolingMethod, type PoolOptions, type TwoByTwo } from '@core/stats/meta';
import type { FunnelSpec, FunnelTest } from './spec';

export type UsedTest = Exclude<FunnelTest, 'auto' | 'none'>;

export interface FunnelStudy {
  id: string;
  label: string;
  group: string;
  /** Estimate and variance on the analysis scale (logs for ratios). */
  effect: Effect;
  se: number;
  /** The estimate as shown on the axis. */
  x: number;
  n: number | null;
  counts: TwoByTwo | null;
  outside: boolean;
}

export interface FilledStudy extends Effect {
  /** Place in `studies` of the study it mirrors. */
  from: number;
}

export type TestOutcome = { key: UsedTest; n: number } & ({ kind: 'regression'; result: AsymmetryTest } | { kind: 'rank'; tau: number; p: number });

export interface FunnelResult extends BaseResult {
  ratio: boolean;
  /** Studies in the plot and in every calculation. */
  studies: FunnelStudy[];
  groups: string[];
  method: PoolingMethod;
  pooled: Pooled | null;
  /** The test asked for, or the usual one for these data; null when switched off. */
  chosen: UsedTest | null;
  test: TestOutcome | null;
  fill: (Omit<TrimFill, 'added'> & { added: FilledStudy[]; adjusted: Pooled }) | null;
  pet: AsymmetryTest | null;
  peese: AsymmetryTest | null;
  /** Middle of the funnel on the analysis scale, and extra variance in its limits. */
  centre: number;
  extra: number;
  decimals: number;
}

const RANDOM: PoolingMethod[] = ['reml', 'dl', 'pm'];
/** Tests made for odds ratios need the counts behind them. */
export const allowsCountTests = (spec: Pick<FunnelSpec, 'input' | 'measure'>): boolean =>
  spec.input === 'counts' && (spec.measure === 'OR' || spec.measure === 'PETO');

export function usedTest(spec: Pick<FunnelSpec, 'input' | 'measure' | 'test'>): UsedTest | null {
  if (spec.test === 'none') return null;
  const counts = allowsCountTests(spec);
  if (spec.test === 'auto') return counts ? 'harbord' : 'egger';
  return !counts && (spec.test === 'harbord' || spec.test === 'peters') ? 'egger' : spec.test;
}

export function funnelCompute(table: TableView, spec: FunnelSpec): FunnelResult {
  const issues: Issue[] = measureMismatch(table, spec);
  const ratio = isRatioMeasure(spec.measure);
  let method: PoolingMethod = spec.method;
  if (method === 'peto' || (method === 'mh' && (spec.input !== 'counts' || spec.measure === 'PETO'))) method = 'fixed';

  const read = table.rows.filter((row) => !row.format.summary).flatMap((row): FunnelStudy[] => {
    const label = row.text('label');
    const name = label || `Row ${row.index + 1}`;
    const study = readStudy(row, spec, (message, role) => issues.push({ severity: 'warning', message: `${name}: ${message}`, rowId: row.id, role }));
    if (!study.effect) return [];
    const { effect } = study;
    return [{
      id: row.id, label, group: row.text('subgroup'), effect, se: Math.sqrt(effect.v), x: ratio ? Math.exp(effect.y) : effect.y,
      n: study.n, counts: study.counts, outside: false
    }];
  });
  nameGroups(read.map((s) => s.group)).forEach((name, i) => { read[i]!.group = name; });
  const groups = distinct(read.map((s) => s.group));
  const visible = read.filter((s) => groups.length < 2 || !seriesStyle(spec.groups, s.group).hidden);
  const studies = visible.filter((s) => spec.yShows !== 'n' || (s.n !== null && s.n > 0));

  const result: FunnelResult = {
    issues, ratio, studies, groups, method, pooled: null, chosen: usedTest(spec), test: null, fill: null, pet: null, peese: null, centre: 0, extra: 0, decimals: 2
  };
  if (spec.decimals !== null) result.decimals = spec.decimals;
  else if (spec.input === 'estimates' || (spec.input === 'se' && !spec.logged)) {
    result.decimals = Math.min(3, Math.max(1, ...table.rows.flatMap((row) => ['estimate', 'low', 'high'].map((role) => typedDecimals(row.text(role))))));
  } else if (spec.measure === 'RD') result.decimals = 3;

  if (!studies.length) {
    result.empty = visible.length ? 'To plot the number of participants, add it for each study in the column “N”.'
      : read.length ? 'Every group is hidden. Show at least one.'
        : table.rows.length ? 'No row has the numbers this graph needs yet. The table below marks what is missing.'
          : 'Type or paste one study per row in the table below, or import a file.';
    return result;
  }
  if (studies.length < visible.length) {
    issues.push({ severity: 'warning', message: `${visible.length - studies.length} of ${visible.length} studies are left out because their number of participants is missing.` });
  }

  const effects = studies.map((s) => s.effect);
  const counts = studies.every((s) => s.counts) ? studies.map((s) => s.counts!) : null;
  const options: PoolOptions = {
    method, hartungKnapp: spec.hartungKnapp && RANDOM.includes(method), level: spec.level,
    measure: spec.measure === 'BETA' || spec.measure.startsWith('CUSTOM') ? 'MD' : (spec.measure as PoolOptions['measure'])
  };
  const pooled = pool(effects, { ...options, tables: counts ?? undefined })
    // Mantel-Haenszel has no estimate when one arm has no events at all.
    ?? pool(effects, { ...options, method: 'fixed' });
  if (!pooled) return result;
  result.pooled = pooled;
  result.centre = pooled.y;

  if (result.chosen) {
    result.test = runTest(result.chosen, effects, counts, method, spec.level);
    if (!result.test) {
      issues.push({ severity: 'info', message: 'A test for asymmetry needs at least 3 studies that differ in precision.' });
    } else if (studies.length < 10) {
      issues.push({ severity: 'warning', message: `Tests for funnel plot asymmetry are not recommended with fewer than 10 studies (here ${studies.length}): they miss most real asymmetry.` });
    }
  }
  if (spec.trimFill) {
    const filled = trimAndFill(effects, { method, estimator: spec.estimator, side: spec.side === 'auto' ? undefined : spec.side });
    if (!filled) {
      issues.push({ severity: 'info', message: studies.length < 3 ? 'Trim-and-fill needs at least 3 studies.' : 'Trim-and-fill found no stable answer for these studies.' });
    } else {
      // Filled-in studies have no counts, so the summary is by inverse variance.
      const adjusted = pool([...effects, ...filled.added], { ...options, method: method === 'mh' ? 'fixed' : method })!;
      result.fill = { ...filled, adjusted };
      if (filled.k0) result.centre = adjusted.y;
    }
  }
  if (spec.petPeese) {
    result.pet = eggerTest(effects, spec.level);
    result.peese = peese(effects, spec.level);
    if (!result.pet) issues.push({ severity: 'info', message: 'PET-PEESE needs at least 3 studies that differ in precision.' });
  }
  if (spec.limitsTau) result.extra = (result.fill?.k0 ? result.fill.adjusted : pooled).heterogeneity?.tau2 ?? 0;
  const z = zFor(spec.level);
  for (const s of studies) s.outside = Math.abs(s.effect.y - result.centre) > z * Math.sqrt(s.effect.v + result.extra);
  return result;
}

function runTest(key: UsedTest, effects: readonly Effect[], counts: readonly TwoByTwo[] | null, method: PoolingMethod, level: number): TestOutcome | null {
  const n = effects.length;
  if (key === 'begg') {
    const rank = beggTest(effects);
    return rank && { key, n, kind: 'rank', ...rank };
  }
  const result = key === 'harbord' ? counts && harbordTest(counts, level)
    : key === 'peters' ? counts && petersTest(effects, counts, level)
      : key === 'mixed' ? mixedEggerTest(effects, RANDOM.includes(method) ? (method as RandomMethod) : 'reml', level)
        : eggerTest(effects, level);
  return result && { key, n, kind: 'regression', result };
}
