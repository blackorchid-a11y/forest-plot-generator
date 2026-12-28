import type { LayoutContext } from '@core/chart/contract';
import type { SceneNode } from '@core/scene/types';
import type { Stage } from './stage';

/** A comparison to draw beyond the bars it is about. */
export interface Bracket {
  /** Ends across the bars, and how far out the bars between them reach. */
  from: number;
  to: number;
  over: { across: number; reach: number }[];
  /** Ways to write the result, the fullest first. */
  forms: string[];
  /** The text stays between these; further out it would run into the next comparison. */
  within: [number, number];
  /** One result for everything it spans: a line without ends, which would point at two bars. */
  overall?: boolean;
}

const GAP = 2.4;
const TICK = 2;

/** Draws brackets from the narrowest out, each beyond everything it spans. */
export function drawBrackets(brackets: readonly Bracket[], stage: Stage, ctx: LayoutContext): { nodes: SceneNode[]; dropped: number } {
  const nodes: SceneNode[] = [];
  const { style } = ctx;
  // One form for all, so that the figure does not mix "P = 0.03" and "0.03".
  const forms = Math.max(0, ...brackets.map((b) => b.forms.length));
  const form = Array.from({ length: forms }, (_, f) => f).find((f) => brackets.every((b) => {
    const half = stage.size([b.forms[f] ?? b.forms.at(-1)!]).across / 2;
    const middle = (b.from + b.to) / 2;
    return middle - half >= b.within[0] && middle + half <= b.within[1];
  }));
  if (form === undefined) return { nodes, dropped: brackets.length };

  const taken: { from: number; to: number; reach: number }[] = [];
  const spans = [...brackets].sort((a, b) => (a.to - a.from) - (b.to - b.from) || a.from - b.from);
  for (const b of spans) {
    const value = b.forms[form] ?? b.forms.at(-1)!;
    const size = stage.size([value]);
    const middle = (b.from + b.to) / 2;
    // The text can be wider than the bracket, and must clear what is beside it too.
    const [left, right] = [Math.min(b.from, middle - size.across / 2), Math.max(b.to, middle + size.across / 2)];
    const below = Math.max(
      ...b.over.map((o) => o.reach),
      ...taken.filter((t) => t.from < right + 0.5 && t.to > left - 0.5).map((t) => t.reach)
    );
    const out = below + GAP + TICK;
    const stroke = { stroke: style.ink, strokeWidth: style.axisWidth, target: 'stats' };
    nodes.push(
      stage.line(b.from, out, b.to, out, { ...stroke, cap: 'square' }),
      ...(b.overall ? [] : [stage.line(b.from, out - TICK, b.from, out, stroke), stage.line(b.to, out - TICK, b.to, out, stroke)])
    );
    const at = out + (stage.vertical ? 0.6 : 2.4);
    nodes.push(...stage.label(middle, at, [value], { target: 'stats' }));
    taken.push({ from: left, to: right, reach: at + size.out });
  }
  return { nodes, dropped: 0 };
}
