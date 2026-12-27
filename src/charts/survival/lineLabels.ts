import type { LayoutContext } from '@core/chart/contract';
import { line, text } from '@core/scene/build';
import type { Rect, SceneNode } from '@core/scene/types';
import { contrast } from '@core/style';
import { centreShift, lineHeight, measureText, wrapText } from '@core/text/measure';

// Names written at the end of their curves, which saves the reader from
// matching colours with a legend.

export interface LineLabel {
  label: string;
  color: string;
  target: string;
  edit: string;
  /** End of the curve. */
  x: number;
  y: number;
  /** The curve left the plot at the top or bottom, so there is no end to point at. */
  gone: boolean;
}

export interface LabelMargin {
  /** Room right of the plot, gap included. */
  width: number;
  /** Lines of each name. */
  lines: string[][];
  /** Room for all names under each other. */
  height: number;
}

const gapOf = (ctx: LayoutContext): number => ctx.sizes.body * 0.6;
const rowHeight = (ctx: LayoutContext): number => lineHeight(ctx.sizes.body) * 1.04;

/** Room the names need, or null when a legend would serve better. */
export function labelMargin(labels: readonly string[], insist: boolean, ctx: LayoutContext): LabelMargin | null {
  const font = { family: ctx.style.font, size: ctx.sizes.body };
  const most = ctx.width * (insist ? 0.34 : 0.21);
  const words = Math.max(...labels.flatMap((l) => l.split(/\s+/).map((w) => measureText(w, font))));
  const natural = Math.max(...labels.map((l) => measureText(l, font)));
  const room = Math.min(natural, most);
  if (words > most && !insist) return null;
  const lines = labels.map((l) => wrapText(l, font, room + 0.01));
  if (!insist && (labels.length > 5 || lines.some((l) => l.length > 2))) return null;
  return { width: Math.max(...lines.flat().map((l) => measureText(l, font))) + gapOf(ctx), lines, height: lines.flat().length * rowHeight(ctx) };
}

/** Moves names apart where curves end close together, as little as possible. */
export function spread(wanted: readonly { centre: number; height: number }[], top: number, bottom: number): number[] {
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a]!.centre - wanted[b]!.centre || a - b);
  // Neighbours that touch form a block that is centred on what its members want.
  interface Pile { items: number[]; height: number; centre: number }
  const total = wanted.reduce((a, w) => a + w.height, 0);
  const squeeze = Math.min(1, (bottom - top) / Math.max(total, 1e-9));
  const settle = (items: number[]): Pile => {
    const height = items.reduce((a, i) => a + wanted[i]!.height * squeeze, 0);
    let offset = 0;
    let sum = 0;
    for (const i of items) {
      sum += wanted[i]!.centre - (offset + (wanted[i]!.height * squeeze) / 2);
      offset += wanted[i]!.height * squeeze;
    }
    const start = Math.min(Math.max(sum / items.length, top), bottom - height);
    return { items, height, centre: start + height / 2 };
  };
  const piles: Pile[] = [];
  for (const i of order) {
    let pile = settle([i]);
    while (piles.length && piles.at(-1)!.centre + piles.at(-1)!.height / 2 > pile.centre - pile.height / 2 + 1e-9) {
      pile = settle([...piles.pop()!.items, ...pile.items]);
    }
    piles.push(pile);
  }
  const out = new Array<number>(wanted.length).fill(0);
  for (const pile of piles) {
    let at = pile.centre - pile.height / 2;
    for (const i of pile.items) {
      out[i] = at + (wanted[i]!.height * squeeze) / 2;
      at += wanted[i]!.height * squeeze;
    }
  }
  return out;
}

export function drawLabels(labels: readonly LineLabel[], plot: Rect, margin: LabelMargin, ctx: LayoutContext): SceneNode[] {
  const { style, sizes } = ctx;
  const step = lineHeight(sizes.body);
  const shift = centreShift({ family: style.font, size: sizes.body });
  const x = plot.x + plot.width + gapOf(ctx);
  const centres = spread(labels.map((l, i) => ({ centre: l.y, height: rowHeight(ctx) * margin.lines[i]!.length })), plot.y - step * 0.5, plot.y + plot.height + step * 0.3);
  return labels.flatMap((l, i): SceneNode[] => {
    const lines = margin.lines[i]!;
    const centre = centres[i]!;
    const out: SceneNode[] = [];
    // A thin line shows the way when the name is not right beside the end.
    const gap = plot.x + plot.width - l.x;
    if (!l.gone && (gap > plot.width * 0.05 || Math.abs(centre - l.y) > step * 0.55)) {
      out.push(line(Math.min(l.x + 1.5, x - 3), l.y, x - 2, centre, { stroke: l.color, strokeWidth: Math.max(style.axisWidth * 0.7, 0.35), dash: gap > plot.width * 0.05 ? [1, 1.8] : undefined, target: l.target }));
    }
    const color = contrast(l.color, '#FFFFFF') >= 4 ? l.color : undefined;
    lines.forEach((value, k) => out.push(text(x, centre + shift + (k - (lines.length - 1) / 2) * step, value, sizes.body, {
      color, target: l.target, edit: lines.length === 1 && l.edit ? l.edit : undefined
    })));
    return out;
  });
}
