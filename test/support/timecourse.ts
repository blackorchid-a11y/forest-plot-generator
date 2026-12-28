import { CENTRES } from '@charts/shared/centre';
import { SHOW_ERRORS, TESTS, type TimeSpec } from '@charts/timecourse/spec';
import { LEGEND_POSITIONS } from '@core/legend';
import { DEFAULT_STYLE } from '@core/style';
import type { random } from './figures';

type Random = ReturnType<typeof random>;

const NAMES = ['Baseline', 'Week 1', 'Week 2', 'Week 4', 'Week 8', 'Month 3', 'Month 6', 'Year 1'];
const VISITS = ['Screening', 'Before surgery', 'After surgery', 'At discharge', 'Long-term follow-up'];

/** A believable or a nasty course, and settings that go with it. */
export function makeCourse(r: Random) {
  const input = r.pick(['long', 'long', 'wide', 'summary'] as const);
  const count = r.pick([1, 1, 2, 2, 3, 4, 8]);
  const wordy = r.next() < 0.3;
  const groups = Array.from({ length: count }, (_, i) => (wordy ? `${r.label(4)} ${i + 1}` : `Arm ${i + 1}`));
  const grouped = count > 1 || r.next() < 0.5;
  const kind = r.pick(['numbers', 'numbers', 'uneven', 'names', 'visits', 'many'] as const);
  const times: (string | number)[] = kind === 'numbers' ? [0, 4, 12, 24, 52].slice(0, r.int(1, 5)) : kind === 'uneven' ? [0, 0.25, 0.5, 1, 2, 4, 8, 24, 48].slice(0, r.int(2, 9))
    : kind === 'names' ? NAMES.slice(0, r.int(2, 8)) : kind === 'visits' ? VISITS.slice(0, r.int(2, 5)) : Array.from({ length: r.int(20, 60) }, (_, i) => i);
  const size = kind === 'many' ? r.pick([1, 6]) : r.pick([1, 2, 5, 12, 40]);
  const log = r.next() < 0.25;
  const scale = r.pick([1, 1, 1, 1e-6, 1e6]);
  const missing = r.pick([0, 0, 0.05, 0.3]);
  const step = r.pick([0, 0.3, 1.5]);
  const draw = (g: number, t: number, own: number) => {
    const v = 5 + own + (g * step * t) / times.length + r.normal() * 0.8;
    return Number(((log ? Math.exp(v / 2) : v) * scale).toPrecision(r.pick([2, 4])));
  };
  const crossover = r.next() < 0.15;
  let roles: string[];
  const rows: (string | number)[][] = [];
  if (input === 'summary') {
    roles = ['time', ...(grouped ? ['group'] : []), 'mean', 'sd', 'n'];
    groups.forEach((g, i) => times.forEach((t, k) => {
      if (r.next() >= missing) rows.push([t, ...(grouped ? [g] : []), draw(i, k, 0), r.pick([1, 2.5]) * scale, r.int(1, 1500)]);
    }));
  } else {
    const withId = input === 'wide' || r.next() < 0.8;
    roles = input === 'wide' ? ['id', ...(grouped ? ['group'] : []), ...times.map(() => 'value')] : ['time', 'value', ...(grouped ? ['group'] : []), ...(withId ? ['id'] : [])];
    groups.forEach((g, i) => Array.from({ length: size }, (_, k) => {
      const own = r.normal() * 1.2;
      const id = crossover ? `P${k}` : `${i}-${k}`;
      const values = times.map((__, t) => (r.next() < missing ? '' : draw(i, t, own)));
      if (input === 'wide') rows.push([id, ...(grouped ? [g] : []), ...values]);
      else values.forEach((v, t) => rows.push([times[t]!, v, ...(grouped ? [g] : []), ...(withId ? [id] : [])]));
    }));
  }
  const time = () => String(r.pick([...times, times[0]!, '']));
  const settings: Partial<Record<keyof TimeSpec, unknown>> = {
    input, spacing: r.pick(['auto', 'auto', 'scale', 'even']), change: r.pick(['none', 'none', 'none', 'difference', 'percent']), centre: r.pick(CENTRES), errors: r.pick(SHOW_ERRORS),
    subjects: r.next() < 0.3, markers: r.next() < 0.8, markerSize: r.pick([1, 1, 0.5, 2.5]), lineWidth: r.pick([1, 1, 3]), dodge: r.next() < 0.8, test: r.pick([...TESTS, 'auto']),
    versus: r.pick(['all', 'control']), testBaseline: r.next() < 0.3, within: r.next() < 0.4, adjust: r.pick(['holm', 'bonferroni', 'none']), missing: r.pick(['stop', 'complete']),
    sphericity: r.pick(['gg', 'hf', 'none']), auc: r.pick(['none', 'total', 'incremental']), marks: r.pick(['stars', 'stars', 'value', 'none']), markAll: r.next() < 0.25,
    showTest: r.next() < 0.3, showN: r.next() < 0.4, reference: r.next() < 0.3 ? r.pick([5, 0, 12]) * scale : null, referenceLabel: r.pick(['', 'Target', r.label(6)]),
    periods: r.next() < 0.3 ? Array.from({ length: r.int(1, 3) }, () => ({ from: time(), to: time(), label: r.pick(['', 'Treatment', r.label(6)]), color: r.pick([null, '#0B8A6A']) })) : [],
    direct: r.next() < 0.4, legend: r.pick(LEGEND_POSITIONS.map((p) => p.value)), x: { title: r.pick(['', '', r.label(8)]) },
    y: { title: r.pick(['', 'Outcome (mmol/L)', r.label(9)]), scale: log && r.next() < 0.8 ? 'log' : 'linear', grid: r.next() < 0.3 }
  };
  const options = {
    widthMm: r.pick([60, 84, 84, 120, 174, 174, 260]), heightMm: r.pick([null, null, null, 80, 110]),
    style: { fontSize: r.pick([7, 8, 9]), patterns: r.next() < 0.3, palette: r.pick([DEFAULT_STYLE.palette, 'grey' as const]), font: r.pick([DEFAULT_STYLE.font, 'tinos' as const]) }
  };
  return { roles, rows, settings, options };
}
