import { plainText } from '@core/text/rich';
import { drawXAxis, xAxisSize } from '@core/axis/draw';
import { makeScale, resolveDomain, type Scale } from '@core/axis/scale';
import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { formatCount, formatFixed, formatInterval, formatPLabel, formatSignificant } from '@core/format/numbers';
import { diamond, line, marker, path, polyline, rect, text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { inkOn, seriesColor, textSizes, type TextSizes } from '@core/style';
import { centreShift, lineHeight, measureText, wrapText } from '@core/text/measure';
import { type Cell, type ColumnDef, estimateCell, forestColumns, pooledCell, studyCell } from './columns';
import type { ForestResult, ForestRow, ForestSection, PooledRow } from './compute';
import { type ForestSpec, measureLong } from './spec';

interface Column extends ColumnDef {
  x: number;
  width: number;
  leftWidth: number;
  header: string[];
}

type Line =
  | { kind: 'section'; section: ForestSection }
  | { kind: 'row'; row: ForestRow; indent: boolean; sectionIndex: number }
  | { kind: 'pooled'; pooled: PooledRow; label: string; weight: number | null; overall: boolean; indent: boolean; sectionIndex: number }
  | { kind: 'prediction'; pooled: PooledRow; label: string; indent: boolean }
  | { kind: 'note'; value: string; indent: boolean }
  | { kind: 'space'; size: number };

interface MeasuredLine {
  line: Line;
  height: number;
  labelLines: string[];
}

export const METHOD_LABELS: Record<ForestResult['method'], string> = {
  reml: 'Random-effects model',
  dl: 'Random-effects model',
  pm: 'Random-effects model',
  fixed: 'Common-effect model',
  mh: 'Common-effect model (Mantel–Haenszel)',
  peto: 'Common-effect model (Peto)'
};

export function overallLabel(spec: ForestSpec, result: ForestResult): string {
  if (spec.overallLabel.trim()) return spec.overallLabel;
  return spec.measure === 'PETO' && result.method === 'fixed' ? 'Peto model' : METHOD_LABELS[result.method];
}

/** Keeps "*P* = 0.94" on one line when the text around it wraps. */
const unbroken = (value: string): string => value.replace(/ /g, '\u00A0');

/** "Heterogeneity: *τ*² = 0.31; *χ*² = 152.2, df = 12 (*P* < 0.001); *I*² = 92%" */
export function heterogeneityText(pooled: PooledRow, result: ForestResult, ctx: Pick<LayoutContext, 'style'>): string {
  const h = pooled.pooled.heterogeneity;
  if (!h) return '';
  const { numbers } = ctx.style;
  const random = ['reml', 'dl', 'pm'].includes(result.method);
  const parts = [
    `*I*² = ${formatFixed(h.i2 * 100, 0, numbers)}%`,
    ...(random ? [`*τ*² = ${h.tau2 === 0 ? '0' : formatSignificant(h.tau2, h.tau2 < 0.01 ? 1 : 2, numbers)}`] : []),
    `*χ*² = ${formatFixed(h.q, 1, numbers)}, df = ${h.df} (${formatPLabel(h.p, numbers)})`
  ];
  return `Heterogeneity: ${parts.map(unbroken).join('; ').replace(/,\u00A0df/g, ', df')}`;
}

const testText = (pooled: PooledRow, ctx: LayoutContext): string => {
  const { statistic, df, p } = pooled.pooled;
  const { numbers } = ctx.style;
  const name = Number.isFinite(df) ? `*t*~${df}~` : '*z*';
  return `Test for overall effect: ${unbroken(`${name} = ${formatFixed(statistic, 2, numbers)} (${formatPLabel(p, numbers)})`)}`;
};

/** A forest plot of more rows is not a figure any more, and would keep the app busy. */
const MOST_ROWS = 500;

function buildLines(result: ForestResult, spec: ForestSpec, ctx: LayoutContext): Line[] {
  const lines: Line[] = [];
  const named = result.sections.filter((s) => s.name);
  const note = (value: string, indent: boolean) => { if (value) lines.push({ kind: 'note', value, indent }); };
  let drawn = 0;
  result.sections.forEach((section, i) => {
    if (i > 0) lines.push({ kind: 'space', size: 0.55 });
    if (section.name) lines.push({ kind: 'section', section });
    const indent = Boolean(section.name) && spec.indent;
    for (const row of section.rows.slice(0, Math.max(0, MOST_ROWS - drawn))) lines.push({ kind: 'row', row, indent, sectionIndex: Math.max(0, named.indexOf(section)) });
    drawn += section.rows.length;
    if (section.pooled) {
      lines.push({
        kind: 'pooled', pooled: section.pooled, label: 'Subtotal', indent, overall: false, sectionIndex: named.indexOf(section),
        weight: section.rows.reduce((a, r) => a + (r.weight ?? 0), 0)
      });
      if (spec.showHeterogeneity) note(heterogeneityText(section.pooled, result, ctx), indent);
    }
  });
  if (result.overall) {
    lines.push({ kind: 'space', size: 0.55 });
    lines.push({ kind: 'pooled', pooled: result.overall, label: overallLabel(spec, result), weight: 100, overall: true, indent: false, sectionIndex: 0 });
    if (result.overall.prediction) {
      lines.push({ kind: 'prediction', pooled: result.overall, label: 'Prediction interval', indent: false });
    }
    if (spec.showHeterogeneity) note(heterogeneityText(result.overall, result, ctx), false);
    if (spec.showOverallTest) note(testText(result.overall, ctx), false);
  }
  if (result.subgroupTest) {
    const { q, df, p } = result.subgroupTest;
    const { numbers } = ctx.style;
    if (!result.overall) lines.push({ kind: 'space', size: 0.4 });
    note(`Test for subgroup differences: ${unbroken(`*χ*² = ${formatFixed(q, 1, numbers)},`)} ${unbroken(`df = ${df} (${formatPLabel(p, numbers)})`)}`, false);
  }
  return lines;
}

const cellOf = (key: string, item: Line, spec: ForestSpec, result: ForestResult, ctx: LayoutContext): Cell => {
  const { numbers } = ctx.style;
  switch (item.kind) {
    case 'row':
      return studyCell(key, item.row, spec, result, numbers);
    case 'pooled':
      return pooledCell(key, item.pooled, result, numbers, { weight: item.weight, label: item.label });
    case 'prediction':
      if (key === 'label') return { text: item.label };
      if (key === 'estimate') {
        const { low, high } = item.pooled.prediction!;
        return { left: '', text: ` ${formatInterval(low, high, { decimals: result.decimals }, numbers)}` };
      }
      return { text: '' };
    case 'section':
      if (key === 'label') return { text: item.section.name };
      if (key === 'interaction' && item.section.interaction) {
        const value = formatPLabel(item.section.interaction.p, numbers).replace(/^\S+ (= )?/, '');
        return { left: value.startsWith('<') || value.startsWith('>') ? value[0] : '', text: value.replace(/^[<>] ?/, '') };
      }
      return { text: '' };
    default:
      return { text: '' };
  }
};

interface Fit {
  sizes: TextSizes;
  columns: Column[];
  plotLeft: number;
  plotRight: number;
  labelWidth: number;
}

/** Sizes the text columns and gives the rest of the width to the plot. */
function fitColumns(defs: ColumnDef[], lines: Line[], spec: ForestSpec, result: ForestResult, ctx: LayoutContext): Fit {
  const { width, style } = ctx;
  const wantedPlot = Math.max(80, width * (width > 380 ? 0.3 : 0.26));
  let last!: Fit;
  // Shrink the text a little at a time, and only when the columns do not fit.
  // Journals want at least 6 pt, so columns go before the text gets smaller than that.
  const smallest = Math.min(1, Math.max(0.62, 6 / ctx.sizes.body));
  for (let scale = 1; scale >= smallest - 1e-9; scale -= 0.04) {
    const sizes = scale === 1 ? ctx.sizes : textSizes({ ...style, fontSize: style.fontSize * scale });
    const body = { family: style.font, size: sizes.body };
    const bold = { ...body, bold: true };
    const gap = sizes.body * 1.25;
    const indent = sizes.body * 1.1;
    const measureCell = (item: Line, value: string) => measureText(value, item.kind === 'pooled' || item.kind === 'section'
      || (item.kind === 'row' && (item.row.bold || item.row.summary)) ? bold : body);

    const columns: Column[] = defs.map((def) => {
      let leftWidth = 0;
      let rightWidth = 0;
      let whole = 0;
      for (const item of lines) {
        const cell = cellOf(def.key, item, spec, result, ctx);
        if (cell.left !== undefined) {
          leftWidth = Math.max(leftWidth, measureCell(item, cell.left));
          rightWidth = Math.max(rightWidth, measureCell(item, cell.text));
        } else {
          const own = 'indent' in item && item.indent ? indent : 0;
          whole = Math.max(whole, measureCell(item, cell.text) + (def.key === 'label' ? own : 0));
        }
      }
      let columnWidth = Math.max(leftWidth + rightWidth, whole);
      // Headings wrap, but never inside a word.
      const words = def.title.split(/\s+/).map((w) => measureText(w, bold));
      columnWidth = Math.max(columnWidth, ...words);
      // One extra line at most, and none where the heading already has its own breaks.
      const given = def.title.split('\n').length;
      while (def.key !== 'label' && wrapText(def.title, bold, columnWidth + 0.01).length > (given > 1 ? given : 2)) columnWidth += sizes.body * 0.5;
      return { ...def, x: 0, width: columnWidth, leftWidth, header: [] };
    });

    const label = columns.find((c) => c.key === 'label');
    const fixed = columns.reduce((a, c) => a + (c === label ? 0 : c.width), 0) + gap * (columns.length + (columns.some((c) => c.side === 'right') ? 0 : -0.5));
    let plotWidth = width - fixed - (label?.width ?? 0);
    if (label && plotWidth < wantedPlot) {
      // The name column wraps before anything else gives way.
      const narrowest = Math.max(sizes.body * 8, width * 0.2, ...label.title.split(/\s+/).map((w) => measureText(w, bold)));
      label.width = Math.min(label.width, Math.max(narrowest, label.width - (wantedPlot - plotWidth)));
      plotWidth = width - fixed - label.width;
    }
    for (const column of columns) column.header = wrapText(column.title, bold, column.width + 0.01);
    let x = 0;
    for (const column of columns.filter((c) => c.side === 'left')) {
      column.x = x;
      x += column.width + gap;
    }
    const plotLeft = x;
    let right = width;
    for (const column of columns.filter((c) => c.side === 'right').reverse()) {
      right -= column.width;
      column.x = right;
      right -= gap;
    }
    const plotRight = columns.some((c) => c.side === 'right') ? right : width - sizes.small;
    last = { sizes, columns, plotLeft, plotRight, labelWidth: label?.width ?? 0 };
    if (plotRight - plotLeft >= Math.min(wantedPlot, width * 0.24)) return last;
  }
  if (last.plotRight - last.plotLeft < Math.min(wantedPlot, width * 0.24) * 0.8) {
    // Still no room: drop the least important column and start again.
    const order = ['p', 'n', 'events', 'mean', 'weight', 'interaction', 'estimate'];
    const extras = defs.filter((d) => d.key.startsWith('extra:'));
    const kind = (d: ColumnDef) => d.title.trim().split(/\s+/).at(-1);
    // The two arms go together: one alone would mislead.
    const drop = extras.length ? extras.filter((d) => kind(d) === kind(extras.at(-1)!)) : order.map((key) => defs.filter((d) => d.key.startsWith(key))).find((found) => found.length) ?? [];
    if (drop.length) return fitColumns(defs.filter((d) => !drop.includes(d)), lines, spec, result, ctx);
  }
  return last;
}

export function forestLayout(result: ForestResult, spec: ForestSpec, ctx: LayoutContext): PanelLayout {
  const { style, width } = ctx;
  const lines = buildLines(result, spec, ctx);
  const defs = forestColumns(spec, result).filter((c) => c.show);
  const fit = fitColumns(defs, lines, spec, result, ctx);
  const { sizes, columns, plotLeft, plotRight } = fit;
  const inner = { ...ctx, sizes };
  const body = { family: style.font, size: sizes.body };
  const bold = { ...body, bold: true };
  const small = { family: style.font, size: sizes.small };
  const step = lineHeight(sizes.body);
  const indentWidth = sizes.body * 1.1;
  const nodes: SceneNode[] = [];
  const label = columns.find((c) => c.key === 'label');

  // ------------------------------------------------------------ row heights
  const lastLeft = columns.filter((c) => c.side === 'left').at(-1);
  const noteWidth = Math.max(60, (lastLeft ? lastLeft.x + lastLeft.width : plotLeft) - 0);
  const measured: MeasuredLine[] = lines.map((item) => {
    if (item.kind === 'space') return { line: item, height: step * item.size, labelLines: [] };
    if (item.kind === 'note') {
      const wrapped = wrapText(item.value, small, noteWidth - (item.indent ? indentWidth : 0));
      return { line: item, height: wrapped.length * lineHeight(sizes.small) + sizes.small * 0.35, labelLines: wrapped };
    }
    const heavy = item.kind !== 'prediction' && (item.kind !== 'row' || item.row.bold || item.row.summary);
    const value = cellOf('label', item, spec, result, inner).text;
    const room = (label?.width ?? 0) - ('indent' in item && item.indent ? indentWidth : 0);
    // A section name may run on over the empty columns beside it.
    const own = item.kind === 'section' ? Math.max(room, plotLeft - sizes.body * 1.25) : room;
    const wrapped = label ? wrapText(value, heavy ? bold : body, own + 0.01) : [];
    return { line: item, height: step * 1.38 * spec.rowSpacing + step * Math.max(0, wrapped.length - 1), labelLines: wrapped };
  });

  // ----------------------------------------------------------------- heading
  const headerLines = Math.max(0, ...columns.map((c) => c.header.length));
  const headerHeight = headerLines * step + sizes.body * 0.5;
  for (const column of columns) {
    column.header.forEach((value, i) => {
      const y = headerHeight - sizes.body * 0.5 - (column.header.length - 1 - i) * step - step * 0.2;
      const x = column.align === 'end' ? column.x + column.width : column.x;
      nodes.push(text(x, y, value, sizes.body, {
        bold: true, anchor: column.align, target: 'forest.columns', edit: column.header.length === 1 ? `column.${column.key}` : undefined
      }));
    });
  }
  if (spec.rules) nodes.push(line(0, headerHeight, width, headerHeight, { stroke: style.ink, strokeWidth: style.axisWidth, target: 'forest.columns' }));

  // -------------------------------------------------------------------- axis
  const values: number[] = [];
  for (const item of lines) {
    const interval = item.kind === 'row' ? item.row.interval : item.kind === 'pooled' ? item.pooled.interval : null;
    if (interval) values.push(interval.low, interval.value, interval.high);
    if (item.kind === 'prediction') values.push(item.pooled.prediction!.low, item.pooled.prediction!.high);
  }
  const logScale = spec.axis.scale === 'log' && result.ratio;
  const plotWidth = plotRight - plotLeft;
  const domain = resolveDomain({
    values, reference: result.nullValue, padding: 0.03, toTicks: true, count: Math.max(3, Math.min(8, Math.round(plotWidth / 34))),
    options: { ...spec.axis, scale: logScale ? 'log' : 'linear' }, bounds: result.ratio && !logScale ? [0, null] : undefined
  });
  const inset = sizes.small * 0.7;
  const scale = makeScale(domain, plotLeft + inset, plotRight - inset);
  const percent = Math.round(spec.level * 100);
  const title = !spec.showAxisTitle ? '' : spec.axis.title.trim() || `${measureLong(spec)} (${percent}% CI)`;

  // --------------------------------------------------- height, spread to fit
  const favours = [spec.favoursLeft.trim(), spec.favoursRight.trim()];
  const nullX = scale.contains(result.nullValue) ? scale.at(result.nullValue) : (plotLeft + plotRight) / 2;
  const favoursGap = sizes.small * 0.9;
  const favoursLines = [
    favours[0] ? wrapText(favours[0], small, Math.max(40, nullX - favoursGap)) : [],
    favours[1] ? wrapText(favours[1], small, Math.max(40, width - nullX - favoursGap)) : []
  ];
  const favoursHeight = favours.some(Boolean) ? Math.max(...favoursLines.map((l) => l.length)) * lineHeight(sizes.small) + sizes.small * 0.5 : 0;
  const axisLayout = xAxisSize('', plotWidth, inner);
  const titleLines = title ? wrapText(title, body, Math.max(plotWidth * 1.5, 90)) : [];
  const titleHeight = titleLines.length ? titleLines.length * step + sizes.body * 0.35 : 0;
  const footer = axisLayout.height + favoursHeight + titleHeight;
  const rowsNatural = measured.reduce((a, m) => a + m.height, 0);
  const topGap = sizes.body * 0.45;
  const bottomGap = sizes.body * 0.5;
  const natural = headerHeight + topGap + rowsNatural + bottomGap + footer;
  const spare = ctx.height === null ? 0 : Math.max(0, ctx.height - natural);
  const stretch = Math.min(1.7, 1 + spare / Math.max(rowsNatural, 1));
  const height = Math.max(natural, ctx.height ?? 0);

  // -------------------------------------------------------------------- rows
  const top = headerHeight + topGap;
  const base = top + rowsNatural * stretch + bottomGap;
  const data: SceneNode[] = [];
  const shades: SceneNode[] = [];
  const shift = centreShift(body);
  const mainColor = spec.color ?? seriesColor(style, 0);
  const summaryColor = spec.summaryColor ?? style.ink;
  const maxWeight = Math.max(...lines.map((l) => (l.kind === 'row' && !l.row.summary ? l.row.weight ?? 0 : 0)), 1e-9);
  let overallY: number | null = null;
  let y = top;
  let shaded = 0;

  for (const { line: item, height: natural_, labelLines } of measured) {
    const rowHeight = natural_ * stretch;
    const middle = y + rowHeight / 2;
    if (item.kind === 'space') { y += rowHeight; continue; }
    if (item.kind === 'note') {
      const x = item.indent ? indentWidth : 0;
      labelLines.forEach((value, i) => {
        data.push(text(x, y + lineHeight(sizes.small) * (i + 0.72), value, sizes.small, { target: 'forest.analysis' }));
      });
      y += rowHeight;
      continue;
    }
    if (spec.stripes && item.kind === 'row') {
      if (shaded % 2 === 0) shades.push(rect(0, y, width, rowHeight, { fill: '#F4F4F4', target: `row:${item.row.id}` }));
      shaded += 1;
    } else if (item.kind === 'section') shaded = 0;

    const heavy = item.kind === 'pooled' || item.kind === 'section' || (item.kind === 'row' && (item.row.bold || item.row.summary));
    const target = item.kind === 'row' ? `row:${item.row.id}` : item.kind === 'section' ? 'forest.sections' : 'forest.analysis';
    for (const column of columns) {
      if (column.key === 'label') {
        const x = column.x + ('indent' in item && item.indent ? indentWidth : 0);
        labelLines.forEach((value, i) => {
          data.push(text(x, middle + shift + (i - (labelLines.length - 1) / 2) * step, value, sizes.body, {
            bold: heavy, target,
            edit: labelLines.length !== 1 ? undefined : item.kind === 'row' ? `cell.${item.row.id}.label`
              : item.kind === 'pooled' && item.overall ? 'spec.overallLabel' : undefined
          }));
        });
        continue;
      }
      const cell = cellOf(column.key, item, spec, result, inner);
      if (cell.left !== undefined) {
        const bolder = heavy && item.kind !== 'section';
        if (cell.left) data.push(text(column.x + column.leftWidth, middle + shift, cell.left, sizes.body, { anchor: 'end', bold: bolder, target }));
        // Leading spaces are not drawn, so they become an offset instead.
        const trimmed = cell.text.trimStart();
        const lead = measureText(cell.text.slice(0, cell.text.length - trimmed.length), body);
        if (trimmed) data.push(text(column.x + column.leftWidth + lead, middle + shift, trimmed, sizes.body, { bold: bolder, target }));
      } else if (cell.text) {
        const x = column.align === 'end' ? column.x + column.width : column.x;
        data.push(text(x, middle + shift, cell.text, sizes.body, {
          anchor: column.align, bold: heavy, target, color: cell.text === 'Not estimable' ? '#737373' : undefined
        }));
      }
    }

    if (item.kind === 'row' && item.row.reference) {
      const size = sizes.body * 0.6 * spec.markerScale;
      const none = result.ratio ? 1 : 0;
      if (scale.contains(none)) data.push(line(scale.at(none), middle - size / 2, scale.at(none), middle + size / 2, { stroke: item.row.color ?? mainColor, strokeWidth: style.dataWidth * 1.6, target }));
    }
    if (item.kind === 'row' && item.row.interval) {
      const { row } = item;
      const significant = row.interval!.low > result.nullValue || row.interval!.high < result.nullValue;
      const color = row.color ?? (row.summary ? summaryColor
        : spec.colorMode === 'significance' ? (significant ? mainColor : spec.mutedColor)
          : spec.colorMode === 'subgroup' ? seriesColor(style, item.sectionIndex) : mainColor);
      if (row.summary) {
        data.push(...summaryDiamond(row.interval!, scale, middle, sizes.body * 0.48, color, target));
      } else {
        const largest = Math.min(rowHeight * 0.74, sizes.body * 1.25) * spec.markerScale;
        const smallest = sizes.body * 0.3 * spec.markerScale;
        const size = spec.sizeMode === 'equal' || row.weight === null
          ? sizes.body * 0.68 * spec.markerScale
          : Math.max(smallest, largest * Math.sqrt(row.weight / maxWeight));
        data.push(...intervalMark(row.interval!, scale, middle, size, color, spec, style.dataWidth, sizes.body, target));
      }
    }
    if (item.kind === 'pooled') {
      const color = !item.overall && spec.colorMode === 'subgroup' ? seriesColor(style, item.sectionIndex) : summaryColor;
      if (item.overall) overallY = middle;
      data.push(...summaryDiamond(item.pooled.interval, scale, middle, sizes.body * (item.overall ? 0.55 : 0.46), color, 'forest.analysis'));
    }
    if (item.kind === 'prediction') {
      const { low, high } = item.pooled.prediction!;
      const a = scale.clamp(low);
      const b = scale.clamp(high);
      const thickness = Math.max(1.6, sizes.body * 0.26);
      data.push(rect(a, middle - thickness / 2, Math.max(b - a, 0.5), thickness, { fill: summaryColor, target: 'forest.analysis' }));
      if (low < scale.min) data.push(arrow(a, middle, -1, sizes.body * 0.42, summaryColor, 'forest.analysis'));
      if (high > scale.max) data.push(arrow(b, middle, 1, sizes.body * 0.42, summaryColor, 'forest.analysis'));
    }
    y += rowHeight;
  }

  // ------------------------------------------------- reference lines and grid
  const back: SceneNode[] = [...shades];
  if (spec.axis.grid) {
    for (const tick of scale.ticks) {
      if (tick === result.nullValue) continue;
      back.push(line(scale.at(tick), headerHeight, scale.at(tick), base, { stroke: '#DDDDDD', strokeWidth: Math.max(0.35, style.axisWidth * 0.7), target: 'axis.x' }));
    }
  }
  if (spec.showNull && scale.contains(result.nullValue)) {
    back.push(line(nullX, headerHeight, nullX, base, { stroke: style.ink, strokeWidth: style.axisWidth, target: 'axis.x' }));
  }
  if (spec.pooledLine && result.overall && overallY !== null && scale.contains(result.overall.interval.value)) {
    const x = scale.at(result.overall.interval.value);
    if (Math.abs(x - nullX) > 0.8) {
      back.push(line(x, top, x, overallY, { stroke: summaryColor, strokeWidth: style.axisWidth, dash: [2, 2], target: 'forest.analysis' }));
    }
  }

  // ------------------------------------------------------------------ footer
  const front = drawXAxis(scale, base, axisLayout, inner, { keep: result.nullValue });
  let cursor = base + axisLayout.height + sizes.small * 0.35;
  if (favoursHeight) {
    favoursLines[0]!.forEach((value, i) => front.push(text(nullX - favoursGap, cursor + lineHeight(sizes.small) * (i + 0.76),
      value, sizes.small, { anchor: 'end', target: 'forest.favours', edit: favoursLines[0]!.length === 1 ? 'spec.favoursLeft' : undefined })));
    favoursLines[1]!.forEach((value, i) => front.push(text(nullX + favoursGap, cursor + lineHeight(sizes.small) * (i + 0.76),
      value, sizes.small, { target: 'forest.favours', edit: favoursLines[1]!.length === 1 ? 'spec.favoursRight' : undefined })));
    cursor += favoursHeight;
  }
  if (titleLines.length) {
    const widest = Math.max(...titleLines.map((l) => measureText(l, body)));
    const centre = Math.min(Math.max((scale.from + scale.to) / 2, widest / 2), width - widest / 2);
    titleLines.forEach((value, i) => front.push(text(centre, cursor + step * (i + 0.8), value, sizes.body, {
      anchor: 'middle', target: 'axis.x', edit: titleLines.length === 1 ? 'spec.axis.title' : undefined
    })));
  }

  const warnings: string[] = [];
  const total = result.sections.reduce((a, s) => a + s.rows.length, 0);
  if (total > MOST_ROWS) warnings.push(`Only the first ${MOST_ROWS} of ${formatCount(total)} rows are drawn, which is already more than a page can hold. A pooled result includes them all.`);
  if (fit.sizes.body < style.fontSize * 0.9) warnings.push(`The columns need more room than this width gives, so the text was reduced to ${sizes.body.toFixed(1)} pt. Hide a column or use a wider page.`);
  if (columns.length < defs.length) {
    const lost = defs.filter((d) => !columns.some((c) => c.key === d.key)).map((d) => `“${plainText(d.title.replace(/\n/g, ' ')) || d.key}”`);
    warnings.push(`There is no room for the column${lost.length > 1 ? 's' : ''} ${lost.join(', ')} at this width. Use a wider page, or hide another column.`);
  }
  if (domain.problem) warnings.push(domain.problem);
  return {
    width, height, nodes: [...back, ...nodes, ...data, ...front], insets: null, warnings,
    plot: { x: scale.from, y: top, width: scale.to - scale.from, height: base - top }
  };
}

const arrow = (x: number, y: number, direction: 1 | -1, size: number, color: string, target: string): SceneNode =>
  path(polyline([[x, y], [x - direction * size, y - size * 0.62], [x - direction * size, y + size * 0.62]], true), { fill: color, target });

function summaryDiamond(
  interval: { value: number; low: number; high: number }, scale: Scale, y: number, half: number, color: string, target: string
): SceneNode[] {
  if (interval.high < scale.min || interval.low > scale.max) {
    const left = interval.high < scale.min;
    return [arrow(left ? scale.from : scale.to, y, left ? -1 : 1, half * 1.1, color, target)];
  }
  const centre = scale.clamp(interval.value);
  // A very precise estimate would be a sliver, so the diamond keeps a minimum width.
  const minimum = half * 0.55;
  return [path(diamond(Math.min(scale.clamp(interval.low), centre - minimum), centre, Math.max(scale.clamp(interval.high), centre + minimum), y, half),
    { fill: color, target })];
}

function intervalMark(
  interval: { value: number; low: number; high: number }, scale: Scale, y: number, size: number, color: string,
  spec: ForestSpec, strokeWidth: number, fontSize: number, target: string
): SceneNode[] {
  const nodes: SceneNode[] = [];
  const arrowSize = fontSize * 0.42;
  const cutLow = interval.low < scale.min * (scale.min > 0 ? 1 - 1e-9 : 1 + 1e-9) - 1e-12;
  const cutHigh = interval.high > scale.max + Math.abs(scale.max) * 1e-9 + 1e-12;
  const a = scale.clamp(interval.low);
  const b = scale.clamp(interval.high);
  // The line stops inside an arrowhead so that the tip stays sharp.
  const from = cutLow ? Math.min(a + arrowSize * 0.6, b) : a;
  const to = cutHigh ? Math.max(b - arrowSize * 0.6, a) : b;
  if (to > from) nodes.push(line(from, y, to, y, { stroke: color, strokeWidth, target }));
  if (cutLow) nodes.push(arrow(scale.from, y, -1, arrowSize, color, target));
  else if (spec.caps && interval.low <= scale.max) nodes.push(line(a, y - fontSize * 0.24, a, y + fontSize * 0.24, { stroke: color, strokeWidth, target }));
  if (cutHigh) nodes.push(arrow(scale.to, y, 1, arrowSize, color, target));
  else if (spec.caps && interval.high >= scale.min) nodes.push(line(b, y - fontSize * 0.24, b, y + fontSize * 0.24, { stroke: color, strokeWidth, target }));
  if (scale.contains(interval.value)) {
    const x = scale.at(interval.value);
    nodes.push(marker(spec.marker, x, y, size, { fill: color, target }));
    // A large square can hide a narrow interval, so the interval shows through it.
    if (size > 5 && b - a < size * 1.15 && b > a) {
      nodes.push(line(Math.max(a, x - size / 2), y, Math.min(b, x + size / 2), y, { stroke: inkOn(color), strokeWidth: strokeWidth * 0.55, target }));
    }
  }
  return nodes;
}

export { estimateCell };
