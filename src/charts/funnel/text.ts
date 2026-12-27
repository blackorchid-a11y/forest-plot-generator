import { formatEstimate, formatFixed, formatPLabel, type NumberFormat } from '@core/format/numbers';
import { measureShort } from '@core/meta/studies';
import type { Pooled } from '@core/stats/meta';
import type { FunnelResult, UsedTest } from './compute';
import type { FunnelSpec } from './spec';

export const TEST_NAMES: Record<UsedTest, string> = {
  egger: 'Egger’s test',
  mixed: 'Egger’s test (random effects)',
  begg: 'Begg’s rank test',
  harbord: 'Harbord’s test',
  peters: 'Peters’ test'
};

/** An estimate with its interval, back on the scale it is read on. */
export function estimateText(result: Pick<FunnelResult, 'ratio' | 'decimals'>, x: { y: number; low: number; high: number }, format: NumberFormat): string {
  const f = result.ratio ? Math.exp : (v: number) => v;
  return formatEstimate(f(x.y), f(x.low), f(x.high), { decimals: result.decimals }, format);
}

/** The results the user wants written in the figure. */
export function statLines(result: FunnelResult, spec: FunnelSpec, format: NumberFormat): string[] {
  const lines: string[] = [];
  const percent = Math.round(spec.level * 100);
  const summary = (name: string, p: Pooled) => `${name} ${measureShort(spec)} ${estimateText(result, p, format)}`;
  if (spec.showEstimate && result.pooled) {
    lines.push(summary('Pooled', result.pooled));
    if (result.fill?.k0) lines.push(summary('Adjusted', result.fill.adjusted));
    lines[0] = lines[0]!.replace(/ \(/, ` (${percent}% CI `);
  }
  if (spec.showTest && result.test) {
    const { test } = result;
    const p = formatPLabel(test.kind === 'rank' ? test.p : test.result.p, format);
    lines.push(`${TEST_NAMES[test.key]}: ${test.kind === 'rank' ? `τ = ${formatFixed(test.tau, 2, format)}, ` : ''}${p}`);
  }
  return lines;
}

/** "3 studies filled in on the left". */
export const fillText = (result: FunnelResult): string => {
  const fill = result.fill!;
  return fill.k0 ? `${fill.k0} ${fill.k0 === 1 ? 'study was' : 'studies were'} filled in on the ${fill.side}` : `no studies were missing on the ${fill.side}`;
};
