import type { Panel } from '../chart/contract';
import { isObject } from '../spec';

/** What a forest and a funnel plot of the same studies have in common. */
const SHARED = ['input', 'logged', 'measure', 'measureLabel', 'level', 'typedLevel', 'arm1', 'arm2', 'method', 'hartungKnapp', 'decimals'] as const;

/**
 * Settings to take over when one graph of studies is made from another. They
 * are as unchecked as any saved settings: the new graph's own reader decides.
 */
export function adoptStudies(from: Panel): Record<string, unknown> {
  if ((from.type !== 'forest' && from.type !== 'funnel') || !isObject(from.spec)) return {};
  const { spec } = from;
  return Object.fromEntries(SHARED.filter((key) => key in spec).map((key) => [key, spec[key]]));
}
