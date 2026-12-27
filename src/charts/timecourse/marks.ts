import type { LayoutContext } from '@core/chart/contract';
import type { Series } from '@core/chart/series';
import { band, circle, line, marker, path, type Point, polyline } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { tint } from '@core/style';
import type { TimeResult } from './compute';
import type { TimeSpec } from './spec';

// The lines, bands, error bars and markers of the groups.

/** Places on the page, in points. */
export interface Places {
  /** Of a group at a time, moved aside so that error bars stand side by side. */
  x: (group: number, time: number) => number;
  y: (value: number) => number;
  /** Whether the axis can show the value at all, which a log axis cannot below 0. */
  shows: (value: number) => boolean;
  cap: (time: number) => number;
  marker: number;
}

/** What is drawn for one group at one time. */
interface Station {
  time: number;
  x: number;
  y: number;
  low: number | null;
  high: number | null;
}

const stations = (result: TimeResult, g: number, at: Places): Station[] => result.cells[g]!.flatMap((c, time): Station[] => {
  if (!c.shown || !at.shows(c.shown.value)) return [];
  return [{ time, x: at.x(g, time), y: at.y(c.shown.value), low: c.shown.low, high: c.shown.high }];
});

/** Thin lines, one for each subject. */
export function subjectLines(result: TimeResult, series: readonly Series[], at: Places, ctx: LayoutContext): SceneNode[] {
  const alone = result.centre === 'none';
  const crowd = Math.max(1, ...result.groups.map((_, g) => result.subjects.filter((s) => s.group === g).length));
  const strokeWidth = ctx.style.dataWidth * (crowd > 60 ? 0.4 : 0.55);
  return result.subjects.flatMap((s): SceneNode[] => {
    const own = series[s.group]!;
    // Without a mean on top, the lines themselves have to show their group.
    const color = alone ? own.color : tint(own.color, 0.5);
    const points = s.values.flatMap((v, t): Point[] => (v === null || !at.shows(v) ? [] : [[at.x(s.group, t), at.y(v)]]));
    const rest = { target: 'time.subjects', opacity: alone ? 0.7 : 0.6 };
    if (points.length === 1) return [circle(...points[0]!, ctx.style.dataWidth * 1.2, { fill: color, ...rest })];
    return points.length ? [path(polyline(points), { stroke: color, strokeWidth, join: 'round', dash: alone && own.dash.length ? own.dash : undefined, ...rest })] : [];
  });
}

export function groupBand(result: TimeResult, g: number, own: Series, at: Places): SceneNode[] {
  const runs: Station[][] = [[]];
  for (const s of stations(result, g, at)) {
    if (s.low === null || s.high === null) runs.push([]); else runs.at(-1)!.push(s);
  }
  return runs.filter((r) => r.length > 1).map((run) => path(
    band(run.map((s) => [s.x, at.y(s.high!)]), run.map((s) => [s.x, at.y(s.low!)])), { fill: own.color, fillOpacity: 0.17, target: 'time.errors' }
  ));
}

export function groupLine(result: TimeResult, g: number, own: Series, at: Places, spec: TimeSpec, ctx: LayoutContext): SceneNode[] {
  const points = stations(result, g, at).map((s): Point => [s.x, s.y]);
  return points.length < 2 ? [] : [path(polyline(points), {
    stroke: own.color, strokeWidth: ctx.style.dataWidth * 1.35 * spec.lineWidth, dash: own.dash.length ? own.dash : undefined, join: 'round', target: `series:${own.name}`
  })];
}

export function groupBars(result: TimeResult, g: number, own: Series, at: Places, spec: TimeSpec, ctx: LayoutContext): SceneNode[] {
  const { dataWidth } = ctx.style;
  const stroke = { stroke: own.color, strokeWidth: dataWidth * Math.min(1, 0.85 * spec.lineWidth), target: 'time.errors' };
  return stations(result, g, at).flatMap(({ time, x, low, high }): SceneNode[] => {
    if (low === null || high === null || Math.abs(at.y(high) - at.y(low)) < 0.05) return [];
    const half = at.cap(time) / 2;
    const caps = [low, high].filter(at.shows).map((v) => line(x - half, at.y(v), x + half, at.y(v), stroke));
    return [line(x, at.y(low), x, at.y(high), stroke), ...caps];
  });
}

export const groupMarkers = (result: TimeResult, g: number, own: Series, at: Places, ctx: LayoutContext): SceneNode[] =>
  stations(result, g, at).map((s) => marker(own.shape, s.x, s.y, at.marker, {
    // A fine white edge keeps touching markers apart.
    fill: own.color, stroke: own.shape === 'plus' || own.shape === 'cross' ? own.color : '#FFFFFF', strokeWidth: ctx.style.dataWidth * 0.4, target: `series:${own.name}`
  }));
