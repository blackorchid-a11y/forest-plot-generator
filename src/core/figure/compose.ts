import { shareSlots } from '../chart/series';
import type { AnyChart, BaseResult, ChartType, Insets, LayoutContext, Panel, PanelLayout } from '../chart/contract';
import { type Dataset, viewTable } from '../data/dataset';
import { spellingIssues } from '../data/spelling';
import { group, rect, text } from '../scene/build';
import { mm, type Scene, type SceneNode } from '../scene/types';
import { type FigureStyle, textSizes } from '../style';
import { lineHeight, lineMetrics, measureText, wrapText } from '../text/measure';
import type { Figure } from './types';

export type ChartLookup = (type: ChartType) => AnyChart;

/** Runs a panel's calculation. Results are cached until its inputs change. */
export function computePanel(panel: Panel, datasets: readonly Dataset[], charts: ChartLookup): BaseResult {
  const dataset = datasets.find((d) => d.id === panel.datasetId);
  if (!dataset) return { issues: [], empty: 'The data for this panel is missing.' };
  const specKey = panel.spec as object;
  let bySpec = resultCache.get(dataset);
  if (!bySpec) resultCache.set(dataset, (bySpec = new WeakMap()));
  let byMapping = bySpec.get(specKey);
  if (!byMapping) bySpec.set(specKey, (byMapping = new WeakMap()));
  let result = byMapping.get(panel.mapping);
  if (!result) {
    result = safeCompute(panel, dataset, charts);
    byMapping.set(panel.mapping, result);
  }
  return result;
}

const resultCache = new WeakMap<Dataset, WeakMap<object, WeakMap<object, BaseResult>>>();

function safeCompute(panel: Panel, dataset: Dataset, charts: ChartLookup): BaseResult {
  try {
    const chart = charts(panel.type);
    const table = viewTable(dataset, panel.mapping);
    const result = chart.compute(table, panel.spec);
    const spelling = result.empty ? [] : spellingIssues(table, chart.roles(panel.spec));
    return spelling.length ? { ...result, issues: [...result.issues, ...spelling] } : result;
  } catch (error) {
    // A fault in one panel must not take the others, or the editor, with it.
    console.error('Panel calculation failed:', error);
    return {
      issues: [{ severity: 'error', message: `This graph could not be calculated: ${(error as Error).message}` }],
      empty: 'This graph could not be calculated from the current data.'
    };
  }
}

export interface PlacedPanel {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComposedFigure {
  scene: Scene;
  panels: PlacedPanel[];
  results: Map<string, BaseResult>;
  /** Panel id -> compromises the layout made. */
  warnings: Map<string, string[]>;
  /** The look of the figure as it was drawn. */
  style: FigureStyle;
}

interface Slot {
  panel: Panel;
  row: number;
  column: number;
  span: number;
  x: number;
  width: number;
}

/** Places panels in reading order on a grid, honouring how many columns each spans. */
function arrange(figure: Figure, innerWidth: number, gap: number): Slot[] {
  const columns = Math.max(1, figure.page.columns);
  const unit = (innerWidth - gap * (columns - 1)) / columns;
  const slots: Slot[] = [];
  let row = 0;
  let column = 0;
  for (const panel of figure.panels) {
    const span = Math.min(Math.max(1, panel.span), columns);
    if (column + span > columns) {
      row += 1;
      column = 0;
    }
    slots.push({ panel, row, column, span, x: column * (unit + gap), width: unit * span + gap * (span - 1) });
    column += span;
  }
  return slots;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const panelLetter = (index: number, style: Figure['style']['panelLetters']): string => {
  if (style === 'none') return '';
  const letter = LETTERS[index % 26]!.repeat(Math.floor(index / 26) + 1);
  return style === 'upper' ? letter : style === 'lower' ? letter.toLowerCase() : `(${letter.toLowerCase()})`;
};

interface Heading {
  height: number;
  nodes: SceneNode[];
}

function headingFor(slot: Slot, index: number, figure: Figure): Heading {
  const { style } = figure;
  const sizes = textSizes(style);
  const letter = figure.panels.length > 1 ? panelLetter(index, style.panelLetters) : '';
  const letterStyle = { family: style.font, size: sizes.letter, bold: true };
  const titleStyle = { family: style.font, size: sizes.title, bold: true };
  const indent = letter ? measureText(letter, letterStyle) + sizes.body * 0.7 : 0;
  const lines = slot.panel.title.trim() ? wrapText(slot.panel.title, titleStyle, slot.width - indent) : [];
  if (!letter && !lines.length) return { height: 0, nodes: [] };
  const target = `panel:${slot.panel.id}`;
  const baseline = lineMetrics(letter ? letterStyle : titleStyle).capHeight * 1.05;
  const nodes: SceneNode[] = [];
  if (letter) nodes.push(text(0, baseline, letter, sizes.letter, { bold: true, target }));
  lines.forEach((value, i) => {
    nodes.push(text(indent, baseline + i * lineHeight(sizes.title), value, sizes.title, {
      bold: true, target, edit: lines.length === 1 ? `panel:${slot.panel.id}:title` : undefined
    }));
  });
  return { height: baseline + Math.max(0, lines.length - 1) * lineHeight(sizes.title) + sizes.body * 0.95, nodes };
}

function footnoteFor(slot: Slot, figure: Figure): Heading {
  const { style } = figure;
  const { small, body } = textSizes(style);
  if (!slot.panel.note.trim()) return { height: 0, nodes: [] };
  const font = { family: style.font, size: small };
  const lines = wrapText(slot.panel.note, font, slot.width);
  const top = body * 0.8;
  return {
    height: top + lines.length * lineHeight(small),
    nodes: lines.map((value, i) => text(0, top + lineHeight(small) * (i + 0.78), value, small, {
      target: `panel:${slot.panel.id}`, edit: lines.length === 1 ? `panel:${slot.panel.id}:note` : undefined
    }))
  };
}

function emptyPanel(message: string, ctx: LayoutContext): PanelLayout {
  const height = ctx.height ?? Math.max(90, ctx.width * 0.45);
  const lines = wrapText(message, { family: ctx.style.font, size: ctx.sizes.body }, ctx.width * 0.8);
  const top = height / 2 - ((lines.length - 1) * lineHeight(ctx.sizes.body)) / 2;
  return {
    width: ctx.width,
    height,
    insets: null,
    nodes: [
      rect(0.5, 0.5, ctx.width - 1, height - 1, { stroke: '#C9CED4', strokeWidth: 0.7, dash: [3, 3], radius: 4 }),
      ...lines.map((value, i) => text(ctx.width / 2, top + i * lineHeight(ctx.sizes.body), value, ctx.sizes.body, {
        anchor: 'middle', color: '#5F6973'
      }))
    ]
  };
}

function colouredGroups(panel: Panel, datasets: readonly Dataset[], charts: ChartLookup): readonly string[] {
  const result = computePanel(panel, datasets, charts);
  return result.empty ? [] : charts(panel.type).coloured?.(result, panel.spec) ?? [];
}

/** Lays out a whole figure. */
export function composeFigure(figure: Figure, datasets: readonly Dataset[], charts: ChartLookup): ComposedFigure {
  const { page } = figure;
  const style = figure.panels.length > 1 ? { ...figure.style, slots: shareSlots(figure.panels.map((p) => colouredGroups(p, datasets, charts))) } : figure.style;
  const sizes = textSizes(style);
  const width = mm(page.widthMm);
  const margin = mm(page.marginMm);
  const gap = mm(page.gapMm);
  const innerWidth = Math.max(width - margin * 2, 40);
  const slots = arrange(figure, innerWidth, gap);
  const results = new Map<string, BaseResult>();
  const headings = slots.map((slot, i) => headingFor(slot, i, figure));
  const footnotes = slots.map((slot) => footnoteFor(slot, figure));

  const layoutSlot = (slot: Slot, height: number | null, minInsets?: Partial<Insets>): PanelLayout => {
    const ctx: LayoutContext = { style, sizes, width: slot.width, height, minInsets };
    const result = computePanel(slot.panel, datasets, charts);
    results.set(slot.panel.id, result);
    if (result.empty) return emptyPanel(result.empty, ctx);
    try {
      return charts(slot.panel.type).layout(result, slot.panel.spec, ctx);
    } catch (error) {
      console.error('Panel layout failed:', error);
      return emptyPanel(`This graph could not be drawn: ${(error as Error).message}`, ctx);
    }
  };

  // First pass: natural heights and the insets each panel needs.
  const wanted = (slot: Slot, i: number) =>
    slot.panel.heightMm === null ? null : Math.max(40, mm(slot.panel.heightMm) - headings[i]!.height - footnotes[i]!.height);
  const first = slots.map((slot, i) => layoutSlot(slot, wanted(slot, i)));
  const rowCount = slots.length ? slots.at(-1)!.row + 1 : 0;
  const rowHeights = Array.from({ length: rowCount }, (_, row) =>
    Math.max(...slots.map((slot, i) => (slot.row === row ? headings[i]!.height + first[i]!.height + footnotes[i]!.height : 0))));

  // Second pass: panels in a row share their top and bottom insets, panels in
  // a column their left and right ones, so the axes line up.
  const shared = (pick: (slot: Slot) => boolean, side: keyof Insets) =>
    Math.max(0, ...slots.map((slot, i) => (pick(slot) ? first[i]!.insets?.[side] ?? 0 : 0)));
  const second = slots.map((slot, i) => {
    const own = first[i]!;
    const height = rowHeights[slot.row]! - headings[i]!.height - footnotes[i]!.height;
    if (slots.length === 1) return own;
    const inRow = (s: Slot) => s.row === slot.row;
    const inColumn = (s: Slot) => s.column === slot.column && s.span === slot.span;
    return layoutSlot(slot, height, own.insets ? {
      top: shared(inRow, 'top'), bottom: shared(inRow, 'bottom'), left: shared(inColumn, 'left'), right: shared(inColumn, 'right')
    } : undefined);
  });

  const nodes: SceneNode[] = [];
  let y = margin;
  if (figure.title.trim()) {
    const size = sizes.title * 1.12;
    const lines = wrapText(figure.title, { family: style.font, size, bold: true }, innerWidth);
    lines.forEach((value, i) => {
      nodes.push(text(margin, y + size * 0.78 + i * lineHeight(size), value, size, {
        bold: true, target: 'figure', edit: lines.length === 1 ? 'figure:title' : undefined
      }));
    });
    y += lines.length * lineHeight(size) + sizes.body * 0.6;
  }

  const placed: PlacedPanel[] = [];
  for (let row = 0; row < rowCount; row += 1) {
    slots.forEach((slot, i) => {
      if (slot.row !== row) return;
      const heading = headings[i]!;
      const target = `panel:${slot.panel.id}`;
      nodes.push(group([
        ...heading.nodes, group(second[i]!.nodes, { dy: heading.height, target: `chart:${slot.panel.id}` }),
        group(footnotes[i]!.nodes, { dy: heading.height + second[i]!.height })
      ], { dx: margin + slot.x, dy: y, target }));
      placed.push({ id: slot.panel.id, x: margin + slot.x, y, width: slot.width, height: rowHeights[row]! });
    });
    y += rowHeights[row]! + (row < rowCount - 1 ? gap : 0);
  }

  return {
    scene: {
      width,
      height: Math.max(y + margin, 40),
      family: style.font,
      ink: style.ink,
      background: style.background === 'white' ? '#FFFFFF' : null,
      nodes,
      title: figure.title.trim() || figure.name
    },
    panels: placed,
    results,
    style,
    warnings: new Map(slots.map((slot, i) => [slot.panel.id, second[i]!.warnings ?? []]))
  };
}
