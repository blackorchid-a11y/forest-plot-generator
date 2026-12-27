import { expect } from 'vitest';

/** Relative agreement with a reference value (absolute close to zero). */
export function expectClose(actual: number | null | undefined, expected: number, tolerance = 1e-6, label = ''): void {
  if (actual === null || actual === undefined || Number.isNaN(actual)) {
    expect.fail(`${label}: got ${actual}, expected ${expected}`);
  }
  if (!Number.isFinite(expected)) {
    expect(actual, label).toBe(expected);
    return;
  }
  const error = Math.abs(actual - expected) / Math.max(Math.abs(expected), 1e-12);
  const absolute = Math.abs(actual - expected);
  if (error > tolerance && absolute > tolerance * 1e-3) {
    expect.fail(`${label}: got ${actual}, expected ${expected} (relative error ${error.toExponential(2)})`);
  }
}
