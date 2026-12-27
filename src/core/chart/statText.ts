import { MIN_TITLE_LENGTH } from '../axis/draw';
import { group, rect, text } from '../scene/build';
import type { Rect, SceneNode } from '../scene/types';
import { lineHeight, measureText, wrapText } from '../text/measure';
import type { LayoutContext } from './contract';
import { type Frame, type FrameSpec, layoutFrame } from './frame';

// Results written in the figure, such as "r = 0.62, P < 0.001": in the emptiest
// corner of the plotting area, or above it when every corner holds data.

export const TEXT_PLACES = ['auto', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'above'] as const;
export type TextPlace = (typeof TEXT_PLACES)[number];

export const TEXT_PLACE_OPTIONS: { value: TextPlace; label: string }[] = [
  { value: 'auto', label: 'Where there is room' },
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'above', label: 'Above the graph' }
];

/** A mark the text should stay clear of; lines are given as points along them. */
export interface Mark {
  x: number;
  y: number;
  r: number;
}

export interface StatText {
  lines: string[];
  place: TextPlace;
  target: string;
  /** Never on top of the marks, even in a corner that was asked for; above the graph instead. */
  clear?: boolean;
  /** Marks of a frame that has been laid out. */
  marks: (frame: Frame) => readonly Mark[];
}

export interface FrameWithText {
  frame: Frame;
  nodes: SceneNode[];
  /** The text's place inside the plotting area. */
  box: Rect | null;
}

type Corner = Exclude<TextPlace, 'auto' | 'above'>;
const CORNERS: Corner[] = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function layoutFrameWithText(spec: FrameSpec, ctx: LayoutContext, { lines, place, target, clear = false, marks }: StatText): FrameWithText {
  const frame = layoutFrame(spec, ctx);
  if (!lines.length) return { frame, nodes: [], box: null };
  const { sizes, style } = ctx;
  const font = { family: style.font, size: sizes.body };
  const row = lineHeight(sizes.body);
  const { plot } = frame;
  const pad = sizes.body * 0.6;

  if (place !== 'above') {
    const width = Math.max(...lines.map((l) => measureText(l, font)));
    const height = lines.length * row;
    if (width + pad * 2 <= plot.width && height + pad * 2 <= plot.height * 0.6) {
      const occupied = marks(frame);
      const options = (place === 'auto' ? CORNERS : [place]).flatMap((corner) => {
        const top = corner.startsWith('top');
        const box: Rect = {
          x: corner.endsWith('left') ? plot.x + pad : plot.x + plot.width - pad - width,
          y: top ? plot.y + pad * 0.6 : plot.y + plot.height - pad * 0.6 - height, width, height
        };
        const legend = frame.legendBox;
        if (legend && overlaps(box, legend)) {
          box.y = top ? legend.y + legend.height + pad * 0.5 : legend.y - height - pad * 0.5;
          if (box.y < plot.y || box.y + height > plot.y + plot.height) return [];
        }
        const covered = occupied.filter((m) => m.x + m.r > box.x - 1.5 && m.x - m.r < box.x + width + 1.5 && m.y + m.r > box.y && m.y - m.r < box.y + height).length;
        return [{ corner, box, covered }];
      });
      const best = options.reduce<(typeof options)[number] | null>((a, b) => (!a || b.covered < a.covered ? b : a), null);
      if (best && ((place !== 'auto' && !clear) || best.covered === 0)) {
        const { box, corner, covered } = best;
        const right = corner.endsWith('right');
        const nodes: SceneNode[] = lines.map((value, i) =>
          text(right ? box.x + width : box.x, box.y + row * (i + 0.78), value, sizes.body, { anchor: right ? 'end' : 'start', target }));
        // Text the user wants on top of data stays readable.
        if (covered) nodes.unshift(rect(box.x - 2, box.y, width + 4, height, { fill: '#FFFFFF', fillOpacity: 0.82, target }));
        return { frame, nodes: [group(nodes, { target })], box };
      }
    }
  }

  // Above the plotting area the lines follow one another, in as few rows as fit.
  const beside = (ctx.width - plot.x) * 0.97;
  const room = lines.some((l) => measureText(l, font) > beside) ? ctx.width * 0.97 : beside;
  const gap = sizes.body * 1.4;
  const items: { value: string; x: number; row: number }[] = [];
  let x = 0;
  let rows = 0;
  let widest = 0;
  // "P = 0.03" stays in one piece when a line has to break.
  const solid = (l: string) => (measureText(l, font) > room ? l.replace(/ (?=[=<>])|(?<=[=<>]) /g, '\u00A0') : l);
  for (const value of lines.flatMap((l) => wrapText(solid(l), font, room))) {
    const width = measureText(value, font);
    if (items.length && x + width > room) {
      rows += 1;
      x = 0;
    }
    items.push({ value, x, row: rows });
    x += width + gap;
    widest = Math.max(widest, x - gap);
  }
  const height = (rows + 1) * row + sizes.body * 0.5;
  const natural = Math.max(ctx.width * (spec.aspect ?? 0.72), 90);
  const raise = (by: number) => layoutFrame({ ...spec, headroom: (spec.headroom ?? 0) + by, aspect: (natural + by) / ctx.width }, ctx);
  let raised = raise(height);
  const left = Math.max(0, Math.min(raised.plot.x, ctx.width - widest));
  // The title of a very short y axis reaches above it, into text that starts further left.
  const reach = left < raised.plot.x ? Math.max(0, (MIN_TITLE_LENGTH - raised.plot.height) / 2) : 0;
  if (reach) raised = raise(height + reach);
  // Whatever has its own room above the graph, such as brackets, stays below the text.
  const top = raised.plot.y - (spec.headroom ?? 0) - height - reach;
  return {
    frame: raised, box: null,
    nodes: [group(items.map((i) => text(left + i.x, top + row * (i.row + 0.78), i.value, sizes.body, { target })), { target })]
  };
}
