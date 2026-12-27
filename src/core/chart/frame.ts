import {
  categorySize, type CategoryLayout, drawCategoryAxis, drawRowAxis, drawXAxis, drawYAxis, MIN_TITLE_LENGTH, type RowAxisLayout, rowAxisSize, xAxisSize, type XAxisLayout,
  type YAxisLayout, yAxisSize
} from '../axis/draw';
import { type Domain, type DomainRequest, makeScale, resolveDomain, type Scale, tickLabels } from '../axis/scale';
import { layoutLegend, type LegendEntry, type LegendLayout, type LegendPosition } from '../legend';
import { group, line, rect, text } from '../scene/build';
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
  /** y axis only: smallest value at the top, as the standard error in a funnel plot. */
  reverse?: boolean;
  /** Tick labels without a minus sign, for bars that run both ways from a middle. */
  absolute?: boolean;
}

export interface CategoricalAxis {
  kind: 'category';
  labels: string[];
  /** A line under each label, such as "(n = 40)". */
  small?: string[];
  title: string;
  edit?: string;
  labelEdit?: (index: number) => string | undefined;
  target?: string;
  /** Leave the axis line out, as when bars run both ways from a line of their own. */
  hideLine?: boolean;
  /** y axis only: natural height of each row. */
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
  /** At most one of the axes is a category axis; on y it makes horizontal bars, with the first label at the top. */
  x: NumericAxis | CategoricalAxis;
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
  /** Equal length on both axes, as ROC curves and agreement plots use. */
  square?: boolean;
}

export interface Frame {
  plot: Rect;
  /** Without meaning on a category axis; use `centres` and `band`. */
  x: Scale;
  y: Scale;
  centres: number[];
  band: number;
  /** Grid lines, to draw before the data. */
  back: SceneNode[];
  /** Axes, titles, legend and notes, to draw after the data. */
  front: SceneNode[];
  /** There is no room for all category names: some are shortened or left out. */
  namesCut: boolean;
  /** The legend was too large for its place and stands below the graph. */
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
  const legend: LegendLayout = layoutLegend(entries, position === 'right' ? width * 0.4 : width * (inside ? 0.6 : 0.96), ctx, {
    column: position === 'right' || inside
  });

  // A legend of many rows makes the panel taller, not the graph smaller.
  const extraRows = position === 'top' || position === 'bottom' ? Math.max(0, legend.height - lineHeight(sizes.body) * 1.1) : 0;
  const natural = Math.max(width * (spec.aspect ?? 0.72), 90) + (spec.below?.height ?? 0) + notesHeight + extraRows;
  let height = ctx.height ?? natural;

  const min = ctx.minInsets ?? {};
  let top = Math.max(sizes.small * 0.6, spec.headroom ?? 0);
  if (position === 'top' && legend.height) top += legend.height + LEGEND_GAP;
  top = Math.max(top, min.top ?? 0);
  let right = Math.max(sizes.small * 0.8, spec.marginRight ?? 0, spec.below?.right ?? 0);
  if (position === 'right') right += legend.width + LEGEND_GAP * 2;
  right = Math.max(right, min.right ?? 0);

  let left = Math.max(min.left ?? 0, spec.below?.left ?? 0, 20);
  let bottom = 30;
  let yDomain: Domain | null = null;
  let xDomain: Domain | null = null;
  let xLayout!: XAxisLayout | CategoryLayout;
  let yLayout!: YAxisLayout | RowAxisLayout;
  let plot!: Rect;
  let nearTitle = false;

  // Axis sizes depend on the plot's size and the other way round. Three passes
  // are enough for the numbers to stop moving.
  for (let pass = 0; pass < 3; pass += 1) {
    let plotWidth = Math.max(width - left - right, 24);
    let plotHeight = Math.max(height - top - bottom, 24);
    if (spec.square) {
      const side = Math.min(plotWidth, plotHeight);
      plotWidth = side;
      plotHeight = side;
    }
    let rows = 0;
    if (spec.y.kind === 'number') {
      const domain = resolveDomain({ ...spec.y.request, count: spec.y.count ?? Math.min(7, Math.max(2, Math.round(plotHeight / TICK_SPACING.y))) });
      yDomain = spec.y.absolute ? { ...domain, absolute: true } : domain;
      yLayout = yAxisSize(domain, spec.y.title, plotHeight, ctx);
    } else {
      const { labels, small, rowHeight = 0 } = spec.y;
      const font = { family: style.font, size: sizes.body };
      const word = Math.max(0, ...labels.flatMap((l) => l.split(/ |\n/)).map((w) => measureText(w, font)));
      const layout = rowAxisSize(labels, Math.max((width - right) * 0.42, Math.min(word + 1, width * 0.3), 20), spec.y.title, plotHeight, ctx, small);
      rows = labels.length * Math.max(rowHeight, lineHeight(sizes.body) * (Math.max(1, ...layout.lines.map((l) => l.length)) + 0.35));
      yLayout = layout;
    }
    let overhang = 0;
    if (spec.x.kind === 'number') {
      const domain = resolveDomain({ ...spec.x.request, count: spec.x.count ?? Math.min(9, Math.max(2, Math.round(plotWidth / TICK_SPACING.x))) });
      xDomain = spec.x.absolute ? { ...domain, absolute: true } : domain;
      xLayout = xAxisSize(spec.x.title, plotWidth, ctx);
      // The last label is centred on its tick and may stick out.
      const scale = makeScale(xDomain, 0, plotWidth);
      const last = tickLabels(xDomain, style.numbers).at(-1);
      if (last) right = Math.max(right, scale.at(xDomain.ticks.at(-1)!) + measureText(last, note) / 2 - plotWidth + 1);
    } else {
      const band = plotWidth / Math.max(1, spec.x.labels.length);
      const category = categorySize(spec.x.labels, band, spec.x.title, plotWidth, ctx, { small: spec.x.small, longest: Math.min(width * 0.42, (ctx.height ?? Infinity) * 0.3) / Math.SQRT1_2 });
      overhang = Math.max(0, category.overhang - band / 2);
      xLayout = category;
    }
    // Room for slanted names would otherwise part the title from its axis.
    nearTitle = overhang > Math.max(yLayout.width + 1, min.left ?? 0);
    left = Math.max(yLayout.width + 1, overhang, min.left ?? 0, spec.below?.left ?? 0);
    bottom = xLayout.height + (spec.below?.height ?? 0) + notesHeight;
    if (position === 'bottom' && legend.height) bottom += legend.height + LEGEND_GAP;
    bottom = Math.max(bottom, min.bottom ?? 0);
    // Without a fixed height, long titles and legends never squeeze the graph flat or narrow.
    if (ctx.height === null) {
      const title = yLayout.titleLines.length > 2 ? measureText(spec.y.title, { family: style.font, size: sizes.body }) * 0.55 : 0;
      height = rows ? top + bottom + Math.max(rows, 24, yLayout.titleLines.length ? MIN_TITLE_LENGTH : 0) : Math.max(height, natural, top + bottom + Math.max(Math.min(width * 0.4, 60), Math.min(title, width * 1.2)));
    }
    plotWidth = Math.max(width - left - right, 24);
    plotHeight = Math.max(height - top - bottom, 24);
    if (spec.square) {
      const side = Math.min(plotWidth, plotHeight);
      plot = { x: left + (plotWidth - side) / 2, y: top, width: side, height: side };
    } else {
      plot = { x: left, y: top, width: plotWidth, height: plotHeight };
    }
  }

  // A legend that is too large for its place beside or inside the graph goes below it.
  const tooLarge = position === 'right' ? legend.height > height - plot.y || width - left - right < width * 0.3
    : inside && (legend.height > plot.height * 0.8 || legend.width > plot.width * 0.8);
  if (spec.legend && tooLarge) return { ...layoutFrame({ ...spec, legend: { ...spec.legend, position: 'bottom' } }, ctx), legendMoved: true };

  const [low, high] = [plot.y + plot.height, plot.y];
  const none: Domain = { type: 'linear', min: 0, max: 1, ticks: [] };
  const [from, to] = spec.y.kind === 'number' && spec.y.reverse ? [high, low] : [low, high];
  const y = makeScale(yDomain ?? none, from, to);
  const x = makeScale(xDomain ?? none, plot.x, plot.x + plot.width);
  const horizontal = spec.y.kind === 'category';
  const count = (spec.y.kind === 'category' ? spec.y.labels : spec.x.kind === 'category' ? spec.x.labels : []).length;
  const band = count ? (horizontal ? plot.height : plot.width) / count : 0;
  const centres = Array.from({ length: count }, (_, i) => (horizontal ? plot.y : plot.x) + band * (i + 0.5));
  const base = plot.y + plot.height;

  const back: SceneNode[] = [];
  const gridLine = { stroke: '#DADDE1', strokeWidth: Math.max(0.35, style.axisWidth * 0.7) };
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
      edit: spec.y.edit, target: spec.y.target ?? 'axis.y', titleX: spec.square || nearTitle ? undefined : 0
    }));
  } else {
    front.push(...drawRowAxis(centres, plot.x, plot.y, base, yLayout as RowAxisLayout, ctx, {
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
    if (inside) legendBox = { x: dx, y: dy, width: legend.width, height: legend.height };
  }
  if (position === 'bottom' && legend.height) cursor += legend.height + LEGEND_GAP;
  noteLines.forEach((value, i) => {
    front.push(text(0, cursor + NOTE_GAP + lineHeight(sizes.small) * (i + 0.78), value, sizes.small, { target: 'notes' }));
  });

  const insets = { left: plot.x, right: width - plot.x - plot.width, top: plot.y, bottom: height - base };
  return {
    plot, x, y, centres, band, back, front, legendBox, legendMoved: false, namesCut: ('cut' in xLayout && xLayout.cut) || ('cut' in yLayout && yLayout.cut), insets, width, height,
    finish: (data, unclipped = []) => ({
      width,
      height,
      insets: spec.square ? null : insets,
      plot,
      nodes: [...back, group(data, { clip: plot }), ...unclipped, ...front]
    })
  };
}

/** Widest label in a set, for sizing a margin that holds direct labels. */
export const widestLabel = (labels: readonly string[], ctx: LayoutContext, size = ctx.sizes.body): number =>
  Math.max(0, ...labels.map((l) => measureText(l, { family: ctx.style.font, size })));
