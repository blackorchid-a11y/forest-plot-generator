import type { Scale } from '@core/axis/scale';
import type { LayoutContext } from '@core/chart/contract';
import { resolveSeries, type Series, seriesTarget } from '@core/chart/series';
import { band, line, marker, path, type Point, polyline, steps } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { DASHES, usesPatterns } from '@core/style';
import type { CurvePoint } from '@core/stats/survival';
import type { SurvivalResult } from './compute';
import type { SurvivalSpec } from './spec';
import { causeLabel, lower } from './wording';

/** One line of the figure: a group, or a group and a kind of event. */
export interface Curve {
  label: string;
  color: string;
  dash: number[];
  target: string;
  /** Path for editing the name in the figure; '' when it is made up of two. */
  edit: string;
  points: CurvePoint[];
  /** What the curve starts from: 1 for survival, 0 for cumulative incidence. */
  first: number;
  /** Where the line stops. */
  end: number;
}

/** From times and probabilities to the page. */
export interface Canvas {
  x: Scale;
  y: Scale;
  /** The number on the vertical axis for a probability. */
  shown: (probability: number) => number;
}

/** Groups that are drawn, in order, with their looks. */
export function shownGroups(result: SurvivalResult, spec: SurvivalSpec, { style }: Pick<LayoutContext, 'style'>): Series[] {
  const all = resolveSeries(result.allGroups, spec.groups, style);
  return result.groups.map((g) => all.find((s) => s.name === g.name)!);
}

/** Kinds of event in the order of the outcomes. */
export function shownCauses(result: SurvivalResult, spec: SurvivalSpec, { style }: Pick<LayoutContext, 'style'>): Series[] {
  if (spec.kind !== 'competing') return [];
  const all = resolveSeries(result.outcomes.map((o) => o.name), spec.causes, style);
  return result.outcomes.map((o) => all.find((s) => s.name === o.name)!);
}

export function curvesOf(result: SurvivalResult, spec: SurvivalSpec, groups: readonly Series[], causes: readonly Series[], { style }: LayoutContext): Curve[] {
  const all = spec.allCauses && spec.kind === 'competing';
  const outcomes = all ? result.outcomes : result.outcomes.slice(0, 1);
  const scale = Math.max(0.8, style.dataWidth);
  return groups.flatMap((g, i) => outcomes.map((outcome, k): Curve => {
    const base = { points: outcome.curves[i]!, first: spec.kind === 'competing' ? 0 : 1, end: result.groups[i]!.end };
    const own = seriesTarget(g.name);
    if (outcomes.length === 1) return { ...base, label: g.label, color: g.color, dash: g.dash, target: own, edit: own };
    const cause = causes[k]!;
    // One group: a colour per kind of event. Several: colour is the group and the pattern the kind of event.
    if (groups.length === 1) {
      const target = causeTarget(cause.name);
      return { ...base, label: causeLabel(cause), color: cause.color, dash: cause.dash, target, edit: target };
    }
    const slot = usesPatterns(style) ? i * outcomes.length + k : k;
    return {
      ...base, label: `${g.label}, ${lower(causeLabel(cause))}`, color: g.color, dash: DASHES[slot % DASHES.length]!.map((d) => d * scale), target: own, edit: ''
    };
  }));
}

export const causeTarget = (name: string): string => `cause:${name}`;

/** Corner points of a curve, or of one side of its interval, from time 0 to the end of the line. */
export function outline(curve: Curve, key: 'value' | 'low' | 'high', { x, y, shown }: Canvas): Point[] {
  let value = curve.first;
  const out: Point[] = [[x.at(0), y.at(shown(value))]];
  for (const p of curve.points) {
    if (p.time > curve.end) break;
    if (Number.isNaN(p[key])) {
      out.push([x.at(p.time), y.at(shown(value))]);
      return out;
    }
    if (p[key] !== value) {
      value = p[key];
      out.push([x.at(p.time), y.at(shown(value))]);
    }
  }
  const end = x.at(curve.end);
  if (end > out.at(-1)![0]) out.push([end, y.at(shown(value))]);
  return out;
}

export function intervalShapes(curve: Curve, how: 'band' | 'lines', canvas: Canvas, { style }: LayoutContext): SceneNode[] {
  const low = steps(outline(curve, 'low', canvas));
  const high = steps(outline(curve, 'high', canvas));
  if (how === 'band') return [path(band(high, low), { fill: curve.color, fillOpacity: 0.16, target: 'survival.interval' })];
  return [low, high].map((side) => path(polyline(side), {
    stroke: curve.color, strokeWidth: Math.max(style.dataWidth * 0.55, 0.4), dash: [1, 1.6], target: 'survival.interval'
  }));
}

export function censorMarks(curve: Curve, shape: 'tick' | 'plus', size: number, { x, y, shown }: Canvas, { style }: LayoutContext): SceneNode[] {
  const out: SceneNode[] = [];
  const look = { stroke: curve.color, strokeWidth: Math.max(style.dataWidth * 0.65, 0.4), target: 'survival.marks' };
  let previous = -Infinity;
  for (const p of curve.points) {
    if (p.time > curve.end) break;
    const px = x.at(p.time);
    // Marks closer than this merge into one on paper.
    if (p.censored === 0 || px - previous < 0.35) continue;
    previous = px;
    const py = y.at(shown(p.value));
    out.push(shape === 'tick' ? line(px, py - size / 2, px, py + size / 2, look) : marker('plus', px, py, size, look));
  }
  return out;
}

/** The highest value the vertical axis has to show. Survival always gets the whole scale. */
export function highestValue(curves: readonly Curve[], spec: SurvivalSpec, shown: (p: number) => number, full: number, withIntervals: boolean): number {
  if (spec.kind === 'survival' && spec.direction === 'survival') return full;
  let highest = 0;
  for (const { points, end } of curves) {
    const n = points[0]?.atRisk ?? 0;
    for (const p of points) {
      if (p.time > end) break;
      highest = Math.max(highest, shown(p.value));
      // The interval of the last few patients would flatten everything else.
      if (withIntervals && p.atRisk >= n * 0.1) {
        for (const v of [p.low, p.high]) if (!Number.isNaN(v)) highest = Math.max(highest, shown(v));
      }
    }
  }
  return highest > 0 ? Math.min(highest * 1.04, full) : full * 0.1;
}
