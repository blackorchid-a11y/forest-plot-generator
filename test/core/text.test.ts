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

describe('names spelled in two ways', () => {
  const roles = [{ key: 'group', label: 'Group', kind: 'category' as const, aliases: [] }];
  it('are pointed out once', () => {
    const issues = spellingIssues(tableOf(['group'], [['Placebo'], ['placebo'], ['Drug'], ['placebo'], ['Drug A'], ['Drug B']]), roles);
    expect(issues.map((i) => i.message)).toEqual(['Row 2: “placebo” and “Placebo” count as two different names. If they are the same, use one spelling.']);
  });
});
