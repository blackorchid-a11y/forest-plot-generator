import type { LineFit } from '@core/stats/linear';
import { fitLoess, type LoessFit } from '@core/stats/loess';
import { type ComparisonLine, type DemingFit, fitDeming, fitPassingBablok, type PassingBablokFit } from '@core/stats/methodComparison';
import { type CurveFit, fitPolynomial } from '@core/stats/regression';
import type { Interval } from '@core/stats/summary';
import type { FitShape, ScatterSpec } from './spec';

export interface CurvePoint {
  y: number;
  confidence: Interval | null;
  prediction: Interval | null;
}

/** One fitted line, whatever its kind, on the scales it was fitted on. */
export interface Curve {
  shape: FitShape;
  at: (x: number, level: number) => CurvePoint;
  polynomial?: CurveFit;
  loess?: LoessFit;
  deming?: DemingFit;
  passing?: PassingBablokFit;
}

export const DEGREES: Partial<Record<FitShape, number>> = { linear: 1, quadratic: 2, cubic: 3 };

/** The two method-comparison lines, which share their description. */
export const comparisonOf = (curve: Curve): ComparisonLine | undefined => curve.deming ?? curve.passing;

type Options = Pick<ScatterSpec, 'span' | 'loessDegree' | 'errorRatio' | 'level'>;

const same = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const recent: { key: string; x: readonly number[]; y: readonly number[]; curve: Curve | null }[] = [];

/** Fits a line. The slow ones are remembered, so that changing a colour does not fit them again. */
export function fitCurve(x: readonly number[], y: readonly number[], weights: readonly number[] | undefined, shape: FitShape, options: Options): Curve | null {
  const degree = DEGREES[shape];
  if (degree) {
    const polynomial = fitPolynomial(x, y, degree, { weights, level: options.level });
    return polynomial && { shape, polynomial, at: polynomial.at };
  }
  const key = JSON.stringify([shape, shape === 'loess' ? [options.span, options.loessDegree] : [options.errorRatio, options.level]]);
  const known = recent.find((r) => r.key === key && same(r.x, x) && same(r.y, y));
  if (known) return known.curve;
  const curve = slowCurve(x, y, shape, options);
  recent.unshift({ key, x, y, curve });
  recent.length = Math.min(recent.length, 24);
  return curve;
}

function slowCurve(x: readonly number[], y: readonly number[], shape: FitShape, { span, loessDegree, errorRatio, level }: Options): Curve | null {
  if (shape === 'loess') {
    const loess = fitLoess(x, y, { span, degree: loessDegree });
    return loess && { shape, loess, at: withLevel(loess.at) };
  }
  if (shape === 'deming') {
    const deming = fitDeming(x, y, errorRatio, level);
    return deming && { shape, deming, at: (v) => ({ y: deming.intercept + deming.slope * v, confidence: deming.confidence(v), prediction: null }) };
  }
  const passing = fitPassingBablok(x, y, level);
  return passing && { shape, passing, at: (v) => ({ y: passing.intercept + passing.slope * v, confidence: null, prediction: null }) };
}

const withLevel = (at: LineFit['at']): Curve['at'] => (x, level) => at(x, level);
