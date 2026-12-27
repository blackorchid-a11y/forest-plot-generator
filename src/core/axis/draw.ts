import { line, text } from '../scene/build';
import type { SceneNode } from '../scene/types';
import type { FigureStyle, TextSizes } from '../style';
import { centreShift, lineHeight, lineMetrics, measureText, wrapText } from '../text/measure';
import { type Domain, type Scale, tickLabels } from './scale';

export interface DrawContext {
  style: FigureStyle;
  sizes: TextSizes;
}

const TICK_GAP = 2;
const TITLE_GAP = 4;

/** Ticks whose labels fit side by side; `keep` is never the one dropped. */
export function fittingTicks(scale: Scale, ctx: DrawContext, keep?: number): { value: number; label: string }[] {
  const labels = tickLabels(scale, ctx.style.numbers);
  const font = { family: ctx.style.font, size: ctx.sizes.small };
  const items = scale.ticks.map((value, i) => {
    const label = labels[i]!;
    const half = measureText(label, font) / 2;
    const at = scale.at(value);
    return { value, label, left: at - half, right: at + half };
  });
  const gap = ctx.sizes.small * 0.45;
  const crowded = items.some((item, i) => i > 0 && item.left < items[i - 1]!.right + gap);
  if (!crowded) return items;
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

/** Middle of an axis title: that of the axis, unless a short axis at the edge would push the text off the page. */
function titleCentre(value: string, from: number, to: number, ctx: DrawContext, page?: number): number {
  const half = measureText(value, { family: ctx.style.font, size: ctx.sizes.body }) / 2;
  const centre = (from + to) / 2;
  return page === undefined ? centre : Math.max(half, Math.min(centre, page - half));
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
    nodes.push(text(titleCentre(value, scale.from, scale.to, ctx, page), labelY + sizes.small * 0.22 + TITLE_GAP + lineHeight(sizes.body) * (i + 0.78),
      value, sizes.body, { anchor: 'middle', target, edit: layout.titleLines.length === 1 ? edit : undefined }));
  });
  return nodes;
}

export interface YAxisLayout {
  width: number;
  labelWidth: number;
  titleLines: string[];
}

/** The title of a shorter y axis may be longer than the axis. */
export const MIN_TITLE_LENGTH = 60;

export function yAxisSize(domain: Domain, title: string, height: number, ctx: DrawContext): YAxisLayout {
  const { style, sizes } = ctx;
  const font = { family: style.font, size: sizes.small };
  const labelWidth = Math.max(0, ...tickLabels(domain, style.numbers).map((l) => measureText(l, font)));
  const titleLines = title.trim() ? wrapText(title, { family: style.font, size: sizes.body }, Math.max(height, MIN_TITLE_LENGTH)) : [];
  const titleWidth = titleLines.length ? TITLE_GAP + 1 + lineHeight(sizes.body) * titleLines.length : 0;
  return { width: style.tickLength + TICK_GAP + labelWidth + titleWidth, labelWidth, titleLines };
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
    nodes.push(text(tx, (scale.from + scale.to) / 2, value, sizes.body, {
      anchor: 'middle', rotate: -90, target, edit: layout.titleLines.length === 1 ? edit : undefined
    }));
  });
  return nodes;
}

export type CategoryMode = 'flat' | 'angled';

export interface CategoryLayout {
  mode: CategoryMode;
  lines: string[][];
  height: number;
  titleLines: string[];
  /** Room a slanted first label needs to the left of its own position. */
  overhang: number;
}

/** Category labels wrap onto up to three lines, and slant only if that fails. */
export function categorySize(labels: readonly string[], band: number, title: string, width: number, ctx: DrawContext): CategoryLayout {
  const { style, sizes } = ctx;
  const font = { family: style.font, size: sizes.body };
  const room = Math.max(band - sizes.body * 0.5, 1);
  const wrapped = labels.map((label) => wrapText(label, font, room));
  const splitsWords = labels.some((label) => label.split(/\s+/).some((word) => measureText(word, font) > room));
  const titleLines = title.trim() ? wrapText(title, font, Math.max(width, 60)) : [];
  const titleHeight = titleLines.length ? TITLE_GAP + lineHeight(sizes.body) * titleLines.length : 0;
  const top = style.tickLength + TICK_GAP;
  if (!splitsWords && wrapped.every((l) => l.length <= 3)) {
    const rows = Math.max(1, ...wrapped.map((l) => l.length));
    return { mode: 'flat', lines: wrapped, height: top + rows * lineHeight(sizes.body) + titleHeight, titleLines, overhang: 0 };
  }
  const longest = Math.max(0, ...labels.map((label) => measureText(label.replace(/\s*\n\s*/g, ' '), font)));
  const slant = Math.SQRT1_2;
  return {
    mode: 'angled',
    lines: labels.map((label) => [label.replace(/\s*\n\s*/g, ' ')]),
    height: top + longest * slant + sizes.body * 0.9 + titleHeight,
    titleLines,
    overhang: longest * slant
  };
}

export function drawCategoryAxis(
  centres: readonly number[], from: number, to: number, y: number, layout: CategoryLayout, ctx: DrawContext,
  { target = 'axis.x', edit, ticks = true, labelEdit, page }: {
    target?: string; edit?: string; ticks?: boolean; labelEdit?: (index: number) => string | undefined; page?: number;
  } = {}
): SceneNode[] {
  const { style, sizes } = ctx;
  const stroke = { stroke: style.ink, strokeWidth: style.axisWidth, target };
  const nodes: SceneNode[] = [line(from, y, to, y, { ...stroke, cap: 'square' })];
  const top = y + style.tickLength + TICK_GAP;
  centres.forEach((x, i) => {
    if (ticks) nodes.push(line(x, y, x, y + style.tickLength, stroke));
    const lines = layout.lines[i] ?? [];
    if (layout.mode === 'angled') {
      nodes.push(text(x + sizes.body * 0.3, top + sizes.body * 0.62, lines[0] ?? '', sizes.body, { anchor: 'end', rotate: -45, target }));
    } else {
      lines.forEach((value, row) => {
        nodes.push(text(x, top + lineHeight(sizes.body) * (row + 0.76), value, sizes.body, {
          anchor: 'middle', target, edit: lines.length === 1 ? labelEdit?.(i) : undefined
        }));
      });
    }
  });
  layout.titleLines.forEach((value, i) => {
    const bottom = y + layout.height;
    nodes.push(text(titleCentre(value, from, to, ctx, page), bottom - lineHeight(sizes.body) * (layout.titleLines.length - i - 0.78), value, sizes.body, {
      anchor: 'middle', target, edit: layout.titleLines.length === 1 ? edit : undefined
    }));
  });
  return nodes;
}
