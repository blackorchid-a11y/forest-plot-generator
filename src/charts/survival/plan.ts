import { linearTicks, niceStep } from '@core/axis/scale';
import type { LayoutContext } from '@core/chart/contract';
import { type Frame, type FrameSpec, layoutFrame } from '@core/chart/frame';
import type { Series } from '@core/chart/series';
import { formatPlain } from '@core/format/numbers';
import type { LegendEntry } from '@core/legend';
import { nodeBounds } from '@core/scene/bounds';
import type { Rect } from '@core/scene/types';
import { measureText } from '@core/text/measure';
import type { SurvivalResult } from './compute';
import type { Curve } from './curves';
import { type LabelMargin, labelMargin } from './lineLabels';
import { type RiskTable, riskTable } from './riskTable';
import type { SurvivalSpec } from './spec';
import { timeTicks, type TimeTicks } from './timeAxis';
import { timeTitle, valueTitle } from './wording';

// Decides on ticks, on names beside the curves or in a legend, and on the
// height, which all depend on one another.

/** Curves lower than this, in points, say nothing. */
const LEAST_HEIGHT = 62;

interface Plan {
  frame: Frame;
  /** The same frame with text under it. */
  withNotes: (notes: string[]) => Frame;
  /** Room for names at the ends of the curves, or null when a legend has them. */
  direct: LabelMargin | null;
  /** The plot may not get lower than this: what stands beside it needs the room. */
  least: number;
  warnings: () => string[];
}

/** About a tick every 24 points, avoiding steps such as 2.5 where 2 or 5 will do. */
function tickCount(top: number, height: number): number {
  const wanted = Math.min(7, Math.max(2, Math.round(height / 24)));
  const isPlain = (n: number) => !/^2\.5/.test(niceStep(top, n).toExponential());
  return [wanted, wanted + 1, wanted - 1].find((n) => n > 1 && isPlain(n)) ?? wanted;
}

export function legendArea({ front }: Frame, { style }: LayoutContext): Rect | null {
  const legend = front.find((node) => node.kind === 'group' && node.target === 'legend');
  return legend ? nodeBounds(legend, style.font) : null;
}

function timeAxis({ x, interval }: SurvivalSpec, last: number, { unit }: SurvivalResult, warnings: string[]): (most: number) => { start: number } & TimeTicks {
  const ordered = Math.max(0, x.min ?? 0) < (x.max ?? Infinity);
  if (!ordered) warnings.push('The time axis has to start before it ends, so automatic limits are shown.');
  const start = ordered ? Math.max(0, x.min ?? 0) : 0;
  const max = ordered ? x.max : null;
  const chosen = [...new Set(x.ticks)].filter((t) => t >= start && t <= (max ?? Infinity)).sort((a, b) => a - b);
  const every = interval === null || chosen.length ? [] : linearTicks(start, max ?? start + Math.ceil((last - start) / interval - 1e-9) * interval, interval);
  const usable = every.length > 1 && every.length <= 60;
  if (every.length && !usable) warnings.push('The distance between ticks does not suit this follow-up, so an automatic one is used.');
  return (most) => {
    const auto = timeTicks(Math.max((max ?? last) - start, 0), unit, most);
    const end = max ?? auto.end + start;
    if (chosen.length) return { start, end: Math.max(end, chosen.at(-1)!), ticks: chosen };
    if (usable) return { start, end: max ?? every.at(-1)!, ticks: every };
    return { start, end, ticks: linearTicks(start, end, auto.ticks[1]! - auto.ticks[0]!) };
  };
}

export function planFrame(
  result: SurvivalResult, spec: SurvivalSpec, series: { groups: Series[]; causes: Series[]; curves: Curve[] }, scale: { top: number; full: number }, ctx: LayoutContext
): Plan {
  const { style, sizes, width } = ctx;
  const { groups, causes, curves } = series;
  const warnings: string[] = [];
  const wide = width > 400;
  const kind = spec.kind === 'competing' ? result.allCauses.indexOf(result.outcomes[0]!.name) + 1 : 1;
  const ticksFor = timeAxis(spec, Math.max(...result.groups.map((g) => g.end)), result, warnings);
  const entries = curves.map((c): LegendEntry => ({ key: 'line', label: c.label, color: c.color, dash: c.dash, target: c.target, edit: c.edit || undefined }));

  let direct = curves.length > 1 && spec.labels !== 'legend' ? labelMargin(curves.map((c) => c.label), spec.labels === 'direct', ctx) : null;
  let time = ticksFor(6);
  let table: RiskTable | null = null;
  const look: Pick<FrameSpec, 'aspect'> & { count?: number } = { aspect: wide ? 0.56 : 0.68 };
  let content = spec.table;
  let narrow = false;
  let legend = spec.legend;
  /** Height of a legend beside the curves, or among them with some space around it. */
  const besideHeight = () => {
    const inside = legend.startsWith('inside');
    const area = inside || legend === 'right' ? legendArea(frame, ctx) : null;
    return area ? area.height + (inside ? sizes.body * 1.5 : 0) : 0;
  };
  const build = (notes: string[] = []): Frame => {
    table = riskTable(result, { ...spec, table: content }, groups, time.ticks, { kind, narrow }, ctx);
    return layoutFrame({
      x: {
        kind: 'number', title: spec.x.title.trim() || timeTitle(result.unit), edit: 'spec.x.title', grid: spec.x.grid, keep: time.ticks[0],
        request: { values: [], options: { scale: 'linear', min: time.start, max: time.end, ticks: time.ticks }, padding: 0 }
      },
      y: {
        kind: 'number', title: spec.y.title.trim() || valueTitle(spec, causes), edit: 'spec.y.title', grid: spec.y.grid, count: look.count,
        request: { values: [0, scale.top], options: { ...spec.y, scale: 'linear' }, includeZero: true, bounds: [0, scale.full], padding: 0 }
      },
      legend: curves.length > 1 && !direct ? { position: legend, entries } : undefined,
      below: table ?? undefined, marginRight: direct?.width, titleBesideAxis: true, aspect: look.aspect, notes
    }, ctx);
  };

  let frame = build();
  // Names at the ends of the curves must neither squeeze them nor overlap.
  const settleNames = () => {
    const crowded = direct && direct.height > frame.plot.height * 1.05;
    if (!direct || !(crowded || (spec.labels === 'auto' && frame.plot.width < width * 0.52))) return;
    if (spec.labels === 'direct') warnings.push('There are too many curves for a name beside each, so a legend is shown.');
    direct = null;
    frame = build();
  };
  settleNames();
  if (frame.plot.width < width * 0.52) {
    narrow = true;
    frame = build();
    settleNames();
  }
  // In a panel of fixed height the table may have to give way to the curves.
  const settleTable = () => {
    for (const less of ['standard', 'none'] as const) {
      if (ctx.height === null || content === 'none' || content === less || frame.plot.height >= LEAST_HEIGHT) continue;
      content = less;
      frame = build();
    }
  };
  settleTable();
  settleNames();
  // The plot can grow with a legend beside it, but one among the curves would
  // then cover them all.
  const tooTall = (ctx.height !== null || legend.startsWith('inside')) && besideHeight() > frame.plot.height;
  const tooWide = legend.startsWith('inside') && (legendArea(frame, ctx)?.width ?? 0) > frame.plot.width - sizes.small;
  if (tooTall || tooWide) {
    warnings.push(`There is no room for the legend ${legend === 'right' ? 'beside' : 'among'} the curves at this size, so it is placed above them.`);
    legend = 'top';
    frame = build();
    settleTable();
  }
  if (content !== spec.table) warnings.push('The table under the graph does not fit in this height, so part of it is left out. Make the graph taller.');
  const font = { family: style.font, size: sizes.small };
  const spacing = Math.max(
    (table as RiskTable | null)?.spacing ?? 0, sizes.small * 3, sizes.small + Math.max(...time.ticks.map((t) => measureText(formatPlain(t, style.numbers), font)))
  );
  time = ticksFor(Math.max(2, Math.min(9, Math.floor(frame.plot.width / spacing) + 1)));
  frame = build();
  // A tall legend must not flatten the curves, or reach below them. The plot
  // is never lower than a minimum, which can hide part of what is lacking, so
  // this looks again.
  for (let pass = 0; ctx.height === null && pass < 25; pass += 1) {
    const lacking = Math.max(frame.plot.width * (wide ? 0.52 : 0.72), sizes.body * 9, besideHeight()) - frame.plot.height;
    if (lacking <= 0.5) break;
    look.aspect! += lacking / width;
    frame = build();
  }
  if (ctx.height !== null && frame.plot.height < LEAST_HEIGHT) warnings.push('This height leaves hardly any room for the curves. Make the graph taller.');
  // Quarters or fifths on the whole scale; closer ticks where the scale is cut to fit.
  const { height } = frame.plot;
  look.count = scale.top === scale.full ? (height < 62 ? 2 : height < 170 ? 4 : 5) : tickCount(scale.top, height);
  frame = build();
  const least = Math.max(LEAST_HEIGHT, ((direct as LabelMargin | null)?.height ?? 0) / 1.05, besideHeight());
  return { frame, withNotes: build, direct, least, warnings: () => [...warnings, ...((table as RiskTable | null)?.warnings ?? [])] };
}
