import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { axisOptions, linearTicks, logTicks, makeScale, resolveDomain, tickLabels } from '@core/axis/scale';
import { DEFAULT_NUMBER_FORMAT, formatCount, formatEstimate, formatFixed, formatInterval, formatPLabel, formatPlain, formatPValue } from '@core/format/numbers';
import { measureText, wrapText } from '@core/text/measure';
import { parseRich, plainText } from '@core/text/rich';

const comma = { ...DEFAULT_NUMBER_FORMAT, decimalMark: ',' as const };

describe('writing numbers', () => {
  it('uses a true minus sign and no negative zero', () => {
    expect(formatFixed(-1.239, 2)).toBe('−1.24');
    expect(formatFixed(-0.001, 2)).toBe('0.00');
    expect(formatFixed(1.5, 1, comma)).toBe('1,5');
    expect(formatPlain(0.1 + 0.2)).toBe('0.3');
    expect(formatPlain(-10)).toBe('−10');
    expect(formatCount(12345)).toBe('12\u2009345');
    expect(formatCount(1234)).toBe('1234');
  });
  it('writes intervals that cannot be misread', () => {
    expect(formatInterval(1.2, 1.9, { decimals: 1, brackets: 'none' })).toBe('1.2–1.9');
    // A dash between negative numbers would read as another minus sign.
    expect(formatInterval(-5.2, -1, { decimals: 1 })).toBe('(−5.2 to −1.0)');
    expect(formatEstimate(1.52, 1.2, 1.9, { decimals: 2 })).toBe('1.52 (1.20–1.90)');
  });
  it('writes P values as journals do', () => {
    expect([0.0000001, 0.0009, 0.001, 0.032, 0.0495, 0.0504, 0.1234, 0.5, 0.996].map((p) => formatPValue(p)))
      .toEqual(['<0.001', '<0.001', '0.001', '0.032', expect.any(String), '0.050', '0.12', '0.50', '>0.99']);
    expect(formatPLabel(0.0001)).toBe('*P* < 0.001');
    expect(formatPValue(0.032, { ...DEFAULT_NUMBER_FORMAT, leadingZeroP: false })).toBe('.032');
    expect(formatPValue(NaN)).toBe('');
  });
});

describe('axes', () => {
  it('places round ticks without float drift', () => {
    expect(linearTicks(0, 1, 0.2)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    const ticks = logTicks(0.2, 5, 5, 1);
    expect(ticks).toContain(1);
    expect(new Set(ticks).size).toBe(ticks.length);
  });
  it('labels every tick with its real value', () => {
    const domain = resolveDomain({ options: axisOptions(), values: [0.94, 1.08], reference: 1 });
    const labels = tickLabels(domain);
    expect(new Set(labels).size).toBe(labels.length);
    labels.forEach((label, i) => expect(Number(label.replace('−', '-'))).toBeCloseTo(domain.ticks[i]!, 9));
  });
  it('always covers the data and the reference value, on both scales', async () => {
    const positive = fc.double({ min: 1e-4, max: 1e5, noNaN: true });
    await fc.assert(fc.property(fc.array(positive, { minLength: 1, maxLength: 20 }), fc.constantFrom('linear' as const, 'log' as const), (values, scale) => {
      const domain = resolveDomain({ options: axisOptions({ scale }), values, reference: 1 });
      expect(domain.min).toBeLessThanOrEqual(Math.min(1, ...values));
      expect(domain.max).toBeGreaterThanOrEqual(Math.max(1, ...values));
      expect(domain.ticks.length).toBeGreaterThanOrEqual(2);
      expect(domain.ticks.length).toBeLessThanOrEqual(14);
      for (const t of domain.ticks) expect(makeScale(domain, 0, 1).at(t)).toSatisfy((x: number) => x > -1e-6 && x < 1 + 1e-6);
    }), { numRuns: 400 });
  });
  it('survives limits that make no sense', () => {
    for (const options of [{ min: 5, max: 1 }, { min: 0, max: 0 }, { scale: 'log' as const, min: -1, max: 10 }, { ticks: [1e12, NaN] }]) {
      const domain = resolveDomain({ options: axisOptions(options), values: [0.5, 2] });
      expect(domain.min).toBeLessThan(domain.max);
      expect(domain.ticks.every(Number.isFinite)).toBe(true);
    }
    expect(resolveDomain({ options: axisOptions(), values: [] }).ticks.length).toBeGreaterThan(1);
    expect(resolveDomain({ options: axisOptions(), values: [3, 3] }).max).toBeGreaterThan(3);
    expect(resolveDomain({ options: axisOptions({ scale: 'log', ticks: [0.1, 1, 10] }), values: [0.5, 2] }).ticks).toEqual([0.1, 1, 10]);
  });
  it('maps values to positions and back', () => {
    const scale = makeScale(resolveDomain({ options: axisOptions({ scale: 'log', min: 0.1, max: 10 }), values: [1] }), 0, 100);
    expect(scale.at(1)).toBeCloseTo(50, 9);
    expect(scale.invert(scale.at(2.5))).toBeCloseTo(2.5, 9);
  });
});

describe('text', () => {
  it('reads light markup and leaves lone marks alone', () => {
    expect(plainText('*P* = 0.05, I^2^, CO~2~, **bold**')).toBe('P = 0.05, I2, CO2, bold');
    expect(plainText('5 * 3, ~10, 2^3')).toBe('5 * 3, ~10, 2^3');
    expect(parseRich('*n*/N')[0]).toMatchObject({ text: 'n', italic: true });
  });
  it('wraps to the width it is given', () => {
    const style = { family: 'arimo' as const, size: 8 };
    const text = 'Mean difference in systolic blood pressure after twelve months of treatment, mmHg';
    for (const width of [40, 80, 160]) {
      const lines = wrapText(text, style, width);
      expect(lines.join(' ')).toBe(text);
      for (const line of lines) if (line.includes(' ')) expect(measureText(line, style)).toBeLessThanOrEqual(width + 0.01);
    }
  });
});
