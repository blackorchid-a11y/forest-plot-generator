import type { Obstacle } from '@charts/shared/room';
import { fittingTicks } from '@core/axis/draw';
import { makeScale, resolveDomain, type Scale } from '@core/axis/scale';
import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { type CategoricalAxis, type Frame, layoutFrame, type NumericAxis, withClearLegend } from '@core/chart/frame';
import { resolveSeries, type Series, seriesLegend, seriesTarget } from '@core/chart/series';
import { LEGEND_MOVED, type LegendEntry } from '@core/legend';
import { group, line, rect } from '@core/scene/build';
import type { Rect, SceneNode } from '@core/scene/types';
import { countTable, drawEnds, type EndLabel, measureEnds, periodNames, placeEnds } from './beside';
import type { TimeResult } from './compute';
import { groupBand, groupBars, groupLine, groupMarkers, type Places, subjectLines } from './marks';
import { makeSigns, type SignPlan, signSize } from './signs';
import type { TimeSpec } from './spec';
import { testLine, timeTitle, valueTitle } from './wording';

/** The groups that are shown, with their names and colours. */
export const seriesOf = (result: TimeResult, spec: TimeSpec, ctx: Pick<LayoutContext, 'style'>): Series[] =>
  resolveSeries(result.allGroups, spec.groups, ctx.style).filter((s) => !s.hidden);

const PLOT_HEIGHT = { least: 124, most: 200, share: 0.56 };
/** Widest that the space for one time may get, so that two of them do not fill a page. */
const TIME_WIDTH = 150;
/** With more times than this an axis with round numbers reads better than one with every time. */
const MOST_TICKS = 14;

export const timeLayout = (result: TimeResult, spec: TimeSpec, ctx: LayoutContext): PanelLayout =>
  withClearLegend(spec, (s) => drawGraph(result, s, ctx));

function drawGraph(result: TimeResult, spec: TimeSpec, ctx: LayoutContext): PanelLayout {
  const drawn = draw(result, spec, ctx);
  if (drawn) return drawn;
  const legend = spec.legend === 'none' || spec.legend === 'right' ? 'top' : spec.legend;
  const again = draw(result, { ...spec, direct: false, legend }, ctx, true)!;
  return { ...again, warnings: [...again.warnings ?? [], 'The names do not fit beside the lines, so they are in a legend.'] };
}

/** `packed` puts every name in the legend. Null when the names beside the lines do not fit. */
function draw(result: TimeResult, spec: TimeSpec, ctx: LayoutContext, packed = false): PanelLayout | null {
  const { style, sizes } = ctx;
  const { cells, places } = result;
  const series = seriesOf(result, spec, ctx);
  const several = series.length > 1;
  const log = result.scale === 'log';
  const bars = spec.errors === 'bars' && cells.some((row) => row.some((c) => c.shown?.low != null));
  const shows = (v: number) => !log || v > 0;
  const warnings: string[] = [];

  // ------------------------------------------------------------ names and keys
  const reference = spec.reference !== null && shows(spec.reference) ? spec.reference : null;
  if (spec.reference !== null && reference === null) warnings.push('The reference line cannot be shown on a logarithmic axis, which has no 0 or negative values.');
  const direct = spec.direct && several && result.centre !== 'none';
  const ends: EndLabel[] = direct ? series.map((s) => ({ text: s.label, color: s.color, edit: seriesTarget(s.name), target: seriesTarget(s.name) })) : [];
  const referenceLabel = reference !== null && spec.referenceLabel.trim();
  if (referenceLabel && !packed) ends.push({ text: referenceLabel, color: style.ink, edit: 'spec.referenceLabel', target: 'time.reference' });
  const referenceDash = [style.dataWidth * 3, style.dataWidth * 2];
  const entries: LegendEntry[] = direct || !several ? []
    : series.map((s) => seriesLegend(s, spec.markers && result.centre !== 'none' ? 'line-marker' : 'line'));
  if (referenceLabel && packed) entries.push({ key: 'line', label: referenceLabel, color: style.ink, dash: referenceDash, target: 'time.reference', edit: 'spec.referenceLabel' });
  const endPlan = measureEnds(ends, ctx);

  // -------------------------------------------------------------------- values
  const heights = cells.map((row) => row.map((c): number[] => (!c.shown ? [] : [
    c.shown.value, ...(spec.errors === 'none' ? [] : [c.shown.low, c.shown.high].filter((v): v is number => v !== null))
  ].filter(shows))));
  const withSubjects = spec.subjects || result.centre === 'none';
  const all = [...heights.flat(2), ...(withSubjects ? result.subjects.flatMap((s) => s.values.filter((v): v is number => v !== null && shows(v))) : [])];
  const zero = result.change !== 'none' && reference === null;
  const yAxis: NumericAxis = {
    kind: 'number', title: valueTitle(result, spec), edit: 'spec.y.title', target: 'axis.y', grid: spec.y.grid,
    request: { values: [...all, ...(reference === null ? [] : [reference]), ...(zero ? [0] : [])], options: { ...spec.y, scale: result.scale },
      // Quantities that are never negative get an axis that is not either.
      bounds: all.every((v) => v >= 0) ? [0, null] : undefined
    }
  };

  // --------------------------------------------------------------------- times
  const apart = (at: readonly number[], t: number) => Math.min(...[t - 1, t + 1].filter((i) => i in at).map((i) => Math.abs(at[i]! - at[t]!)), Infinity);
  const cap = sizes.body * 0.78;
  const step = bars && spec.dodge && several ? Math.max(cap * 0.62, style.dataWidth * 2.2) : 0;
  const cluster = (room: number) => Math.min(step * (series.length - 1), room * 0.5);
  const span = places.at(-1)! - places[0]! || 1;
  const xAxisFor = (width: number): NumericAxis | CategoricalAxis => {
    const title = { title: timeTitle(result, spec), edit: 'spec.x.title', target: 'axis.x' };
    if (result.even) return { kind: 'category', labels: result.course.times.map((t) => t.name), ...title };
    // The first and last marks stand clear of the ends of the axis.
    const share = Math.min(0.3, (cluster(Infinity) / 2 + cap / 2 + sizes.body * 0.55) / width);
    const margin = (span * share) / (1 - 2 * share);
    const request = { values: [places[0]! - margin, places.at(-1)! + margin], padding: 0, toTicks: false, plain: true };
    const options = { ...spec.x, scale: 'linear' as const };
    const visits = { ...request, options: { ...options, ticks: places } };
    const useVisits = !spec.x.ticks.length && places.length <= MOST_TICKS
      && fittingTicks(makeScale(resolveDomain(visits), 0, width), ctx).length >= Math.min(places.length, Math.max(3, places.length * 0.3));
    return { kind: 'number', ...title, grid: spec.x.grid, request: useVisits ? visits : { ...request, options } };
  };
  const xOf = (plot: Rect, axis: Scale | null, t: number) => (result.even || !axis ? plot.x + (plot.width / places.length) * (t + 0.5) : axis.at(places[t]!));
  const placesIn = (frame: Frame): Places => {
    const at = places.map((_, t) => xOf(frame.plot, frame.x, t));
    const room = places.map((_, t) => Math.min(apart(at, t), frame.plot.width * 0.7));
    // Changes all start from 0, at the same point.
    const together = (t: number) => !several || (result.change !== 'none' && t === result.baseline);
    const density = frame.plot.width / places.length;
    return {
      x: (g, t) => at[t]! + (together(t) ? 0 : (g / (series.length - 1) - 0.5) * cluster(room[t]!)),
      y: (v) => (shows(v) ? frame.y.at(v) : frame.y.from), shows,
      cap: (t) => Math.min(cap, room[t]! * 0.6), marker: Math.max(Math.min(sizes.body * 0.66, Math.max(1.6, density * 0.8)) * spec.markerSize, style.dataWidth * spec.lineWidth * 1.35 * 1.7)
    };
  };
  /** How high the drawing reaches: flat over every time and straight in between. */
  const topsIn = (frame: Frame, at: Places): Obstacle[] => {
    const base = frame.plot.y + frame.plot.height;
    const up = (v: number) => Math.max(0, Math.min(frame.plot.height, base - at.y(v)));
    const high = places.map((_, t) => {
      const own = heights.flatMap((row) => row[t]!).map(up);
      if (withSubjects) for (const s of result.subjects) if (s.values[t] !== null && shows(s.values[t]!)) own.push(up(s.values[t]!));
      return Math.max(0, ...own) + (own.length ? at.marker / 2 : 0);
    });
    const half = (t: number) => Math.abs(at.x(series.length - 1, t) - at.x(0, t)) / 2 + Math.max(at.marker, bars ? at.cap(t) : 0) / 2;
    return places.flatMap((_, t): Obstacle[] => {
      const x = xOf(frame.plot, frame.x, t);
      const next = t + 1 < places.length ? xOf(frame.plot, frame.x, t + 1) : null;
      const flat = { from: x - half(t), to: x + half(t), height: high[t]! };
      if (next === null) return [flat];
      const from = flat.to;
      const to = next - half(t + 1);
      const slices = 6;
      return to <= from ? [flat] : [flat, ...Array.from({ length: slices }, (__, k) => ({
        from: from + ((to - from) * k) / slices, to: from + ((to - from) * (k + 1)) / slices,
        height: Math.max(high[t]! + (high[t + 1]! - high[t]!) * (k / slices), high[t]! + (high[t + 1]! - high[t]!) * ((k + 1) / slices))
      }))];
    });
  };
  const placeOf = (frame: Frame, value: number | null, end: 'from' | 'to') => {
    const { plot } = frame;
    // Among evenly spaced times nothing comes before the first or after the last, so such a period fills the axis to its end.
    const outer = result.even && (end === 'from' ? value === null || value <= places[0]! : value === null || value >= places.at(-1)!);
    if (outer && result.periods.some((p) => p[end] === value && p.from !== p.to)) return end === 'from' ? plot.x : plot.x + plot.width;
    if (value === null) return end === 'from' ? plot.x : plot.x + plot.width;
    return result.even ? plot.x + (plot.width / places.length) * (value + 0.5) : frame.x.clamp(value);
  };
  const periodsIn = (frame: Frame) => result.periods.map((p) => ({ ...p, from: placeOf(frame, p.from, 'from'), to: placeOf(frame, p.to, 'to') }));

  // ------------------------------------------------ room for signs and the rest
  const labels = series.map((s) => s.label);
  const notes = spec.showTest ? [testLine(result, spec, labels, style.numbers)] : [];
  const signs = makeSigns(result, spec, ctx, entries);
  const air = spec.legend === 'top' && entries.length ? sizes.small * 0.5 : 0;
  const lastOf = (g: number) => cells[g]!.reduce((last, c, t) => (c.shown && shows(c.shown.value) ? t : last), -1);
  const withLine = reference !== null && Boolean(referenceLabel) && !packed;
  /** Where the lines end that have a name beside them. */
  const pointsIn = ({ plot, x, y }: Frame, at: Places) => {
    // A line that ends outside the axis limits keeps its place in the order, but has no end to lead to.
    const within = (v: number) => {
      const inside = Math.max(plot.y, Math.min(plot.y + plot.height, at.y(v)));
      return { y: inside + (at.y(v) - inside) * 1e-6, outside: Math.abs(at.y(v) - inside) > 0.5 };
    };
    const own = !direct ? [] : series.map((_, g) => {
      const t = lastOf(g);
      return t < 0 ? { x: xOf(plot, x, places.length - 1), y: y.from, outside: false, early: false }
        : { x: at.x(g, t) + at.marker / 2, ...within(cells[g]![t]!.shown!.value), early: t < places.length - 1 };
    });
    return withLine ? [...own, { x: plot.x + plot.width, ...within(reference), early: false }] : own;
  };
  /** Places of the names, clear of the signs above the last time. */
  const namesIn = (frame: Frame, at: Places, plan: SignPlan) => {
    const points = pointsIn(frame, at);
    const found = placeEnds(endPlan, points.map((p) => p.y), frame.plot);
    const names = (found?.at ?? []).map((y, i) => ({ y, half: endPlan.lines[i]!.length * sizes.body * 0.65 }));
    const beside = plan.placed.filter((s) => {
      const bottom = frame.plot.y + frame.plot.height - s.height;
      return names.some(({ y, half }) => y + half > bottom - signSize(s, plan.turned).tall && y - half < bottom);
    });
    return {
      points, at: found?.at ?? null,
      left: Math.max(...points.map((p) => p.x), spec.y.grid ? frame.plot.x + frame.plot.width : 0, ...beside.map((s) => s.x + signSize(s, plan.turned).half)) + sizes.body * (found?.moved ? 1.6 : 0.45)
    };
  };
  let below: ReturnType<typeof countTable> | undefined;
  const settle = () => {
    const plotHeight = Math.max(PLOT_HEIGHT.least, Math.min(PLOT_HEIGHT.most, ctx.width * PLOT_HEIGHT.share));
    const least = sizes.small * 0.6;
    let head = least;
    let right = ends.length ? endPlan.width + sizes.body : 0;
    let own = ctx.width;
    let height = ctx.height ?? plotHeight + 60;
    let plotWidth = ctx.width - 50 - right;
    let out!: { frame: Frame; plan: SignPlan; at: Places; names: ReturnType<typeof periodNames>; width: number };
    for (let pass = 0; pass < 10; pass += 1) {
      const first = result.even ? plotWidth / places.length / 2 : makeScale(resolveDomain({ ...(xAxisFor(plotWidth) as NumericAxis).request }), 0, plotWidth).clamp(places[0]!);
      below = spec.showN ? countTable(result, series, xOf, first, ctx) : undefined;
      const frame: Frame = layoutFrame({
        x: xAxisFor(plotWidth), y: yAxis, legend: { entries, position: spec.legend }, notes, headroom: head, marginRight: right,
        below
      }, { ...ctx, width: own, height, minInsets: own < ctx.width ? { ...ctx.minInsets, right: undefined } : ctx.minInsets });
      const at = placesIn(frame);
      const names = periodNames(periodsIn(frame).map((p) => ({ ...p, label: p.label })), frame.plot, ctx);
      const spare = ctx.height === null ? plotHeight * 0.6 : Math.min(ctx.height * 0.4, frame.plot.height + head - 60) - names.height;
      const base = frame.plot.y + frame.plot.height;
      const crossing = [...(reference === null ? [] : [reference]), ...(zero ? [0] : [])].map((v) => base - at.y(v));
      const plan = signs.plan(frame, (t) => xOf(frame.plot, frame.x, t), topsIn(frame, at), crossing, Math.max(0, spare));
      out = { frame, plan, at, names, width: own };
      const wanted = plan.need + names.height;
      let nextHead = Math.max(least, wanted + (wanted > 0 ? air : 0));
      const over = Math.max(0, (ends.length ? namesIn(frame, at, plan).left : 0) + endPlan.width + 1 - (frame.plot.x + frame.plot.width));
      let nextRight = ends.length ? over : 0;
      const nextWidth = Math.max(60, Math.min(ctx.width, frame.insets.left + frame.insets.right + TIME_WIDTH * Math.max(2, places.length)));
      const nextHeight = ctx.height ?? plotHeight + frame.insets.top + frame.insets.bottom + nextHead - head;
      if (Math.abs(nextHead - head) < 0.3 && Math.abs(nextRight - right) < 0.3 && Math.abs(nextHeight - height) < 0.3 && Math.abs(nextWidth - own) < 0.3
        && Math.abs(frame.plot.width - plotWidth) < 0.3) break;
      // Later passes only add room, or two solutions could take turns.
      if (pass > 4) {
        nextHead = Math.max(head, nextHead);
        nextRight = Math.max(right, nextRight);
      }
      head = nextHead;
      right = nextRight;
      height = nextHeight;
      own = nextWidth;
      plotWidth = frame.plot.width;
    }
    return out;
  };
  const { frame, plan, at, names, width } = settle();
  const { plot } = frame;

  // ------------------------------------------------------------------- drawing
  const top = plot.y - plan.need;
  const base = plot.y + plot.height;
  /** A line at one time ends below the signs that stand there. */
  const signsAbove = (x: number) => Math.min(base - top, ...plan.placed.filter((s) => Math.abs(s.x - x) < signSize(s, plan.turned).half + 1).map((s) => s.height - 1.5));
  const behind = periodsIn(frame).flatMap((p): SceneNode[] => (p.to - p.from < 0.5
    ? [line(p.from, base - signsAbove(p.from), p.from, base, { stroke: p.color ?? style.ink, strokeWidth: style.axisWidth, dash: referenceDash, target: 'time.periods' })]
    : [rect(p.from, top, p.to - p.from, base - top, { fill: p.color ?? style.ink, fillOpacity: p.color ? 0.13 : p.index % 2 ? 0.1 : 0.065, target: 'time.periods' })]));
  // Names that stand in the plot, after the last time, are not struck out.
  const acrossTo = ends.length ? Math.min(plot.x + plot.width, namesIn(frame, at, plan).left - 2) : plot.x + plot.width;
  for (const v of [reference, zero ? 0 : null]) {
    if (v === null || !frame.y.contains(v)) continue;
    behind.push(line(plot.x, at.y(v), acrossTo, at.y(v), {
      stroke: style.ink, strokeWidth: style.axisWidth, ...(v === reference ? { dash: referenceDash, target: 'time.reference' } : { target: 'axis.y', opacity: 0.55 })
    }));
  }
  const nodes: SceneNode[] = [];
  const middle = result.centre !== 'none';
  if (middle && spec.errors === 'band') series.forEach((s, g) => nodes.push(...groupBand(result, g, s, at)));
  if (withSubjects) nodes.push(...subjectLines(result, series, at, ctx));
  if (middle) {
    series.forEach((s, g) => nodes.push(...groupLine(result, g, s, at, spec, ctx)));
    if (spec.errors === 'bars') series.forEach((s, g) => nodes.push(...groupBars(result, g, s, at, spec, ctx)));
    series.forEach((s, g) => {
      // A line of one point would be nothing at all.
      if (spec.markers || cells[g]!.filter((c) => c.shown).length === 1) nodes.push(...groupMarkers(result, g, s, at, ctx));
    });
  }

  const beside: SceneNode[] = [...names.draw(top), ...signs.draw(plan, frame, series.map((s) => s.color))];
  if (ends.length) {
    const found = namesIn(frame, at, plan);
    if (!found.at || plot.width < ctx.width * 0.3 || found.left + endPlan.width > frame.width + 0.5) return null;
    beside.push(...drawEnds(ends, endPlan, found.at, found.points, found.left, ctx));
  }

  // ------------------------------------------------------------------ warnings
  if (frame.categorySize < 5) warnings.push('The names of the times are too small to read. Make the figure wider, or use times as numbers.');
  else if (frame.namesCut) warnings.push('Some names are shortened, because there is no room for them in full.');
  if (frame.legendMoved) warnings.push(LEGEND_MOVED);
  const uncounted = below?.missing() ?? 0;
  if (uncounted) warnings.push(`The number measured is left out at ${uncounted} ${uncounted === 1 ? 'time' : 'times'}, where it does not fit. Make the figure wider.`);
  const missing = signs.count - plan.placed.length;
  if (missing > 0) {
    warnings.push(plan.placed.length ? `Only ${plan.placed.length} of ${signs.count} signs fit above the time points, those with the smallest P values. The Results tab lists all.`
      : 'The signs above the time points do not fit. Make the figure larger; the Results tab lists all tests.');
  }
  for (const { problem } of [frame.y, frame.x]) if (problem) warnings.push(problem);
  const cutX = !result.even && (spec.x.min !== null || spec.x.max !== null) && places.some((p) => !frame.x.contains(p));
  const cutY = (spec.y.min !== null || spec.y.max !== null) && all.some((v) => !frame.y.contains(v));
  if (cutX || cutY) warnings.push('Part of the data lies outside the limits of the axes.');
  if (log && middle && spec.errors !== 'none' && cells.some((row) => row.some((c) => c.shown?.low != null && c.shown.low <= 0))) {
    warnings.push('Some error bars reach 0 or below, which a logarithmic axis cannot show, so they run off its end. Geometric means or medians avoid this.');
  }

  const clip = cutX || cutY || log;
  const panel = clip ? frame.finish([group(nodes)], beside) : frame.finish([], [...nodes, ...beside]);
  panel.nodes.unshift(...behind);
  // Alone in a figure the graph stands in the middle; beside others it lines up with them.
  const shift = ctx.minInsets ? 0 : (ctx.width - width) / 2;
  return {
    ...panel, width: ctx.width, warnings, plot: { ...plot, x: plot.x + shift }, nodes: shift ? [group(panel.nodes, { dx: shift })] : panel.nodes
  };
}
