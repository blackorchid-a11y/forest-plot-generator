import type { DrawContext } from './axis/draw';
import { group, line, marker, type MarkerShape, rect, text } from './scene/build';
import { corners, hatch } from './scene/hatch';
import type { SceneNode } from './scene/types';
import { type Field, oneOf } from './spec';
import { centreShift, lineHeight, measureText, wrapText } from './text/measure';

export type LegendPosition = 'top' | 'bottom' | 'right' | 'inside-top-left' | 'inside-top-right'
  | 'inside-bottom-left' | 'inside-bottom-right' | 'none';

export const LEGEND_POSITIONS: { value: LegendPosition; label: string }[] = [
  { value: 'top', label: 'Above' },
  { value: 'bottom', label: 'Below' },
  { value: 'right', label: 'Right' },
  { value: 'inside-top-left', label: 'Inside, top left' },
  { value: 'inside-top-right', label: 'Inside, top right' },
  { value: 'inside-bottom-left', label: 'Inside, bottom left' },
  { value: 'inside-bottom-right', label: 'Inside, bottom right' },
  { value: 'none', label: 'Hidden' }
];

export const LEGEND_MOVED = 'There is no room for the legend in the place you chose, so it stands above the graph.';

/** The setting for where the legend goes. */
export const legendField = (fallback: LegendPosition): Field<LegendPosition> => oneOf(LEGEND_POSITIONS.map((p) => p.value), fallback);

export interface LegendEntry {
  label: string;
  /** Follows the label but is not part of it when it is edited, such as "(n = 40)". */
  small?: string;
  color: string;
  /** What stands beside the label; a title has nothing and goes first. */
  key: 'line' | 'swatch' | 'marker' | 'line-marker' | 'title';
  dash?: number[];
  shape?: MarkerShape;
  fill?: string;
  fillOpacity?: number;
  /** Line pattern of a swatch (scene/hatch.ts) and the colour of its lines. */
  hatch?: { pattern: number; stroke: string };
  /** Setting to edit when the label is double-clicked. */
  edit?: string;
  target?: string;
}

export interface LegendLayout {
  width: number;
  height: number;
  nodes: SceneNode[];
}

const KEY_GAP = 4;

/** Lays entries out in rows no wider than maxWidth, or in one column. Names that are wider still go on over several lines. */
export function layoutLegend(
  entries: readonly LegendEntry[], maxWidth: number, ctx: DrawContext, { column = false } = {}
): LegendLayout {
  const { style, sizes } = ctx;
  if (!entries.length) return { width: 0, height: 0, nodes: [] };
  const font = { family: style.font, size: sizes.body };
  const shift = centreShift(font);
  const rowHeight = lineHeight(sizes.body) * 1.08;
  const gap = sizes.body * 1.6;
  const keyWidth = (entry: LegendEntry) =>
    entry.key === 'title' ? -KEY_GAP : entry.key === 'line' || entry.key === 'line-marker' ? sizes.body * 2.1 : entry.key === 'swatch' ? sizes.body * 1.05 : sizes.body * 0.85;

  const items = entries.map((entry) => {
    const kw = keyWidth(entry);
    const lines = wrapText(entry.small ? `${entry.label} ${entry.small}` : entry.label, font, Math.max(maxWidth - kw - KEY_GAP, sizes.body * 3));
    return { entry, kw, lines, width: kw + KEY_GAP + Math.max(...lines.map((l) => measureText(l, font))) };
  });
  const nodes: SceneNode[] = [];
  let x = 0;
  let top = 0;
  let height = 0;
  let widest = 0;
  // Columns line up when the entries share a common width and wrap.
  const total = items.reduce((sum, item) => sum + item.width + gap, -gap);
  const wraps = total > maxWidth;
  const common = Math.max(0, ...items.filter((i) => i.entry.key !== 'title').map((i) => i.width)) + gap;
  const cell = wraps && common * 2 - gap <= maxWidth ? common : 0;
  let afterTitle = false;
  for (const { entry, kw, lines, width } of items) {
    // When the rest does not fit beside it, a title has a line of its own.
    if (column ? nodes.length > 0 : (wraps && afterTitle) || (x > 0 && x + width > maxWidth)) {
      x = 0;
      top += height;
      height = 0;
    }
    afterTitle = entry.key === 'title';
    height = Math.max(height, rowHeight + (lines.length - 1) * lineHeight(sizes.body));
    const y = top + rowHeight * 0.5;
    const parts: SceneNode[] = [];
    if (entry.key === 'line' || entry.key === 'line-marker') {
      parts.push(line(x, y, x + kw, y, { stroke: entry.color, strokeWidth: style.dataWidth * 1.15, dash: entry.dash }));
    }
    if (entry.key === 'marker' || entry.key === 'line-marker') {
      parts.push(marker(entry.shape ?? 'circle', x + kw / 2, y, sizes.body * 0.72, {
        fill: entry.fill ?? entry.color, stroke: entry.color, strokeWidth: style.axisWidth
      }));
    }
    if (entry.key === 'swatch') {
      const s = sizes.body * 0.95;
      parts.push(rect(x, y - s / 2, s, s, {
        fill: entry.fill ?? entry.color, fillOpacity: entry.fillOpacity, stroke: entry.color, strokeWidth: style.axisWidth
      }));
      if (entry.hatch) {
        parts.push(...hatch(corners(x, y - s / 2, s, s), entry.hatch.pattern, { spacing: s * 0.36, stroke: entry.hatch.stroke, strokeWidth: style.axisWidth }));
      }
    }
    const left = x + kw + KEY_GAP;
    if (lines.length === 1) {
      parts.push(text(left, y + shift, entry.label, sizes.body, { edit: entry.edit }));
      if (entry.small) parts.push(text(left + measureText(`${entry.label} `, font), y + shift, entry.small, sizes.body));
    } else {
      lines.forEach((value, i) => { parts.push(text(left, y + shift + i * lineHeight(sizes.body), value, sizes.body)); });
    }
    nodes.push(group(parts, { target: entry.target ?? 'legend' }));
    widest = Math.max(widest, x + width);
    x += cell ? Math.max(cell, width + gap) : width + gap;
  }
  return { width: widest, height: top + height, nodes };
}
