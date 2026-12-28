import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { type CategoricalAxis, type Frame, layoutFrame, type NumericAxis, withClearLegend } from '@core/chart/frame';
import { resolveSeries, type Series, seriesLegend, seriesTarget } from '@core/chart/series';
import { LEGEND_MOVED, type LegendEntry } from '@core/legend';
import { group, line } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { seriesColor, usesPatterns } from '@core/style';
import type { GroupsResult } from './compute';
import { beforeAfter, direction, directionColors, lineRuns } from './lines';
import { bar, boxMark, centreLine, dots, errorBars, meanMark, type Paint, paintFor, type Pen, type Slot, violinMark } from './marks';
import { makeSigns, reach, type SignPlan } from './signs';
import type { GroupsSpec } from './spec';
import { fitSwarms, jitter } from './swarm';
import { testLine } from './wording';

/** `target` and `edit` for a subgroup; groups use the usual "series:". */
export const subgroupTarget = (name: string): string => `sub:${name}`;

export interface Looks {
  groups: Series[];
  subgroups: Series[];
  fill: 'solid' | 'light' | 'outline';
}

/** Colours and names of everything shown. */
export function looksOf(result: GroupsResult, spec: GroupsSpec, ctx: Pick<LayoutContext, 'style'>): Looks {
  const shown = (names: string[], settings: GroupsSpec['groups']) => resolveSeries(names, settings, ctx.style).filter((s) => !s.hidden);
  return {
    groups: shown(result.allGroups, spec.groups), subgroups: result.clustered ? shown(result.allSubgroups, spec.subgroups) : [],
    // Points and both halves of an error bar have to show up on the fill.
    fill: spec.fill !== 'auto' ? spec.fill : (result.display === 'bar' && !spec.points) || result.display === 'mean' ? 'solid' : 'light'
  };
}

/** What a blank title of the value axis becomes. */
export const valueTitle = (result: GroupsResult, spec: GroupsSpec): string => spec.y.title || result.valueName;

/** How wide one group may get, so that two bars do not fill a page. */
const bandLimit = (subgroups: number): number => (subgroups > 1 ? 26 + subgroups * 30 : 88);
const PLOT_HEIGHT = { least: 128, most: 185, share: 0.6 };

interface Drawing {
  frame: Frame;
  plan: SignPlan;
  width: number;
}

export const groupsLayout = (result: GroupsResult, spec: GroupsSpec, ctx: LayoutContext): PanelLayout =>
  withClearLegend(spec, (s) => drawGraph(result, s, ctx));

function drawGraph(result: GroupsResult, spec: GroupsSpec, ctx: LayoutContext): PanelLayout {
  const { style, sizes } = ctx;
  const { cells, groups, subgroups, display } = result;
  const upright = spec.orientation === 'vertical';
  const looks = looksOf(result, spec, ctx);
  const width = subgroups.length;
  const warnings: string[] = [];
  const side: 'both' | 'up' = spec.errors === 'auto' ? (display === 'bar' && looks.fill === 'solid' ? 'up' : 'both') : spec.errors;
  const log = spec.y.scale === 'log';

  const one = seriesColor(style, 0);
  const paints: Paint[] = cells.map((_, i) => {
    const own = result.clustered ? looks.subgroups[i % width]! : looks.groups[Math.floor(i / width)]!;
    // Lines coloured by direction would clash with the colours of the groups.
    const color = display === 'lines' && spec.lineColor === 'direction' ? style.ink : !result.clustered && spec.colorBy === 'one' ? spec.color ?? one : own.color;
    return paintFor(color, looks.fill, ctx, result.clustered && usesPatterns(style) ? own.slot : 0, result.clustered ? own.shape : 'circle');
  });

  // ---------------------------------------------------------------- the axes
  const count = (g: number) => subgroups.map((_, s) => cells[g * width + s]!.n).map((n) => (Number.isNaN(n) ? '?' : n)).join(', ');
  const category: CategoricalAxis = {
    kind: 'category', labels: looks.groups.map((g) => g.label), title: spec.x.title, edit: 'spec.x.title', target: 'axis.x',
    labelEdit: (i) => seriesTarget(looks.groups[i]!.name), sublabels: spec.showN ? groups.map((_, g) => `*n* = ${count(g)}`) : undefined
  };
  const reached = reach(result.cells, result, spec, side);
  const value: NumericAxis = {
    kind: 'number', title: valueTitle(result, spec), edit: 'spec.y.title', target: 'axis.y', grid: spec.y.grid,
    count: upright ? undefined : Math.max(3, Math.min(8, Math.round(ctx.width / 62))),
    // An axis for amounts that are never negative does not go below 0.
    request: { values: reached, options: spec.y, includeZero: display === 'bar', bounds: reached.every((v) => v >= 0) ? [0, null] : undefined }
  };
  const legend = { entries: legendEntries(result, spec, looks, paints, ctx), position: spec.legend };
  const notes = spec.showTest ? [testLine(result, style.numbers)] : [];

  const penFor = (frame: Frame): Pen => {
    const scale = upright ? frame.y : frame.x;
    return { at: scale.clamp, free: scale.at, point: upright ? (a, v) => [a, v] : (a, v) => [v, a], up: upright ? -1 : 1 };
  };
  const slotsFor = (frame: Frame): Slot[] => cells.map((_, i) => {
    const cluster = frame.band * Math.min(0.96, (result.clustered ? 0.8 : 0.62) * spec.barWidth);
    const each = Math.min(cluster / width, sizes.body * 7);
    const s = i % width;
    return {
      centre: frame.centres[Math.floor(i / width)]! + (s - (width - 1) / 2) * each, width: result.clustered ? each * 0.88 : each, paint: paints[i]!,
      target: result.clustered ? subgroupTarget(cells[i]!.subgroup) : seriesTarget(cells[i]!.group)
    };
  });

  // Signs of significance need room, which changes the plot, which changes the signs.
  const signs = makeSigns(result, spec, ctx, side, legend.entries);
  const drawing = settle();
  function settle(): Drawing {
    const plotHeight = upright ? Math.max(PLOT_HEIGHT.least, Math.min(PLOT_HEIGHT.most, ctx.width * PLOT_HEIGHT.share))
      : groups.length * Math.max(20, Math.min(34, 240 / groups.length), result.clustered ? width * 12 + 10 : 0, spec.x.title ? 64 / groups.length : 0);
    const least = sizes.small * 0.6;
    let head = 0;
    let most = signs.count;
    let own = ctx.width;
    let height = ctx.height ?? plotHeight + 60;
    let out!: Drawing;
    for (let pass = 0; pass < 10; pass += 1) {
      const frame = layoutFrame({
        x: upright ? category : value, y: upright ? value : category, legend, notes,
        ...(upright ? { headroom: Math.max(least, head) } : { marginRight: head })
      }, { ...ctx, width: own, height, minInsets: own < ctx.width ? { ...ctx.minInsets, right: undefined } : ctx.minInsets });
      // Brackets get what a graph of a sensible size leaves over.
      const spare = !upright ? Math.min(ctx.width * 0.42, frame.plot.width + head - 50)
        : ctx.height === null ? plotHeight * 1.1 : Math.min(ctx.height * 0.45, frame.plot.height + Math.max(least, head) - 48);
      const plan = signs.plan(frame, penFor(frame), slotsFor(frame), spare, most);
      out = { frame, plan, width: own };
      // Wide figures of few groups keep their proportions instead of stretching.
      const fullWidth = upright ? frame.insets.left + frame.insets.right + bandLimit(width) * groups.length : ctx.width;
      const nextWidth = Math.min(ctx.width, Math.max(fullWidth, 60));
      const nextHeight = ctx.height ?? plotHeight + frame.insets.top + frame.insets.bottom + (upright ? Math.max(least, plan.need) - Math.max(least, head) : 0);
      if (Math.abs(plan.need - head) < 0.3 && Math.abs(nextHeight - height) < 0.3 && Math.abs(nextWidth - own) < 0.3) break;
      // Later passes only move one way, or two solutions could take turns.
      const settled = pass > 3 && plan.shown.length >= most;
      if (pass > 3) most = plan.shown.length;
      head = settled ? Math.max(head, plan.need) : plan.need;
      height = nextHeight;
      own = nextWidth;
    }
    return out;
  }
  const { frame } = drawing;
  if (frame.categorySize < 5) warnings.push('The names are too small to read. Make the figure larger, turn the graph sideways, or show fewer groups.');
  else if (frame.namesCut) warnings.push('Some names are shortened, because there is no room for them in full.');
  if (frame.legendMoved) warnings.push(LEGEND_MOVED);
  const pen = penFor(frame);
  const slots = slotsFor(frame);
  warnings.push(...signs.warnings(drawing.plan, slots));
  const scale = upright ? frame.y : frame.x;
  if (scale.problem) warnings.push(scale.problem);
  if (display === 'bar') {
    if (log) warnings.push('Bars on a logarithmic axis start at an arbitrary value, so compare their ends and not their lengths. Points or boxes suit this axis better.');
    else if (!scale.contains(0)) warnings.push('The axis does not start at 0, which makes the differences between bars look larger than they are.');
  }
  const all = reached.filter((v) => !log || v > 0);
  const cut = (spec.y.min !== null || spec.y.max !== null) && all.some((v) => !scale.contains(v));
  if (cut) warnings.push('Part of the data lies outside the limits of the axis.');

  // --------------------------------------------------------------- the marks
  const marks = drawMarks();
  function drawMarks(): SceneNode[] {
    if (display === 'lines') return beforeAfter(pen, slots, result, spec, side, ctx);
    const nodes: SceneNode[] = [];
    const base = log || !scale.contains(0) ? (scale.max < 0 ? scale.to : scale.from) : scale.at(0);
    const highest = cells.map((c) => (c.violin ? Math.max(...c.violin.density) : 0));
    const tallest = Math.max(...highest, 1e-300);
    const asDots = (i: number) => display === 'dots' || (display === 'violin' && !cells[i]!.violin);
    // Dots first need places, which depend on one another through their common size.
    const withDots = cells.map((c, i) => ((spec.points || asDots(i)) ? c.values.map((v) => v.value).filter((v) => scale.contains(v)) : []));
    const most = Math.max(1, ...withDots.map((v) => v.length));
    const size = sizes.body * (most > 400 ? 0.28 : most > 120 ? 0.36 : 0.46) * spec.pointSize;
    const room = slots.map((s) => s.width * (display === 'dots' ? 1.25 : 0.86));
    const placed = spec.pointLayout === 'swarm' ? fitSwarms(withDots.map((v) => v.map(pen.at)), room, size)
      : { size, offsets: withDots.map((v, i) => jitter(v.length, room[i]! * 0.36, i)) };
    cells.forEach((cell, i) => {
      const slot = slots[i]!;
      const point = (over: 'solid' | 'light' | 'nothing') => dots(pen, slot, withDots[i]!, placed.offsets[i]!, placed.size, over, ctx);
      if (display === 'bar') {
        if (!cell.shown) return;
        const { value: v, low, high } = cell.shown;
        nodes.push(...bar(pen, slot, v, base, ctx), ...point(slot.paint.solid ? 'solid' : 'light'));
        const direction = side === 'both' ? 'both' : v < 0 && !log ? 'down' : 'up';
        if (low !== null && high !== null) nodes.push(...errorBars(pen, slot, low, high, v, direction, style.ink, ctx));
      } else if (asDots(i)) nodes.push(...point('nothing'), ...centreLine(pen, slot, cell, side, ctx));
      else if (display === 'box') nodes.push(...boxMark(pen, slot, cell, spec, ctx, spec.outliers && !spec.points), ...point(slot.paint.solid ? 'solid' : 'light'));
      else if (display === 'violin') {
        nodes.push(...violinMark(pen, slot, cell, spec, ctx, spec.violinWidth === 'area' ? tallest : highest[i]!), ...point(slot.paint.solid ? 'solid' : 'light'));
      } else nodes.push(...point('light'), ...meanMark(pen, slot, cell, side, ctx));
    });
    if (display === 'bar' && !log && scale.min < 0 && scale.max > 0) {
      const ends = upright ? [frame.plot.x, frame.plot.x + frame.plot.width] : [frame.plot.y, frame.plot.y + frame.plot.height];
      nodes.push(line(...pen.point(ends[0]!, scale.at(0)), ...pen.point(ends[1]!, scale.at(0)), { stroke: style.ink, strokeWidth: style.axisWidth, target: 'axis.y' }));
    }
    return nodes;
  }

  const above = signs.draw(drawing.plan, frame, pen, slots);
  const panel = cut ? frame.finish(marks, above) : frame.finish([], [...marks, ...above]);
  // Alone in a figure the graph stands in the middle; beside others it lines up with them.
  const shift = ctx.minInsets ? 0 : (ctx.width - drawing.width) / 2;
  return {
    ...panel, width: ctx.width, warnings, plot: { ...frame.plot, x: frame.plot.x + shift }, nodes: shift ? [group(panel.nodes, { dx: shift })] : panel.nodes
  };
}

function legendEntries(result: GroupsResult, spec: GroupsSpec, looks: Looks, paints: readonly Paint[], ctx: LayoutContext): LegendEntry[] {
  const { display } = result;
  const entries = looks.subgroups.map((s, i): LegendEntry => {
    const paint = paints[i]!;
    const own = { target: subgroupTarget(s.name), edit: subgroupTarget(s.name), fill: paint.fill === 'none' ? '#FFFFFF' : paint.fill };
    return display === 'dots' || display === 'mean' || display === 'lines' ? seriesLegend(s, 'marker', { ...own, shape: paint.shape })
      : seriesLegend(s, 'swatch', { ...own, hatch: paint.pattern ? { pattern: paint.pattern, stroke: paint.solid ? paint.detail : paint.color } : undefined });
  });
  if (display === 'lines' && spec.lineColor === 'direction') {
    const { up, down } = directionColors(ctx);
    const ways = new Set(lineRuns(result, spec).flatMap((run) => result.pairing.subjects.map((s) => direction(s.values, run))));
    if (ways.has(1)) entries.push({ key: 'line', label: 'Increase', color: up, target: 'groups.lines' });
    if (ways.has(-1)) entries.push({ key: 'line', label: 'Decrease', color: down, target: 'groups.lines' });
  }
  return entries;
}
