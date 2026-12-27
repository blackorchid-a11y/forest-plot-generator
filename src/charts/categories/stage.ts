import type { LayoutContext } from '@core/chart/contract';
import type { Frame } from '@core/chart/frame';
import { line, rect, text } from '@core/scene/build';
import type { LineNode, Rect, SceneNode, TextNode } from '@core/scene/types';
import { centreShift, lineHeight, measureText, type TextStyle } from '@core/text/measure';

// Bars run up or to the right. A stage lets the rest of the graph be written
// once: "across" is the direction along the axis with the names, "out" the
// distance from the baseline.

export interface Stage {
  vertical: boolean;
  centres: number[];
  band: number;
  /** Position of a value; further out is a larger number whichever way the bars run. */
  out: (value: number) => number;
  /** Where the plotting area ends. */
  end: number;
  bar: (across: number, thickness: number, from: number, to: number) => Rect;
  line: (across1: number, out1: number, across2: number, out2: number, rest: Partial<LineNode>) => LineNode;
  /** Text whose near edge is at `out`, centred on `across`. */
  label: (across: number, out: number, lines: string[], rest: Partial<TextNode>) => SceneNode[];
  /** Room text takes across and outwards. */
  size: (lines: string[]) => { across: number; out: number };
}

export function makeStage(frame: Frame, ctx: LayoutContext, vertical: boolean): Stage {
  const { plot, centres, band } = frame;
  const size = ctx.sizes.small;
  const font: TextStyle = { family: ctx.style.font, size };
  const row = lineHeight(size) * 0.96;
  const shift = centreShift(font);
  const width = (lines: string[]) => Math.max(...lines.map((l) => measureText(l, font)));
  if (vertical) {
    // Outwards is upwards: positions are negated so that larger is further out.
    return {
      vertical, centres, band, end: -plot.y,
      out: (v) => -frame.y.at(v),
      bar: (across, thickness, from, to) => ({ x: across - thickness / 2, y: -Math.max(from, to), width: thickness, height: Math.abs(to - from) }),
      line: (a1, o1, a2, o2, rest) => line(a1, -o1, a2, -o2, rest),
      label: (across, out, lines, rest) => lines.map((value, i) =>
        text(across, -out - row * (lines.length - 1 - i) - row / 2 + shift, value, size, { anchor: 'middle', ...rest })),
      size: (lines) => ({ across: width(lines), out: row * lines.length })
    };
  }
  return {
    vertical, centres, band, end: plot.x + plot.width,
    out: (v) => frame.x.at(v),
    bar: (across, thickness, from, to) => ({ x: Math.min(from, to), y: across - thickness / 2, width: Math.abs(to - from), height: thickness }),
    line: (a1, o1, a2, o2, rest) => line(o1, a1, o2, a2, rest),
    label: (across, out, lines, rest) => lines.map((value, i) =>
      text(out, across + row * (i - (lines.length - 1) / 2) + shift, value, size, { anchor: 'start', ...rest })),
    size: (lines) => ({ across: row * lines.length, out: width(lines) })
  };
}

/** Text centred in a box, over a patch of the box's colour where a pattern would run through it. */
export function insideLabel(box: Rect, value: string, ctx: LayoutContext, color: string, patch: string | null, target: string): SceneNode[] {
  const size = ctx.sizes.small;
  const font = { family: ctx.style.font, size };
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const width = measureText(value, font) + 2.4;
  return [
    ...(patch ? [rect(cx - width / 2, cy - size * 0.58, width, size * 1.16, { fill: patch, target })] : []),
    text(cx, cy + centreShift(font), value, size, { anchor: 'middle', color, target })
  ];
}
