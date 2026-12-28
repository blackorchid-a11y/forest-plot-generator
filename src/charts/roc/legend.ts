import type { LayoutContext } from '@core/chart/contract';
import { type Series, seriesTarget } from '@core/chart/series';
import { formatPLabel, formatPValue } from '@core/format/numbers';
import { group, line, text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { centreShift, lineHeight, measureText, wrapText } from '@core/text/measure';
import { plainText } from '@core/text/rich';
import type { RocResult } from './compute';
import type { RocSpec } from './spec';
import { areaName, areaText, levelText } from './text';

// The legend of a ROC figure is a small table: curve, area with its interval,
// and the P values of any comparison. It is built to a given width, and gives
// up columns before it gives up words.

export interface RocLegend {
  width: number;
  height: number;
  nodes: SceneNode[];
}

/** Pairs listed in the figure; beyond this they are only in the results. */
const MAX_PAIRS = 6;

export const labelOf = (series: readonly Series[], name: string): string => series.find((s) => s.name === name)?.label ?? name;

/** The lines under the table: what the test says about the curves together. */
export function comparisonLines(result: RocResult, series: readonly Series[], spec: RocSpec, ctx: Pick<LayoutContext, 'style'>): string[] {
  const { comparisons } = result;
  if (!comparisons || spec.comparison === 'none') return [];
  const { numbers } = ctx.style;
  const test = comparisons.method === 'delong' ? 'DeLong test' : 'Bootstrap test';
  if (comparisons.pairs.length === 1) {
    const p = formatPLabel(comparisons.pairs[0]!.test.p, numbers);
    return p ? [`${test}: ${p}`] : [];
  }
  if (spec.comparison === 'pairs') {
    return comparisons.pairs.slice(0, MAX_PAIRS).flatMap((pair) => {
      const p = formatPLabel(pair.adjusted, numbers);
      return p ? [`${labelOf(series, pair.a)} vs ${labelOf(series, pair.b)}: ${p}`] : [];
    });
  }
  if (spec.comparison === 'reference') return [];
  const p = comparisons.overall ? formatPLabel(comparisons.overall.p, numbers) : '';
  return p ? [`Overall ${comparisons.method === 'delong' ? test : 'bootstrap test'}: ${p}`] : [];
}

export const pairsLeftOut = (result: RocResult, spec: RocSpec): number =>
  (spec.comparison === 'pairs' ? Math.max(0, (result.comparisons?.pairs.length ?? 0) - MAX_PAIRS) : 0);

interface Row {
  series: Series;
  area: string;
  p: string;
}

export function rocLegend(result: RocResult, series: readonly Series[], spec: RocSpec, ctx: LayoutContext, maxWidth: number, withTests = true): RocLegend {
  const { style, sizes } = ctx;
  const font = { family: style.font, size: sizes.body };
  const small = { family: style.font, size: sizes.small };
  const step = lineHeight(sizes.body) * 1.06;
  const shift = centreShift(font);
  const { numbers } = style;
  const nodes: SceneNode[] = [];
  const notes = withTests ? comparisonLines(result, series, spec, ctx) : [];
  let y = 0;
  let width = 0;

  const put = (value: string, x: number, rest: Parameters<typeof text>[4] = {}, size = sizes.body) => {
    nodes.push(text(x, y + step / 2 + shift, value, size, rest));
    width = Math.max(width, rest.anchor === 'end' ? x : x + measureText(value, { family: style.font, size, bold: rest.bold }));
  };

  if (result.curves.length === 1) {
    const curve = result.curves[0]!;
    if (spec.showArea) {
      const value = areaText(curve, spec, numbers, { interval: false });
      const interval = areaText(curve, spec, numbers).slice(value.length).replace('(', `(${levelText(spec)} `).trim();
      const head = `${areaName(spec, result)} ${value}`;
      const p = spec.showAreaP ? formatPLabel(curve.area.p, numbers) : '';
      const whole = [interval ? `${head} ${interval}` : head, ...(p ? [p] : [])];
      const lines = Math.max(...whole.map((l) => measureText(l, font))) <= maxWidth ? whole : [head, ...(interval ? [interval] : []), ...(p ? [p] : [])];
      for (const value_ of lines) {
        put(value_, 0, { target: 'legend' });
        y += step;
      }
    }
    return { width, height: y, nodes };
  }

  // ------------------------------------------------------------- the table
  const shown = series.filter((s) => result.curves.some((c) => c.name === s.name));
  const reference = spec.comparison === 'reference' && result.comparisons && result.curves.length > 2 ? result.curves[0]!.name : null;
  const rows: Row[] = shown.map((s) => {
    const curve = result.curves.find((c) => c.name === s.name)!;
    const pair = reference ? result.comparisons!.pairs.find((p) => p.b === s.name) : undefined;
    return {
      series: s, area: spec.showArea ? areaText(curve, spec, numbers) : '',
      p: reference ? (pair ? formatPValue(pair.adjusted, numbers) || '–' : 'Reference') : spec.showAreaP ? formatPValue(curve.area.p, numbers) || '–' : ''
    };
  });
  const keyWidth = sizes.body * 2.1;
  const gap = sizes.body * 0.6;
  const wide = sizes.body * 1.1;
  const nameAt = keyWidth + gap;
  const areaHead = !spec.showArea ? '' : spec.showInterval ? `${areaName(spec, result)} (${levelText(spec)})` : areaName(spec, result);
  const pHead = !rows.some((r) => r.p) ? '' : reference ? '*P* vs reference' : '*P*';
  const widest = (values: string[]) => Math.max(0, ...values.map((v) => measureText(v, font)));
  const areaWidth = widest([areaHead, ...rows.map((r) => r.area)]);
  const pWidth = widest([pHead, ...rows.map((r) => r.p)]);
  const extra = (areaWidth ? wide + areaWidth : 0) + (pWidth ? wide + pWidth : 0);
  const nameWidth = widest(rows.map((r) => r.series.label));
  const longestWord = widest(rows.flatMap((r) => r.series.label.split(/\s+/)));
  const room = maxWidth - nameAt - extra;
  // Beside the name while names stay readable, else under it.
  const beside = room >= Math.min(nameWidth, Math.max(longestWord, sizes.body * 6));
  const nameRoom = Math.max(sizes.body * 3, beside ? Math.min(nameWidth, room) : maxWidth - nameAt) + 0.01;
  const areaAt = nameAt + Math.min(nameWidth, nameRoom) + wide;
  const pAt = areaAt + (areaWidth ? areaWidth + wide : 0);

  if (beside && (areaHead || pHead)) {
    if (areaHead) put(areaHead, areaAt, { target: 'legend' });
    if (pHead) put(pHead, pAt, { target: 'legend' });
    y += step;
  }
  rows.forEach((row, at) => {
    const { series: s } = row;
    if (!beside && at > 0) y += sizes.small * 0.45;
    const target = seriesTarget(s.name);
    const lines = wrapText(s.label, font, nameRoom);
    nodes.push(line(0, y + step / 2, keyWidth, y + step / 2, { stroke: s.color, strokeWidth: style.dataWidth * 1.15, dash: s.dash, target }));
    if (beside) {
      if (row.area) put(row.area, areaAt, { target });
      if (row.p) put(row.p, pAt, { target });
    }
    for (const value of lines) {
      put(value, nameAt, { target, edit: lines.length === 1 ? target : undefined });
      y += step;
    }
    if (!beside) {
      const p = row.p && row.p !== 'Reference' ? formatPValueLabel(row.p, numbers.pSymbol) : row.p;
      for (const value of [row.area && `${areaName(spec, result)} ${row.area}`, p].filter(Boolean)) {
        for (const part of wrapText(value, small, maxWidth - nameAt)) {
          y -= step * 0.06;
          put(part, nameAt, { target }, sizes.small);
          y += lineHeight(sizes.small);
        }
      }
    }
  });
  if (notes.length) {
    y += sizes.body * 0.35;
    for (const note of notes) {
      for (const part of wrapText(note.replace(/(\*?P\*?) ([=<>]) /gi, '$1\u00A0$2\u00A0'), font, Math.max(maxWidth, sizes.body * 8))) {
        put(part, 0, { target: 'roc.comparison' });
        y += step;
      }
    }
  }
  return { width, height: y, nodes };
}

const formatPValueLabel = (value: string, symbol: string): string => (/^[<>]/.test(value) ? `${symbol} ${value[0]} ${value.slice(1)}` : `${symbol} = ${value}`);

/** Puts a legend somewhere, all of it answering to a click. */
export const placeLegend = (legend: RocLegend, dx: number, dy: number): SceneNode => group(legend.nodes, { dx, dy, target: 'legend' });

export const plainLabel = (series: readonly Series[], name: string): string => plainText(labelOf(series, name));
