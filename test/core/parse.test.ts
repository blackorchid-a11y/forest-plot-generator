import { describe, expect, it } from 'vitest';
import { parseBinary, parseInterval, parseNumber, typedDecimals } from '@core/data/parse';

const value = (raw: string) => parseNumber(raw).value;

describe('numbers as people write them', () => {
  it('never invents a value', () => {
    for (const raw of ['abc', '1.2.3', '12 mg', '1-2', '--3', '1,520', '12,345', '1.234,5', 'p<0.05', '0x10', '1e', '=A1']) {
      expect(parseNumber(raw), raw).toEqual({ value: null, bound: null, bad: true });
    }
  });
  it('treats blanks and the usual words for "missing" as blank, not as errors', () => {
    for (const raw of ['', '  ', 'NA', 'n/a', '–', '.', 'NR', 'missing']) expect(parseNumber(raw), raw).toEqual({ value: null, bound: null, bad: false });
  });
  it('reads plain, signed and scientific numbers', () => {
    expect(value(' 1.50 ')).toBe(1.5);
    expect(value('.5')).toBe(0.5);
    expect(value('−2.4')).toBe(-2.4);
    expect(value('–2.4')).toBe(-2.4);
    expect(value('1e-3')).toBe(0.001);
    expect(value('0')).toBe(0);
  });
  it('reads a comma or a raised dot as a decimal mark when nothing else fits', () => {
    expect(value('1,5')).toBe(1.5);
    expect(value('0,025')).toBe(0.025);
    expect(value(',512')).toBe(0.512);
    expect(value('1·23')).toBe(1.23);
    expect(value('12,3456')).toBe(12.3456);
  });
  it('reads thousands only when they cannot be anything else', () => {
    expect(value('1,234,567')).toBe(1234567);
    expect(value('1,234.5')).toBe(1234.5);
    expect(value('12 345')).toBe(12345);
    expect(value('1\u00A0234')).toBe(1234);
  });
  it('keeps bounds and percentages', () => {
    expect(parseNumber('<0.001')).toEqual({ value: 0.001, bound: '<', bad: false });
    expect(parseNumber('≥ 100').bound).toBe('>');
    expect(value('45%')).toBe(0.45);
  });
  it('knows how many decimals were typed', () => {
    expect(['1.50', '1,5', '3', '12%', '0.250'].map(typedDecimals)).toEqual([2, 1, 0, 0, 3]);
  });
});

describe('an estimate with its interval in one cell', () => {
  it.each([
    ['1.52 (1.20–1.90)', '1.52', '1.20', '1.90'],
    ['0.71 [0.53, 0.96]', '0.71', '0.53', '0.96'],
    ['1,52 (1,20; 1,90)', '1,52', '1,20', '1,90'],
    ['1.2 (95% CI 0.9 to 1.6)', '1.2', '0.9', '1.6'],
    ['1.2 (95% CI: 0.9-1.6)', '1.2', '0.9', '1.6'],
    ['-3.1 (-5.2 to -1.0)', '-3.1', '-5.2', '-1.0'],
    ['−3.1 (−5.2 to −1.0)', '-3.1', '-5.2', '-1.0'],
    ['-3.1 (-5.2, 1.0)', '-3.1', '-5.2', '1.0']
  ])('%s', (raw, estimate, low, high) => expect(parseInterval(raw)).toEqual({ estimate, low, high }));
  it('leaves everything else alone', () => {
    for (const raw of ['1.52', '12 (4)', 'Smith (2010–2012)', '1.52 (1.20)', '(1.2–1.9)']) expect(parseInterval(raw), raw).toBeNull();
  });
});

it('reads yes/no cells and says when a cell is neither', () => {
  expect(['1', 'Yes', 'dead', '1.0', '0', 'censored', 'Alive', '2', ''].map(parseBinary)).toEqual([true, true, true, true, false, false, false, null, null]);
});
