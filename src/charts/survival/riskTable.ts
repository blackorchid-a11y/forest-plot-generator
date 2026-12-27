import { fittingTicks } from '@core/axis/draw';
import type { LayoutContext } from '@core/chart/contract';
import type { BelowPlot } from '@core/chart/frame';
import { type Series, seriesTarget } from '@core/chart/series';
import { formatCount } from '@core/format/numbers';
import { line, text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { contrast } from '@core/style';
import { centreShift, lineHeight, measureText, wrapText } from '@core/text/measure';
import { numberAtRisk } from '@core/stats/survival';
import type { Group, SurvivalResult } from './compute';
import type { SurvivalSpec } from './spec';

// The numbers under the time axis. Every column stands under a tick label of
// the axis, so the two can never disagree.

type Content = 'risk' | 'events' | 'censored';

interface Block {
  title: string;
  edit?: string;
  cell: (group: Group, time: number) => string;
}

const TARGET = 'survival.table';

const eventsBy = (group: Group, time: number, kind: number): number => group.patients.reduce((n, p) => n + (p.event === kind && p.time <= time ? 1 : 0), 0);

export const tableTitle = (spec: SurvivalSpec): string =>
  (spec.tableTitle.trim() || 'Number at risk') + (spec.table === 'events' ? ' (cumulative events)' : spec.table === 'censored' ? ' (cumulative censored)' : '');

function blocksFor(spec: SurvivalSpec, kind: number): Block[] {
  const count: Record<Content, (g: Group, t: number) => string> = {
    risk: (g, t) => formatCount(numberAtRisk(g.patients, t)),
    events: (g, t) => formatCount(eventsBy(g, t, kind)),
    censored: (g, t) => formatCount(eventsBy(g, t, 0))
  };
  const extra = spec.table === 'events' || spec.table === 'censored' ? count[spec.table] : null;
  const first: Block = {
    title: tableTitle(spec), edit: extra ? undefined : 'spec.tableTitle',
    cell: extra ? (g, t) => `${count.risk(g, t)} (${extra(g, t)})` : count.risk
  };
  if (spec.table !== 'full') return [first];
  return [first, { title: 'Cumulative events', cell: count.events }, { title: 'Cumulative censored', cell: count.censored }];
}

export interface RiskTable extends BelowPlot {
  /** Least distance between two ticks for the numbers not to touch. */
  spacing: number;
  warnings: string[];
}

/**
 * Measures the table for the given ticks. `kind` is the number of the event of
 * interest, and `narrow` puts names on lines of their own to leave the curves
 * more room. Returns null when the table is switched off.
 */
export function riskTable(
  result: SurvivalResult, spec: SurvivalSpec, series: readonly Series[], ticks: readonly number[], { kind, narrow }: { kind: number; narrow: boolean }, ctx: LayoutContext
): RiskTable | null {
  if (spec.table === 'none') return null;
  const { sizes, style, width } = ctx;
  const size = sizes.small;
  const font = { family: style.font, size };
  const bold = { ...font, bold: true };
  const step = lineHeight(size);
  const blocks = blocksFor(spec, kind);
  const single = result.groups.length === 1;

  const cells = blocks.map((b) => result.groups.map((g) => new Map(ticks.map((t) => [t, b.cell(g, t)]))));
  const widest = Math.max(0, ...cells.flat().flatMap((row) => [...row.values()].map((v) => measureText(v, font))));
  // A little more room under the first tick, where the names end.
  const firstHalf = Math.max(0, ...cells.flat().map((row) => measureText(row.get(ticks[0]!) ?? '', font))) / 2;

  const withKey = !single && (spec.tableLabels === 'key' || spec.tableLabels === 'both');
  const withName = single || spec.tableLabels !== 'key';
  const keyWidth = withKey ? size * 1.9 : 0;
  const keyGap = withKey && withName ? size * 0.5 : 0;
  const gap = size * 1.4;
  const names = single ? blocks.map((b) => b.title) : series.map((s) => s.label);
  const widestName = withName ? Math.max(...names.map((n) => measureText(n, single ? bold : font))) : 0;
  const room = Math.min(widestName, Math.max(width * 0.2, size * 9) - keyWidth - keyGap);
  const wrapped = names.map((n) => (withName ? wrapText(n, single ? bold : font, room + 0.01) : ['']));
  const splitsWord = withName && names.some((n) => n.split(/\s+/).some((w) => measureText(w, single ? bold : font) > room + 0.01));
  // Names that would not fit beside the numbers go on a line of their own.
  const above = withName && (narrow || splitsWord || wrapped.some((l) => l.length > 3));
  const labelWidth = above ? keyWidth : keyWidth + keyGap + Math.max(0, ...wrapped.flat().map((l) => measureText(l, single ? bold : font)));
  const lines = above ? names.map((n) => wrapText(n, single ? bold : font, width - keyWidth - keyGap)) : wrapped;

  const rowHeight = (i: number) => step * 1.08 + (above ? lines[i]!.length : lines[i]!.length - 1) * step;
  const rows = result.groups.map((_, g) => rowHeight(single ? 0 : g));
  const titles = blocks.map((b) => (single ? [] : wrapText(b.title, bold, width)));
  const blockHeight = (b: number) => (single ? rowHeight(b) : step * (titles[b]!.length + 0.15) + rows.reduce((a, h) => a + h, 0));
  const top = size * 0.95;
  const between = single ? 0 : size * 0.45;
  const height = top + blocks.reduce((a, _, b) => a + blockHeight(b), 0) + between * (blocks.length - 1);
  const left = labelWidth > 0 ? labelWidth + gap + firstHalf : firstHalf;
  const warnings: string[] = [];

  return {
    height, left, right: widest / 2, spacing: widest + size * 0.7, warnings,
    draw: (plot, from, x) => {
      if (!x) return [];
      const shift = centreShift(font);
      const nodes: SceneNode[] = [];
      // Names above the numbers start where the numbers do, if there is room.
      const longest = Math.max(
        ...titles.flat().map((l) => measureText(l, bold)),
        ...(above ? lines.flat().map((l) => keyWidth + keyGap + measureText(l, single ? bold : font)) : [])
      );
      const edge = Math.max(0, Math.min(plot.x - left, width - longest));
      const labelled = fittingTicks(x, ctx, ticks[0]).map((t) => t.value).filter((t) => cells[0]![0]!.has(t));
      // Ticks the user chose can be closer together than the numbers allow.
      let every = 1;
      const crowded = () => labelled.some((t, i) => i >= every && i % every === 0 && x.at(t) - x.at(labelled[i - every]!) < widest + size * 0.35);
      while (every < labelled.length && crowded()) every += 1;
      if (every > 1) warnings.push('The numbers under the graph do not fit at every tick, so some are left out. Use fewer ticks or a wider graph.');
      const shown = labelled.filter((_, i) => i % every === 0);

      const name = (values: string[], x0: number, first: number, rest: object) => values.forEach((value, i) =>
        nodes.push(text(x0, first + i * step + shift, value, size, { target: TARGET, ...rest })));
      const numbers = (b: number, g: number, y: number) => shown.forEach((t) =>
        nodes.push(text(x.at(t), y + shift, cells[b]![g]!.get(t)!, size, { anchor: 'middle', target: TARGET })));

      let y = from + top;
      blocks.forEach((block, b) => {
        if (single) {
          const own = lines[b]!;
          name(own, edge, y + step * 0.5, { bold: true, edit: own.length === 1 ? block.edit : undefined });
          numbers(b, 0, y + step * (above ? own.length + 0.5 : own.length / 2));
          y += rowHeight(b);
          return;
        }
        name(titles[b]!, edge, y + step * 0.5, { bold: true, edit: titles[b]!.length === 1 ? block.edit : undefined });
        y += step * (titles[b]!.length + 0.15);
        series.forEach((s, g) => {
          const own = lines[g]!;
          const middle = above ? y + step * (own.length + 0.5) : y + (step * own.length) / 2;
          if (withKey) {
            const keyY = above ? y + step * 0.5 : middle;
            nodes.push(line(edge, keyY, edge + keyWidth, keyY, { stroke: s.color, strokeWidth: style.dataWidth * 1.15, dash: s.dash, target: seriesTarget(s.name) }));
          }
          if (withName) {
            const color = spec.tableLabels === 'color' && contrast(s.color, '#FFFFFF') >= 3 ? s.color : undefined;
            name(own, edge + keyWidth + keyGap, y + step * 0.5, { target: seriesTarget(s.name), color, edit: own.length === 1 ? seriesTarget(s.name) : undefined });
          }
          numbers(b, g, middle);
          y += rows[g]!;
        });
        y += between;
      });
      return nodes;
    }
  };
}
