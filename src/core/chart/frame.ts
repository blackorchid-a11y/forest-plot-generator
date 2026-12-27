import {
  categorySize, type CategoryLayout, drawCategoryAxis, drawRowsAxis, drawXAxis, drawYAxis, MIN_TITLE_LENGTH, type RowsLayout, rowsSize, xAxisOverhang, xAxisSize,
  type XAxisLayout, yAxisSize, type YAxisLayout
} from '../axis/draw';
import { type Domain, type DomainRequest, makeScale, resolveDomain, type Scale } from '../axis/scale';
import { layoutLegend, LEGEND_MOVED, type LegendEntry, type LegendLayout, type LegendPosition } from '../legend';
import { group, line, rect, text } from '../scene/build';
import { inkIn } from '../scene/ink';
import type { Rect, SceneNode } from '../scene/types';
import { lineHeight, measureText, wrapText } from '../text/measure';
import type { Insets, LayoutContext, PanelLayout } from './contract';

// The rectangular frame that every x-y chart shares: it measures titles, axes,
// legend, notes and anything drawn under the axis, gives what is left to the
// plotting area, and draws the furniture around it.

export interface NumericAxis {
  kind: 'number';
  request: Omit<DomainRequest, 'count'>;
  title: string;
  grid?: boolean;
  /** Tick label that is never dropped when labels are crowded. */
  keep?: number;
  /** Setting behind the title, for editing in place. */
  edit?: string;
  target?: string;
  /** Wanted number of ticks; by default it depends on the axis length. */
  count?: number;
  /** Highest value first: on the left of a horizontal axis (specificity), at the bottom of a vertical one (standard error). */
  reversed?: boolean;
  /** Tick labels without a minus sign, for bars that run both ways from a middle. */
  absolute?: boolean;
}

export interface CategoricalAxis {
  kind: 'category';
  labels: string[];
  /** Small second line under each label, such as "n = 24". */
  sublabels?: string[];
  title: string;
  edit?: string;
  labelEdit?: (index: number) => string | undefined;
  target?: string;
  /** Leave the axis line out, as when bars run both ways from a line of their own. */
  hideLine?: boolean;
  /** Vertical axes only: height of each row when the figure's height is free. */
  rowHeight?: number;
}

export interface BelowPlot {
  height: number;
  /** Room needed left and right of the plotting area. */
  left?: number;
  right?: number;
  draw: (plot: Rect, top: number, x: Scale | null) => SceneNode[];
}

export interface FrameSpec {
  x: NumericAxis | CategoricalAxis;
  /** Categories run from the top down. Only one of the two axes can have them. */
  y: NumericAxis | CategoricalAxis;
  legend?: { entries: LegendEntry[]; position: LegendPosition };
  /** Drawn between the x axis and the notes, e.g. a risk table. */
  below?: BelowPlot;
  /** Small text under everything. */
  notes?: string[];
  /** Height / width of the whole panel when no height is given. */
  aspect?: number;
  /** Room kept above the plotting area, e.g. for significance brackets. */
  headroom?: number;
  /** Extra room right of the plotting area, e.g. for direct labels. */
  marginRight?: number;
  /** Draw a full box instead of only the two axis lines. */
  boxed?: boolean;
  /** Equal length on both axes, as ROC curves use. */
  square?: boolean;
  /** Longest side of a square plot in points, when the height is free. */
  maxSide?: number;
  /** Keep the y title beside its axis when something else, such as the names in a risk table, widens the left margin. */
  titleBesideAxis?: boolean;
}

export interface Frame {
  plot: Rect;
  /** Not meaningful for a category axis; use `centres` and `band`. */
  x: Scale;
  y: Scale;
  centres: number[];
  band: number;
  /** Text size of the names on a category axis, below the usual one when there are many. */
  categorySize: number;
  /** Some of the names are shortened, or too small to read. */
  namesCut: boolean;
  /** Grid lines, to draw before the data. */
  back: SceneNode[];
  /** Axes, titles, legend and notes, to draw after the data. */
  front: SceneNode[];
  /** The legend was too large for its place and stands above the graph. */
  legendMoved: boolean;
  /** Where a legend inside the plotting area is, so that other text can avoid it. */
  legendBox: Rect | null;
  insets: Insets;
  width: number;
  height: number;
  /** Assembles the panel; `data` is clipped to the plotting area. */
  finish: (data: SceneNode[], unclipped?: SceneNode[]) => PanelLayout;
}

const NOTE_GAP = 5;
const LEGEND_GAP = 5;
export const TICK_SPACING = { x: 58, y: 34 };

export function layoutFrame(spec: FrameSpec, ctx: LayoutContext): Frame {
  const { style, sizes, width } = ctx;
  const note = { family: style.font, size: sizes.small };
  const noteLines = (spec.notes ?? []).filter((n) => n.trim()).flatMap((n) => wrapText(n, note, width));
  const notesHeight = noteLines.length ? NOTE_GAP + noteLines.length * lineHeight(sizes.small) : 0;

  const position = spec.legend?.position ?? 'none';
  const entries = position === 'none' ? [] : spec.legend?.entries ?? [];
  const inside = position.startsWith('inside');
  let legend: LegendLayout = layoutLegend(entries, position === 'right' ? width * 0.4 : width * (inside ? 0.6 : 0.96), ctx, {
    column: position === 'right' || inside
  });

  // A legend of many rows makes the panel taller, not the graph smaller.
  const moreRows = position === 'top' || position === 'bottom' ? Math.max(0, legend.height - lineHeight(sizes.body) * 1.1) : 0;
  const natural = Math.max(width * (spec.aspect ?? 0.72), 90) + (spec.below?.height ?? 0) + notesHeight + moreRows;
  let height = ctx.height ?? natural;

  const min = ctx.minInsets ?? {};
  let top = Math.max(sizes.small * 0.6, spec.headroom ?? 0);
  if (position === 'top' && legend.height) top += legend.height + LEGEND_GAP;
  top = Math.max(top, min.top ?? 0);
  const beside = position === 'right' ? legend.width + LEGEND_GAP * 2 : 0;
  const leastRight = Math.max(sizes.small * 0.8, spec.marginRight ?? 0, spec.below?.right ?? 0);
  let right = Math.max(leastRight + beside, min.right ?? 0);

  let left = Math.max(min.left ?? 0, spec.below?.left ?? 0, 20);
  let bottom = 30;
  let yDomain: Domain | null = null;
  let xDomain: Domain | null = null;
  let xLayout!: XAxisLayout | CategoryLayout;
  let yLayout!: YAxisLayout | RowsLayout;
  let plot: Rect = null!;
  let nearTitle = false;

  let titleRoom = 0;
  /** Without a fixed height, long names, titles and legends make the panel taller; they never squeeze the graph flat. */
  const freeHeight = (rows: { height: number; natural: boolean } | null): number => {
    if (spec.square) return top + Math.max(24, Math.min(width - left - right, spec.maxSide ?? 300)) + bottom;
    const { titleLines } = yLayout;
    if (rows && !rows.natural) return top + bottom + Math.max(rows.height, titleLines.length ? MIN_TITLE_LENGTH : 24);
    // Room once made for a long title stays, or the next pass would take it back.
    if (titleLines.length > 2) titleRoom = Math.max(titleRoom, measureText(spec.y.title, { family: style.font, size: sizes.body }) * 0.55);
    return Math.max(natural, top + bottom + Math.max(Math.min(width * 0.4, 60), Math.min(titleRoom, width * 1.2), rows?.height ?? 0));
  };

  // Axis sizes depend on the plot's size and the other way round, so this is
  // repeated until nothing moves, which seldom takes more than three passes.
  for (let pass = 0; pass < 8; pass += 1) {
    const before: Rect | null = plot;
    let plotWidth = Math.max(width - left - right, 24);
    let plotHeight = Math.max(height - top - bottom, 24);
    if (spec.square) {
      const side = Math.min(plotWidth, plotHeight);
      plotWidth = side;
      plotHeight = side;
    }
    let rows: { height: number; natural: boolean } | null = null;
    if (spec.y.kind === 'number') {
      const domain = resolveDomain({ ...spec.y.request, count: spec.y.count ?? Math.min(7, Math.max(2, Math.round(plotHeight / TICK_SPACING.y))) });
      yDomain = spec.y.absolute ? { ...domain, absolute: true } : domain;
      yLayout = yAxisSize(yDomain, spec.y.title, plotHeight, ctx);
    } else {
      const { labels, sublabels, title, rowHeight } = spec.y;
      const layout = rowsSize(labels, plotHeight / Math.max(1, labels.length), title, plotHeight, Math.max(20, Math.min(width * 0.34, (width - right) * 0.36)), ctx, sublabels);
      rows = { height: labels.length * Math.max(rowHeight ?? 0, layout.needed), natural: rowHeight === undefined };
      yLayout = layout;
    }
    let overhang = 0;
    if (spec.x.kind === 'number') {
      const domain = resolveDomain({ ...spec.x.request, count: spec.x.count ?? Math.min(9, Math.max(2, Math.round(plotWidth / TICK_SPACING.x))) });
      xDomain = spec.x.absolute ? { ...domain, absolute: true } : domain;
      xLayout = xAxisSize(spec.x.title, plotWidth, ctx);
      const reach = xAxisOverhang(xDomain, plotWidth, ctx, spec.x.reversed);
      overhang = reach.left;
      right = Math.max(right, reach.right + 1);
    } else {
      const band = plotWidth / Math.max(1, spec.x.labels.length);
      const category = categorySize(spec.x.labels, band, spec.x.title, plotWidth, ctx, spec.x.sublabels, ctx.height === null ? Infinity : ctx.height * 0.36);
      overhang = Math.max(0, category.overhang - band / 2);
      xLayout = category;
    }
    // Room for slanted names would otherwise part the title from its axis.
    nearTitle = overhang > Math.max(yLayout.width + 1, min.left ?? 0);
    left = Math.max(yLayout.width + 1, overhang, min.left ?? 0, spec.below?.left ?? 0);
    bottom = xLayout.height + (spec.below?.height ?? 0) + notesHeight;
    if (position === 'bottom' && legend.height) bottom += legend.height + LEGEND_GAP;
    bottom = Math.max(bottom, min.bottom ?? 0);
    if (ctx.height === null) height = freeHeight(rows);
    plotWidth = Math.max(width - left - right, 24);
    plotHeight = Math.max(height - top - bottom, 24);
    if (spec.square) {
      const side = Math.min(plotWidth, plotHeight);
      plot = { x: left + (plotWidth - side) / 2, y: top, width: side, height: side };
    } else {
      plot = { x: left, y: top, width: plotWidth, height: plotHeight };
    }
    if (before && Math.abs(before.x - plot.x) + Math.abs(before.width - plot.width) + Math.abs(before.height - plot.height) < 0.05) break;
  }

  // A height that was asked for grows only when it does not even hold the texts.
  height = Math.max(height, top + bottom + 24);
  if (inside && legend.width > plot.width - sizes.body) legend = layoutLegend(entries, plot.width - sizes.body, ctx, { column: true });
  // A legend that is too large for its place in or beside the graph goes above it.
  const tooLarge = inside ? legend.height > plot.height * 0.9 || legend.width > plot.width - sizes.body * 0.5 : position === 'right' && (legend.height > height - plot.y || width - left - right < width * 0.3);
  if (tooLarge) return { ...layoutFrame({ ...spec, legend: { entries, position: 'top' } }, ctx), legendMoved: true };

  const none: Domain = { type: 'linear', min: 0, max: 1, ticks: [] };
  const ends = (axis: FrameSpec['x'], from: number, to: number) => (axis.kind === 'number' && axis.reversed ? [to, from] as const : [from, to] as const);
  const y = makeScale(yDomain ?? none, ...ends(spec.y, plot.y + plot.height, plot.y));
  const x = makeScale(xDomain ?? none, ...ends(spec.x, plot.x, plot.x + plot.width));
  const rows = spec.y.kind === 'category';
  const count = spec.x.kind === 'category' ? spec.x.labels.length : spec.y.kind === 'category' ? spec.y.labels.length : 0;
  const band = count ? (rows ? plot.height : plot.width) / count : 0;
  const centres = Array.from({ length: count }, (_, i) => (rows ? plot.y : plot.x) + band * (i + 0.5));
  const base = plot.y + plot.height;

  const back: SceneNode[] = [];
  const gridLine = { stroke: '#DDDDDD', strokeWidth: Math.max(0.35, style.axisWidth * 0.7) };
  if (spec.y.kind === 'number' && spec.y.grid) {
    for (const t of y.ticks) back.push(line(plot.x, y.at(t), plot.x + plot.width, y.at(t), { ...gridLine, target: 'axis.y' }));
  }
  if (spec.x.kind === 'number' && spec.x.grid) {
    for (const t of x.ticks) back.push(line(x.at(t), plot.y, x.at(t), base, { ...gridLine, target: 'axis.x' }));
  }

  const front: SceneNode[] = [];
  if (spec.boxed) {
    front.push(rect(plot.x, plot.y, plot.width, plot.height, { stroke: style.ink, strokeWidth: style.axisWidth, target: 'axis.x' }));
  }
  if (spec.x.kind === 'number') {
    front.push(...drawXAxis(x, base, xLayout as XAxisLayout, ctx, {
      keep: spec.x.keep, edit: spec.x.edit, target: spec.x.target ?? 'axis.x', page: width
    }));
  } else {
    front.push(...drawCategoryAxis(centres, plot.x, plot.x + plot.width, base, xLayout as CategoryLayout, ctx, {
      edit: spec.x.edit, labelEdit: spec.x.labelEdit, target: spec.x.target ?? 'axis.x', page: width, showLine: !spec.x.hideLine
    }));
  }
  if (spec.y.kind === 'number') {
    front.push(...drawYAxis(y, plot.x, yLayout as YAxisLayout, ctx, {
      edit: spec.y.edit, target: spec.y.target ?? 'axis.y', titleX: spec.square || spec.titleBesideAxis || nearTitle ? undefined : 0
    }));
  } else {
    front.push(...drawRowsAxis(centres, plot.y, base, plot.x, yLayout as RowsLayout, ctx, {
      edit: spec.y.edit, labelEdit: spec.y.labelEdit, target: spec.y.target ?? 'axis.y', showLine: !spec.y.hideLine
    }));
  }

  let legendBox: Rect | null = null;
  let cursor = base + xLayout.height;
  if (spec.below) {
    front.push(...spec.below.draw(plot, cursor, xDomain ? x : null));
    cursor += spec.below.height;
  }
  if (legend.nodes.length) {
    const pad = sizes.body * 0.5;
    const centred = plot.x + (plot.width - legend.width) / 2;
    const fitted = Math.max(0, Math.min(centred, width - legend.width));
    const place: Record<LegendPosition, [number, number]> = {
      top: [fitted, top - Math.max(sizes.small * 0.6, spec.headroom ?? 0) - LEGEND_GAP - legend.height + sizes.small * 0.6],
      bottom: [fitted, cursor + LEGEND_GAP],
      right: [plot.x + plot.width + Math.max(sizes.small * 0.8, spec.marginRight ?? 0) + LEGEND_GAP, plot.y],
      'inside-top-left': [plot.x + pad, plot.y + pad * 0.6],
      'inside-top-right': [plot.x + plot.width - legend.width - pad, plot.y + pad * 0.6],
      'inside-bottom-left': [plot.x + pad, base - legend.height - pad * 0.6],
      'inside-bottom-right': [plot.x + plot.width - legend.width - pad, base - legend.height - pad * 0.6],
      none: [0, 0]
    };
    const [dx, dy] = place[position];
    front.push(group(legend.nodes, { dx, dy: Math.max(0, dy), target: 'legend' }));
    if (inside) {
      legendBox = { x: dx, y: dy, width: legend.width, height: legend.height };
      // Grid and reference lines stop at the legend.
      const air = sizes.body * 0.2;
      if (style.background === 'white') front.splice(-1, 0, rect(dx - air, dy - air, legend.width + air * 2, legend.height + air * 2, { fill: '#FFFFFF', target: 'legend' }));
    }
  }
  if (position === 'bottom' && legend.height) cursor += legend.height + LEGEND_GAP;
  noteLines.forEach((value, i) => {
    front.push(text(0, cursor + NOTE_GAP + lineHeight(sizes.small) * (i + 0.78), value, sizes.small, { target: 'notes' }));
  });

  const insets = { left: plot.x, right: width - plot.x - plot.width, top: plot.y, bottom: height - base };
  const names = 'size' in xLayout ? xLayout : 'size' in yLayout ? yLayout : null;
  return {
    plot, x, y, centres, band, categorySize: names?.size ?? sizes.body, namesCut: names?.cut ?? false, back, front, legendBox, legendMoved: false, insets, width, height,
    finish: (data, unclipped = []) => ({
      width,
      height,
      insets: spec.square ? null : insets,
      plot,
      legendCovers: legendBox !== null && inkIn([...data, ...unclipped], legendBox, plot),
      nodes: [...back, group(data, { clip: plot }), ...unclipped, ...front]
    })
  };
}

/** Draws a graph, and again with its legend above when the place chosen for it holds data. */
export function withClearLegend<S extends { legend: LegendPosition }>(spec: S, draw: (spec: S) => PanelLayout): PanelLayout {
  const first = draw(spec);
  if (!first.legendCovers) return first;
  const moved = draw({ ...spec, legend: 'top' });
  return { ...moved, warnings: [LEGEND_MOVED, ...moved.warnings ?? []] };
}
