import { measureText, truncateText, wrapText } from '@core/text/measure';
import { describe, expect, it } from 'vitest';
import { spellingIssues } from '@core/data/spelling';
import { parseRich, plainText } from '@core/text/rich';
import { tableOf } from '../support/figures';

describe('markup in labels', () => {
  it('reads italic, bold and raised text', () => {
    expect(parseRich('*P* and **bold**, m^2^')).toEqual([
      { text: 'P', italic: true }, { text: ' and ' }, { text: 'bold', bold: true }, { text: ', m' }, { text: '2', script: 'super' }
    ]);
  });
  it('shows what is not markup as typed, and what follows a backslash', () => {
    expect(plainText('5*3 and 2 * 4')).toBe('5*3 and 2 * 4');
    expect(plainText('\\* P < 0.05; \\*\\* P < 0.01; \\*\\*\\* P < 0.001')).toBe('* P < 0.05; ** P < 0.01; *** P < 0.001');
    expect(plainText('C:\\folder')).toBe('C:\\folder');
  });
});

describe('wrapping', () => {
  const style = { family: 'arimo' as const, size: 8 };
  it('goes on with bold and italic in the next line', () => {
    const text = 'Change in **systolic and diastolic blood pressure** by *P* value^a^, 5*3';
    const lines = wrapText(text, style, 60);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.map(plainText).join(' ')).toBe(plainText(text));
    for (const line of lines) expect(plainText(line)).not.toMatch(/\*(?!3)/);
    expect(lines.flatMap(parseRich).filter((r) => r.bold).map((r) => r.text).join(' ')).toBe('systolic and diastolic blood pressure');
    for (const line of lines) expect(measureText(line, style)).toBeLessThanOrEqual(60);
  });
  it('does not divide an emoji, or leave signs of markup when shortening', () => {
    const family = '👨‍👩‍👧';
    expect(wrapText(family.repeat(4), style, 30).join('')).toBe(family.repeat(4));
    for (const line of wrapText(family.repeat(4), style, 30)) expect(line.length % family.length).toBe(0);
    expect(plainText(truncateText('**A long bold name** of a group', style, 40))).toMatch(/^A long[^*]*…$/);
  });
});

describe('names spelled in two ways', () => {
  const roles = [{ key: 'group', label: 'Group', kind: 'category' as const, aliases: [] }];
  it('are pointed out once', () => {
    const issues = spellingIssues(tableOf(['group'], [['Placebo'], ['placebo'], ['Drug'], ['placebo'], ['Drug A'], ['Drug B']]), roles);
    expect(issues.map((i) => i.message)).toEqual(['Row 2: “placebo” and “Placebo” count as two different names. If they are the same, use one spelling.']);
  });
});
