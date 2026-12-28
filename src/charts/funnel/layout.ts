import type { Domain } from '@core/axis/scale';
import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { type Frame, type FrameSpec, layoutFrame, type NumericAxis, withClearLegend } from '@core/chart/frame';
import { alongLine, type LabelRequest, placeLabels } from '@core/chart/pointLabels';
import { resolveSeries, type Series, seriesLegend } from '@core/chart/series';
import { layoutFrameWithText, type Mark } from '@core/chart/statText';
import { formatFixed } from '@core/format/numbers';
import { LEGEND_MOVED, type LegendEntry } from '@core/legend';
import { measureLong, measureShort, zFor } from '@core/meta/studies';
import { band, group, line, marker, path, type Point, polyline, text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { seriesColor } from '@core/style';
import { plainText } from '@core/text/rich';
import type { FunnelResult, FunnelStudy } from './compute';
import type { FunnelSpec } from './spec';
import { statLines } from './text';

/** Significance regions from the middle outwards: two-sided P at the outer edge, and the shade. */
const CONTOURS = [
  { p: 0.1, z: 1.6448536269514722, fill: '#FFFFFF' },
  { p: 0.05, z: 1.959963984540054, fill: '#C8C8C8' },
  { p: 0.01, z: 2.5758293035489004, fill: '#DEDEDE' },
  { p: 0, z: Infinity, fill: '#F1F1F1' }
];
const NULL_LINE = '#8F8F8F';

export const xTitle = (spec: FunnelSpec): string => measureLong(spec);
export const yTitle = (spec: FunnelSpec, ratio: boolean): string => {
  const name = plainText(measureShort(spec)).length > 12 ? 'ratio' : measureShort(spec);
  const of = ratio ? ` of log ${name}` : '';
  return spec.yShows === 'n' ? 'Number of participants' : spec.yShows === 'precision' ? `Precision (1/SE${of})` : `Standard error${of}`;
};

export const funnelLayout = (result: FunnelResult, spec: FunnelSpec, ctx: LayoutContext): PanelLayout =>
  withClearLegend(spec, (s) => drawGraph(result, s, ctx));

function drawGraph(result: FunnelResult, spec: FunnelSpec, ctx: LayoutContext): PanelLayout {
  const { style, sizes } = ctx;
  const { ratio, studies, centre, fill, extra } = result;
  const f = ratio ? Math.exp : (v: number) => v;
  const nullValue = ratio ? 1 : 0;
  const z = zFor(spec.level);
  const height = (s: { se: number; n: number | null }) => (spec.yShows === 'se' ? s.se : spec.yShows === 'precision' ? 1 / s.se : s.n!);
  const filled = (fill?.added ?? []).map((e) => ({ x: f(e.y), y: height({ se: Math.sqrt(e.v), n: studies[e.from]!.n }), from: studies[e.from]! }));
  const heights = [...studies.map(height), ...filled.map((s) => s.y)];
  const withLimits = spec.yShows !== 'n' && spec.limits;
  const withContours = spec.yShows !== 'n' && spec.contours;

  const yRequest: NumericAxis['request'] = {
    values: heights, options: { ...spec.y, scale: spec.yShows === 'n' ? spec.y.scale : 'linear' }, bounds: [0, null],
    includeZero: spec.yShows === 'se', padding: 0.03
  };
  const { x: axis } = spec;
  const frameFor = (limits: number[]): FrameSpec => ({
    x: {
      kind: 'number', title: axis.title || xTitle(spec), grid: axis.grid, edit: 'spec.x.title', keep: spec.showNull ? nullValue : undefined,
      request: {
        values: [...studies.map((s) => s.x), ...filled.map((s) => s.x), ...limits, f(centre)],
        options: { ...axis, scale: ratio ? axis.scale : 'linear' }, reference: spec.showNull ? nullValue : undefined, toTicks: false,
        bounds: ratio ? [0, null] : undefined
      }
    },
    y: { kind: 'number', title: spec.y.title || yTitle(spec, ratio), grid: spec.y.grid, edit: 'spec.y.title', request: yRequest, reversed: spec.yShows === 'se' },
    legend: { entries: legendEntries(result, spec, ctx, withContours), position: spec.legend },
    aspect: 0.8
  });
  // The funnel is widest where precision is lowest, and the x axis has to hold that end of it.
  const limitsAt = (domain: Domain): number[] => {
    const se = spec.yShows === 'se' ? domain.max : 1 / Math.max(domain.min, Math.min(...heights) * 0.9);
    const reach = z * Math.sqrt(se ** 2 + extra);
    return [f(centre - reach), f(centre + reach)];
  };
  const frameSpec = frameFor(withLimits ? limitsAt(layoutFrame(frameFor([]), ctx).y) : []);

  const curves = (frame: Frame, middle: number, width: (se: number) => number): { left: Point[]; right: Point[] } => {
    const { plot, y } = frame;
    const pin = (value: number) => Math.min(plot.x + plot.width * 2, Math.max(plot.x - plot.width, frame.x.at(value)));
    const left: Point[] = [];
    const right: Point[] = [];
    const count = 48;
    for (let i = 0; i <= count; i += 1) {
      const at = y.min + ((y.max - y.min) * i) / count;
      const se = spec.yShows === 'se' ? at : 1 / Math.max(at, 1e-300);
      left.push([pin(f(middle - width(se))), y.at(at)]);
      right.push([pin(f(middle + width(se))), y.at(at)]);
    }
    return { left, right };
  };
  const pseudo = (frame: Frame) => curves(frame, centre, (se) => z * Math.sqrt(se * se + extra));

  const verticals = [
    ...(spec.showNull ? [{ at: nullValue, stroke: NULL_LINE, strokeWidth: style.axisWidth, dash: undefined }] : []),
    ...(spec.pooledLine && result.pooled ? [{ at: f(result.pooled.y), stroke: style.ink, strokeWidth: style.dataWidth * 0.85, dash: undefined }] : []),
    ...(spec.pooledLine && fill?.k0 ? [{ at: f(fill.adjusted.y), stroke: style.ink, strokeWidth: style.dataWidth * 0.85, dash: ADJUSTED_DASH }] : [])
  ];
  const size = Math.max(3, sizes.body * 0.72 * Math.min(1, (60 / studies.length) ** 0.25)) * spec.markerScale;
  const marks = (frame: Frame): Mark[] => {
    const limits = withLimits ? pseudo(frame) : { left: [], right: [] };
    return [
      ...studies.map((s) => ({ x: frame.x.at(s.x), y: frame.y.at(height(s)), r: size / 2 })),
      ...filled.map((s) => ({ x: frame.x.at(s.x), y: frame.y.at(s.y), r: size / 2 })),
      ...alongLine(limits.left), ...alongLine(limits.right),
      ...verticals.flatMap((v) => alongLine([[frame.x.at(v.at), frame.plot.y], [frame.x.at(v.at), frame.plot.y + frame.plot.height]]))
    ].filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y));
  };

  const { frame, nodes: written, box } = layoutFrameWithText(frameSpec, ctx, {
    lines: statLines(result, spec, style.numbers), place: spec.textPlace, target: 'stats', marks
  });
  const { plot, x, y } = frame;
  const bottom = plot.y + plot.height;

  // ------------------------------------------------------------- background
  if (withContours) {
    const areas = [...CONTOURS].reverse().map((c): SceneNode => {
      if (c.z === Infinity) {
        return path(polyline([[plot.x, plot.y], [plot.x + plot.width, plot.y], [plot.x + plot.width, bottom], [plot.x, bottom]], true), { fill: c.fill, target: 'funnel.regions' });
      }
      const { left, right } = curves(frame, 0, (se) => c.z * se);
      return path(band(left, right), { fill: c.fill, target: 'funnel.regions' });
    });
    frame.back.unshift(group(areas, { clip: plot }));
  }
  const data: SceneNode[] = [];
  if (withLimits) {
    const { left, right } = pseudo(frame);
    const dashed = { stroke: style.ink, strokeWidth: style.axisWidth, dash: [3, 2.2], target: 'funnel.regions' };
    if (spec.shade && !withContours) frame.back.unshift(group([path(band(left, right), { fill: '#F3F3F3', target: 'funnel.regions' })], { clip: plot }));
    data.push(path(polyline(left), dashed), path(polyline(right), dashed));
  }
  for (const v of verticals) {
    if (x.contains(v.at)) data.push(line(x.at(v.at), plot.y, x.at(v.at), bottom, { stroke: v.stroke, strokeWidth: v.strokeWidth, dash: v.dash, target: 'funnel.regions' }));
  }

  // ---------------------------------------------------------------- studies
  const series = groupSeries(result, spec, ctx);
  const seriesOf = (s: FunnelStudy): Series => series.get(s.group)!;
  // Points within the axes are drawn whole, also when they touch an edge.
  const points: SceneNode[] = [];
  for (const s of filled) {
    if (!x.contains(s.x) || !y.contains(s.y)) continue;
    const { color, shape } = seriesOf(s.from);
    points.push(marker(shape, x.at(s.x), y.at(s.y), size, { fill: '#FFFFFF', stroke: color, strokeWidth: style.dataWidth * 0.8, target: 'funnel.fill' }));
  }
  for (const s of studies) {
    if (!x.contains(s.x) || !y.contains(height(s))) continue;
    const { color, shape } = seriesOf(s);
    points.push(marker(shape, x.at(s.x), y.at(height(s)), size, {
      fill: color, fillOpacity: 0.85, stroke: '#FFFFFF', strokeWidth: 0.35, target: `row:${s.id}`
    }));
  }

  // ------------------------------------------------------------------ names
  const warnings: string[] = frame.legendMoved ? [LEGEND_MOVED] : [];
  const names: SceneNode[] = [];
  if (spec.labels !== 'none') {
    const inside = studies.filter((s) => s.label && (spec.labels === 'all' || s.outside) && x.contains(s.x) && y.contains(height(s)))
      .sort((a, b) => Math.abs(b.effect.y - centre) / b.se - Math.abs(a.effect.y - centre) / a.se);
    const requests: LabelRequest[] = inside.map((s) => ({ x: x.at(s.x), y: y.at(height(s)), r: size / 2, label: s.label }));
    const { placed, dropped } = placeLabels(requests, {
      plot, font: { family: style.font, size: sizes.small }, marks: marks(frame), blocked: [box, frame.legendBox].filter((b) => b !== null)
    });
    for (const p of placed) {
      const { id } = inside[p.index]!;
      if (p.leader) names.push(line(...p.leader, { stroke: NULL_LINE, strokeWidth: 0.4 }));
      names.push(text(p.x, p.y, requests[p.index]!.label, sizes.small, { anchor: p.anchor, target: 'funnel.labels', edit: `cell.${id}.label` }));
    }
    if (dropped) warnings.push(`${dropped} study ${dropped === 1 ? 'name does' : 'names do'} not fit. Make the graph larger, or name only the studies outside the funnel.`);
  }
  const outsideAxis = studies.filter((s) => !x.contains(s.x) || !y.contains(height(s))).length;
  if (outsideAxis) warnings.push(`${outsideAxis} ${outsideAxis === 1 ? 'study lies' : 'studies lie'} beyond the axis limits you set.`);

  return { ...frame.finish(data, [...points, ...names, ...written]), warnings };
}

const ADJUSTED_DASH = [5, 2.5];

/** The look of each group; a single one takes the colour chosen for all studies. */
function groupSeries(result: FunnelResult, spec: FunnelSpec, ctx: LayoutContext): Map<string, Series> {
  const series = resolveSeries(result.groups, spec.groups, ctx.style);
  if (series.length === 1) series[0] = { ...series[0]!, color: spec.color ?? seriesColor(ctx.style, 0), shape: 'circle' };
  return new Map(series.map((s) => [s.name, s]));
}

function legendEntries(result: FunnelResult, spec: FunnelSpec, ctx: LayoutContext, withContours: boolean): LegendEntry[] {
  const { style } = ctx;
  const series = [...groupSeries(result, spec, ctx).values()];
  const entries: LegendEntry[] = [];
  if (series.length > 1) {
    entries.push(...series.filter((s) => !s.hidden).map((s) => seriesLegend(s, 'marker')));
  }
  if (result.fill?.k0) {
    entries.push({ key: 'marker', label: 'Filled-in studies', color: series.length > 1 ? style.ink : series[0]!.color, fill: '#FFFFFF', target: 'funnel.fill' });
    if (spec.pooledLine) {
      entries.push(
        { key: 'line', label: 'Pooled estimate', color: style.ink, target: 'funnel.regions' },
        { key: 'line', label: 'Adjusted estimate', color: style.ink, dash: ADJUSTED_DASH, target: 'funnel.regions' }
      );
    }
  }
  if (withContours) {
    const p = (value: number) => {
      const digits = formatFixed(value, 2, style.numbers);
      return style.numbers.leadingZeroP ? digits : digits.replace(/^0/, '');
    };
    const { pSymbol } = style.numbers;
    CONTOURS.forEach((c, i) => {
      const inner = CONTOURS[i - 1]?.p;
      const label = inner === undefined ? `${pSymbol} > ${p(c.p)}` : c.p === 0 ? `${pSymbol} < ${p(inner)}` : `${p(c.p)} < ${pSymbol} < ${p(inner)}`;
      entries.push({ key: 'swatch', label, color: '#A0A0A0', fill: c.fill, target: 'funnel.regions' });
    });
  }
  return entries;
}
