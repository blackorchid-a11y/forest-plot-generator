import { ADJUSTS, DISPLAYS, type GroupsSpec, TESTS } from '@charts/groups/spec';
import { CENTRES } from '@charts/shared/centre';
import { LEGEND_POSITIONS } from '@core/legend';
import { DEFAULT_STYLE } from '@core/style';
import type { random } from './figures';

type Random = ReturnType<typeof random>;

/** A believable or a nasty data set, and settings that go with it. */
export function makeGroups(r: Random) {
  const input = r.pick(['long', 'long', 'wide', 'summary'] as const);
  const clustered = r.next() < 0.35;
  const count = r.pick(clustered ? [1, 2, 3, 6, 10] : [1, 2, 3, 4, 8, 20]);
  const inner = clustered ? r.pick([2, 3, 6]) : 1;
  const paired = r.next() < 0.35;
  const long = r.next() < 0.3;
  const name = (kind: string, i: number) => `${long ? r.label(4) : kind} ${i + 1}`;
  const names = Array.from({ length: count }, (_, i) => name('Group', i));
  const inside = Array.from({ length: inner }, (_, i) => name('Part', i));
  const size = r.pick([1, 2, 4, 12, 40, 150]);
  const log = r.next() < 0.25;
  const scale = r.pick([1, 1, 1, 1e-6, 1e7]);
  const step = r.pick([0, 0.5, 2]);
  const draw = (g: number, s: number) => {
    const v = 5 + g * step + s * 0.4 + r.normal() * 1.5;
    return Number(((log ? Math.exp(v / 3) : r.next() < 0.02 ? v * 4 : v) * scale).toPrecision(r.pick([2, 4])));
  };
  let roles: string[];
  const rows: (string | number)[][] = [];
  if (input === 'long') {
    roles = ['group', 'value', ...(clustered ? ['subgroup'] : []), ...(paired ? ['id'] : [])];
    names.forEach((g, i) => inside.forEach((s, j) => Array.from({ length: Math.max(1, size - (r.next() < 0.3 ? r.int(0, size) : 0)) }, (_, k) => {
      rows.push([g, draw(i, j), ...(clustered ? [s] : []), ...(paired ? [`P${k}`] : [])]);
    })));
  } else if (input === 'wide') {
    roles = [...names.map(() => 'value'), ...(clustered ? ['subgroup'] : [])];
    inside.forEach((s, j) => Array.from({ length: size }, () => rows.push([...names.map((_, i) => (r.next() < 0.03 ? '' : draw(i, j))), ...(clustered ? [s] : [])])));
  } else {
    roles = ['group', 'mean', 'sd', 'n', ...(clustered ? ['subgroup'] : [])];
    names.forEach((g, i) => inside.forEach((s, j) => rows.push([g, draw(i, j), r.pick([1, 2.5]) * scale, r.int(2, 400), ...(clustered ? [s] : [])])));
  }
  const settings: Partial<Record<keyof GroupsSpec, unknown>> = {
    input, display: r.pick(DISPLAYS), centre: r.pick(CENTRES), test: r.pick([...TESTS, 'auto', 'auto']), paired: r.pick(['auto', 'auto', 'yes', 'no']),
    compare: r.pick(['all', 'all', 'control']), adjust: r.pick(ADJUSTS), within: r.pick(['subgroups', 'groups']), errors: r.pick(['auto', 'both', 'up']),
    whiskers: r.pick(['tukey', 'range', 'p5']), points: r.next() < 0.4, pointLayout: r.pick(['swarm', 'jitter']), inner: r.pick(['box', 'quartiles', 'none']),
    trim: r.next() < 0.5, violinWidth: r.pick(['same', 'area']), meanMarker: r.next() < 0.3, lineColor: r.pick(['group', 'grey', 'direction']),
    brackets: r.pick(['auto', 'auto', 'all', 'significant', 'letters', 'none']), bracketLabel: r.pick(['p', 'value', 'stars']), showTest: r.next() < 0.3, showN: r.next() < 0.4,
    orientation: r.pick(['vertical', 'vertical', 'horizontal']), colorBy: r.pick(['group', 'one']), fill: r.pick(['auto', 'solid', 'light', 'outline']),
    legend: r.pick(LEGEND_POSITIONS.map((p) => p.value)), x: { title: r.pick(['', 'Treatment', r.label(8)]) },
    y: { title: r.pick(['', 'Outcome (mmol/L)', r.label(9)]), scale: log && r.next() < 0.8 ? 'log' : 'linear', grid: r.next() < 0.3 }
  };
  const options = {
    widthMm: r.pick([60, 84, 84, 120, 174, 174, 260]), heightMm: r.pick([null, null, null, 80, 110]),
    style: { fontSize: r.pick([7, 8, 9]), patterns: r.next() < 0.3, palette: r.pick([DEFAULT_STYLE.palette, 'grey' as const]), font: r.pick([DEFAULT_STYLE.font, 'tinos' as const]) }
  };
  return { roles, rows, settings, options };
}
