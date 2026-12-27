import { line, text } from '../scene/build';
import type { SceneNode } from '../scene/types';
import type { FigureStyle, TextSizes } from '../style';
import { centreShift, lineHeight, lineMetrics, measureText, truncateText, wrapText } from '../text/measure';
import { type Domain, makeScale, type Scale, tickLabels } from './scale';

export interface DrawContext {
  style: FigureStyle;
  sizes: TextSizes;
}

const TICK_GAP = 2;
const TITLE_GAP = 4;

/** Ticks chosen one by one, such as the visits of a trial, for which "every second one" makes no sense. */
function isUneven({ type, ticks }: Domain): boolean {
  if (type === 'log' || ticks.length < 3) return false;
  const step = ticks[1]! - ticks[0]!;
  return ticks.some((t, i) => i > 0 && Math.abs(t - ticks[i - 1]! - step) > step * 1e-6);
}

/** Ticks whose labels fit side by side; `keep` is never the one dropped. */
export function fittingTicks(scale: Scale, ctx: DrawContext, keep?: number): { value: number; label: string }[] {
  const labels = tickLabels(scale, ctx.style.numbers);
  const font = { family: ctx.style.font, size: ctx.sizes.small };
  const items = scale.ticks.map((value, i) => {
    const label = labels[i]!;
    const half = measureText(label, font) / 2;
    const at = scale.at(value);
    return { value, label, at, left: at - half, right: at + half };
  }).sort((a, b) => a.at - b.at);
  const gap = ctx.sizes.small * 0.45;
  const crowded = items.some((item, i) => i > 0 && item.left < items[i - 1]!.right + gap);
  if (!crowded) return items;
  if (isUneven(scale)) {
    // Both ends first, then whatever fits between them from the left.
    const last = items.at(-1)!;
    const kept = [items[0]!];
    for (const item of items.slice(1, -1)) if (item.left >= kept.at(-1)!.right + gap && item.right <= last.left - gap) kept.push(item);
    return last.left >= kept.at(-1)!.right + gap ? [...kept, last] : kept;
  }
  // Keep every nth tick, counted from the reference value so that it stays.
  const anchor = Math.max(0, items.findIndex((item) => item.value === keep));
  for (let every = 2; every < items.length; every += 1) {
    const kept = items.filter((_, i) => (i - anchor) % every === 0);
    if (!kept.some((item, i) => i > 0 && item.left < kept[i - 1]!.right + gap)) return kept;
  }
  return items.length ? [items[anchor]!] : [];
}

export interface XAxisLayout {
  height: number;
  titleLines: string[];
}

export function xAxisSize(title: string, width: number, ctx: DrawContext): XAxisLayout {
  const { style, sizes } = ctx;
  const titleLines = title.trim() ? wrapText(title, { family: style.font, size: sizes.body }, Math.max(width, 60)) : [];
  const { ascent } = lineMetrics({ family: style.font, size: sizes.small });
  const labels = style.tickLength + TICK_GAP + ascent * 0.82 + sizes.small * 0.22;
  const titleHeight = titleLines.length
    ? TITLE_GAP + lineHeight(sizes.body) * titleLines.length : 0;
  return { height: labels + titleHeight, titleLines };
}

/** How far tick labels reach beyond either end of a horizontal axis of this length. */
export function xAxisOverhang(domain: Domain, width: number, ctx: DrawContext, reversed = false): { left: number; right: number } {
  const scale = reversed ? makeScale(domain, width, 0) : makeScale(domain, 0, width);
  const font = { family: ctx.style.font, size: ctx.sizes.small };
  const reach = fittingTicks(scale, ctx).map(({ value, label }) => ({ at: scale.at(value), half: measureText(label, font) / 2 }));
  return { left: Math.max(0, ...reach.map((r) => r.half - r.at)), right: Math.max(0, ...reach.map((r) => r.at + r.half - width)) };
}

/** Middle of a horizontal axis title: that of the axis, unless a short axis would push the text off a page this wide. */
function acrossCentre(title: string, from: number, to: number, { style, sizes }: DrawContext, page?: number): number {
  const half = measureText(title, { family: style.font, size: sizes.body }) / 2;
  const middle = (from + to) / 2;
  return page === undefined ? middle : Math.max(half, Math.min(middle, page - half));
}

/** Draws a horizontal numeric axis whose line is at y. */
export function drawXAxis(
  scale: Scale, y: number, layout: XAxisLayout, ctx: DrawContext,
  { keep, target = 'axis.x', edit, showLine = true, page }: {
    keep?: number; target?: string; edit?: string; showLine?: boolean;
    /** Width of the panel, which the title may not leave. */
    page?: number;
  } = {}
): SceneNode[] {
  const { style, sizes } = ctx;
  const nodes: SceneNode[] = [];
  const stroke = { stroke: style.ink, strokeWidth: style.axisWidth, target };
  if (showLine) nodes.push(line(scale.from, y, scale.to, y, { ...stroke, cap: 'square' }));
  const labelled = fittingTicks(scale, ctx, keep);
  const shown = new Set(labelled.map((t) => t.value));
  for (const tick of scale.ticks) {
    const x = scale.at(tick);
    nodes.push(line(x, y, x, y + style.tickLength * (shown.has(tick) ? 1 : 0.6), stroke));
  }
  const { ascent } = lineMetrics({ family: style.font, size: sizes.small });
  const labelY = y + style.tickLength + TICK_GAP + ascent * 0.82;
  for (const { value, label } of labelled) {
    nodes.push(text(scale.at(value), labelY, label, sizes.small, { anchor: 'middle', target }));
  }
  layout.titleLines.forEach((value, i) => {
    nodes.push(text(acrossCentre(value, scale.from, scale.to, ctx, page), labelY + sizes.small * 0.22 + TITLE_GAP + lineHeight(sizes.body) * (i + 0.78),
      value, sizes.body, { anchor: 'middle', target, edit: layout.titleLines.length === 1 ? edit : undefined }));
  });
  return nodes;
}

export interface YAxisLayout {
  width: number;
  labelWidth: number;
  titleLines: string[];
}

/** The title of a shorter vertical axis may be longer than the axis. */
export const MIN_TITLE_LENGTH = 60;

export function yAxisSize(domain: Domain, title: string, height: number, ctx: DrawContext): YAxisLayout {
  const { style, sizes } = ctx;
  const font = { family: style.font, size: sizes.small };
  const labelWidth = Math.max(0, ...tickLabels(domain, style.numbers).map((l) => measureText(l, font)));
  const titleLines = title.trim() ? wrapText(title, { family: style.font, size: sizes.body }, Math.max(height, 60)) : [];
  const titleWidth = titleLines.length ? TITLE_GAP + 1 + lineHeight(sizes.body) * titleLines.length : 0;
  return { width: style.tickLength + TICK_GAP + labelWidth + titleWidth, labelWidth, titleLines };
}

/** Halfway up the axis, but a title longer than a short axis moves down to stay on the page. */
function upCentre(title: string, from: number, to: number, { style, sizes }: DrawContext): number {
  const half = measureText(title, { family: style.font, size: sizes.body }) / 2;
  const middle = (from + to) / 2;
  return half > Math.abs(to - from) / 2 ? Math.max(middle, half + 1) : middle;
}

/** Draws a vertical numeric axis whose line is at x, labels to its left. */
export function drawYAxis(
  scale: Scale, x: number, layout: YAxisLayout, ctx: DrawContext,
  { target = 'axis.y', edit, titleX }: { target?: string; edit?: string; titleX?: number } = {}
): SceneNode[] {
  const { style, sizes } = ctx;
  const stroke = { stroke: style.ink, strokeWidth: style.axisWidth, target };
  const nodes: SceneNode[] = [line(x, scale.from, x, scale.to, { ...stroke, cap: 'square' })];
  const labels = tickLabels(scale, style.numbers);
  const shift = centreShift({ family: style.font, size: sizes.small });
  // Labels thin out when the axis is short.
  const step = scale.ticks.length > 1 ? Math.abs(scale.at(scale.ticks[1]!) - scale.at(scale.ticks[0]!)) : Infinity;
  const every = scale.type === 'linear' ? Math.max(1, Math.ceil((sizes.small * 1.15) / step)) : 1;
  let lastY = Infinity;
  scale.ticks.forEach((tick, i) => {
    const y = scale.at(tick);
    nodes.push(line(x - style.tickLength, y, x, y, stroke));
    if (i % every !== 0 || Math.abs(lastY - y) < sizes.small * 1.05) return;
    lastY = y;
    nodes.push(text(x - style.tickLength - TICK_GAP, y + shift, labels[i]!, sizes.small, { anchor: 'end', target }));
  });
  // Titles of stacked panels line up when they are given the same titleX.
  const right = (titleX ?? x - layout.width) + lineHeight(sizes.body) * layout.titleLines.length;
  layout.titleLines.forEach((value, i) => {
    const tx = right - lineHeight(sizes.body) * (layout.titleLines.length - i) + sizes.body * 0.95;
    nodes.push(text(tx, upCentre(value, scale.from, scale.to, ctx), value, sizes.body, {
      anchor: 'middle', rotate: -90, target, edit: layout.titleLines.length === 1 ? edit : undefined
    }));
  });
  return nodes;
}

/** Names smaller than this many points count as unreadable. */
const READABLE = 5;

export interface CategoryLayout {
  /** How far the names are turned, in degrees: they slant when they do not fit side by side, and stand up when there are many. */
  turn: 0 | 45 | 90;
  /** Text size of the names, smaller than usual only when they stand very close. */
  size: number;
  lines: string[][];
  /** Small second label under each name, such as "n = 24". */
  sublines: string[][];
  height: number;
  titleLines: string[];
  /** Room a slanted first label needs to the left of its own position. */
  overhang: number;
  /** False when a slanted label also holds the sublabel, so it is no longer the bare name. */
  editable: boolean;
  /** Some names are shortened, or too small to read. */
  cut: boolean;
}

/** Category labels wrap onto up to three lines, and are turned only if that fails. Turned names are cut short beyond `mostHeight`. */
export function categorySize(
  labels: readonly string[], band: number, title: string, width: number, ctx: DrawContext, sublabels: readonly string[] = [], mostHeight = Infinity
): CategoryLayout {
  const { style, sizes } = ctx;
  const font = { family: style.font, size: sizes.body };
  const room = Math.max(band - sizes.body * 0.5, 1);
  const titleLines = title.trim() ? wrapText(title, font, Math.max(width, 60)) : [];
  const titleHeight = titleLines.length ? TITLE_GAP + lineHeight(sizes.body) * titleLines.length : 0;
  const top = style.tickLength + TICK_GAP;
  const small = { family: style.font, size: sizes.small };
  const fits = (names: readonly string[], as: typeof font) => names.every((name) => name.split(/[ \n]+/).every((word) => measureText(word, as) <= room));
  if (fits(labels, font) && fits(sublabels, small)) {
    const lines = labels.map((label) => wrapText(label, font, room));
    if (lines.every((l) => l.length <= 3)) {
      const sublines = sublabels.map((label) => wrapText(label, small, room));
      const rows = Math.max(1, ...lines.map((l) => l.length));
      const smallRows = Math.max(0, ...sublines.map((l) => l.length));
      return {
        turn: 0, size: sizes.body, lines, sublines, height: top + rows * lineHeight(sizes.body) + smallRows * lineHeight(sizes.small) + titleHeight,
        titleLines, overhang: 0, editable: true, cut: false
      };
    }
  }
  const slant = Math.SQRT1_2;
  const turn = band * slant >= sizes.body * 1.15 ? 45 : 90;
  const size = turn === 45 ? sizes.body : Math.min(sizes.body, band / 1.12);
  const own = { family: style.font, size };
  // Very long names may not push the graph itself off the page.
  const most = Math.min(Math.max(60, width * 0.55), Math.max(20, mostHeight / (turn === 45 ? slant : 1)));
  let cut = size < READABLE;
  const whole = labels.map((label, i) => {
    const under = sublabels[i] ? `, ${sublabels[i]}` : '';
    const name = label.replace(/\s*\n\s*/g, ' ');
    const shown = truncateText(name, own, Math.max(12, most - Math.max(0, measureText(under, own) - 30)));
    cut ||= shown !== name;
    return shown + under;
  });
  const longest = Math.max(0, ...whole.map((label) => measureText(label, own)));
  return {
    turn, size, lines: whole.map((label) => [label]), sublines: [], titleLines, editable: !sublabels.some(Boolean), cut,
    height: top + (turn === 45 ? longest * slant + size * 0.9 : longest + size * 0.4) + titleHeight,
    overhang: turn === 45 ? longest * slant : 0
  };
}

export function drawCategoryAxis(
  centres: readonly number[], from: number, to: number, y: number, layout: CategoryLayout, ctx: DrawContext,
  { target = 'axis.x', edit, showLine = true, labelEdit, page }: {
    target?: string; edit?: string; showLine?: boolean; labelEdit?: (index: number) => string | undefined; page?: number;
  } = {}
): SceneNode[] {
  const { style, sizes } = ctx;
  const stroke = { stroke: style.ink, strokeWidth: style.axisWidth, target };
  const nodes: SceneNode[] = showLine ? [line(from, y, to, y, { ...stroke, cap: 'square' })] : [];
  const top = y + style.tickLength + TICK_GAP;
  const rows = Math.max(0, ...layout.lines.map((l) => l.length));
  centres.forEach((x, i) => {
    if (showLine) nodes.push(line(x, y, x, y + style.tickLength, stroke));
    const lines = layout.lines[i] ?? [];
    if (layout.turn) {
      const [dx, dy] = layout.turn === 45 ? [layout.size * 0.3, layout.size * 0.62] : [centreShift({ family: style.font, size: layout.size }), layout.size * 0.1];
      nodes.push(text(x + dx, top + dy, lines[0] ?? '', layout.size, {
        anchor: 'end', rotate: -layout.turn, target, edit: layout.editable ? labelEdit?.(i) : undefined
      }));
    } else {
      lines.forEach((value, row) => {
        nodes.push(text(x, top + lineHeight(sizes.body) * (row + 0.76), value, sizes.body, {
          anchor: 'middle', target, edit: lines.length === 1 ? labelEdit?.(i) : undefined
        }));
      });
      layout.sublines[i]?.forEach((value, row) => {
        nodes.push(text(x, top + lineHeight(sizes.body) * rows + lineHeight(sizes.small) * (row + 0.7), value, sizes.small, { anchor: 'middle', target }));
      });
    }
  });
  layout.titleLines.forEach((value, i) => {
    const bottom = y + layout.height;
    nodes.push(text(acrossCentre(value, from, to, ctx, page), bottom - lineHeight(sizes.body) * (layout.titleLines.length - i - 0.78), value, sizes.body, {
      anchor: 'middle', target, edit: layout.titleLines.length === 1 ? edit : undefined
    }));
  });
  return nodes;
}

export interface RowsLayout {
  width: number;
  /** Text size of the names, smaller than usual only when they stand very close. */
  size: number;
  lines: string[][];
  sublines: string[][];
  titleLines: string[];
  /** Height a row needs to show its name in full. */
  needed: number;
  /** Some names are shortened, or too small to read. */
  cut: boolean;
}

/** Names down the side of a graph lying on its side. They wrap to keep most of the width for the data. */
export function rowsSize(
  labels: readonly string[], band: number, title: string, height: number, most: number, ctx: DrawContext, sublabels: readonly string[] = []
): RowsLayout {
  const { style, sizes } = ctx;
  const size = Math.min(sizes.body, band / 1.12);
  const font = { family: style.font, size };
  const small = { family: style.font, size: sizes.small };
  const room = Math.max(most, ...labels.flatMap((l) => l.split(/\s+/)).map((w) => Math.min(measureText(w, font), most * 1.3)));
  const lines = labels.map((label) => {
    const wrapped = wrapText(label, font, room);
    const fits = Math.max(1, Math.floor((band - (sublabels.length ? lineHeight(sizes.small) : 0)) / lineHeight(sizes.body)));
    return wrapped.length <= fits ? wrapped : [...wrapped.slice(0, fits - 1), truncateText(wrapped.slice(fits - 1).join(' '), font, room)];
  });
  const full = { family: style.font, size: sizes.body };
  const under = sublabels.some(Boolean) ? lineHeight(sizes.small) : 0;
  const needed = lineHeight(sizes.body) * (Math.max(1, ...labels.map((l) => wrapText(l, full, room).length)) + 0.35) + under;
  const sublines = band >= lineHeight(sizes.body) + lineHeight(sizes.small) ? sublabels.map((l) => [truncateText(l, small, room)]) : [];
  const widest = Math.max(0, ...lines.flat().map((l) => measureText(l, font)), ...sublines.flat().map((l) => measureText(l, small)));
  const titleLines = title.trim() ? wrapText(title, { family: style.font, size: sizes.body }, Math.max(height, 60)) : [];
  return {
    size, needed, cut: size < READABLE || lines.some((l, i) => l.join(' ') !== wrapText(labels[i]!, font, room).join(' ')),
    width: style.tickLength + TICK_GAP + 1 + widest + (titleLines.length ? TITLE_GAP + 1 + lineHeight(sizes.body) * titleLines.length : 0),
    lines, sublines, titleLines
  };
}

/** Draws the names left of a vertical line at x. */
export function drawRowsAxis(
  centres: readonly number[], from: number, to: number, x: number, layout: RowsLayout, ctx: DrawContext,
  { target = 'axis.x', edit, showLine = true, labelEdit, titleX = 0 }: {
    target?: string; edit?: string; showLine?: boolean; labelEdit?: (index: number) => string | undefined; titleX?: number;
  } = {}
): SceneNode[] {
  const { style, sizes } = ctx;
  const stroke = { stroke: style.ink, strokeWidth: style.axisWidth, target };
  const nodes: SceneNode[] = showLine ? [line(x, from, x, to, { ...stroke, cap: 'square' })] : [];
  const right = x - style.tickLength - TICK_GAP - 1;
  const shift = centreShift({ family: style.font, size: layout.size });
  centres.forEach((y, i) => {
    if (showLine) nodes.push(line(x - style.tickLength, y, x, y, stroke));
    const lines = layout.lines[i] ?? [];
    const under = layout.sublines[i] ?? [];
    const top = y - (lines.length * lineHeight(layout.size) + under.length * lineHeight(sizes.small)) / 2;
    lines.forEach((value, row) => {
      nodes.push(text(right, top + lineHeight(layout.size) * (row + 0.5) + shift, value, layout.size, {
        anchor: 'end', target, edit: lines.length === 1 ? labelEdit?.(i) : undefined
      }));
    });
    under.forEach((value, row) => {
      nodes.push(text(right, top + lineHeight(layout.size) * lines.length + lineHeight(sizes.small) * (row + 0.5) + shift * 0.9, value, sizes.small, { anchor: 'end', target }));
    });
  });
  layout.titleLines.forEach((value, i) => {
    nodes.push(text(titleX + lineHeight(sizes.body) * i + sizes.body * 0.95, upCentre(value, from, to, ctx), value, sizes.body, {
      anchor: 'middle', rotate: -90, target, edit: layout.titleLines.length === 1 ? edit : undefined
    }));
  });
  return nodes;
}
