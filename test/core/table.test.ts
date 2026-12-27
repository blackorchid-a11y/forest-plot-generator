import { describe, expect, it } from 'vitest';
import { chartFor } from '@charts/registry';
import {
  clearRange, deleteRows, duplicateRows, fillDown, formatRows, insertRows, isEmptyDataset, moveRows, parseClipboard, parseListed, pasteBlock, readRange, typeCell
} from '@core/data/edit';
import type { Dataset, RoleDef } from '@core/data/dataset';
import { buildDataset, looksLikeHeader, matchColumns, parseDelimited, prepareTable, tidy, toDelimited } from '@core/data/table';

const forest = chartFor('forest');
const roles = forest.roles(forest.spec.read({ input: 'estimates' }));
const match = (headers: string[], body: string[][] = []) => matchColumns(headers, body, roles);

describe('reading text tables', () => {
  it('finds the separator', () => {
    expect(parseDelimited('a,b\n1,2').rows).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseDelimited('a;b\n1,5;2,5').rows).toEqual([['a', 'b'], ['1,5', '2,5']]);
    expect(parseDelimited('a\tb\n1,5\t2').rows).toEqual([['a', 'b'], ['1,5', '2']]);
    expect(parseDelimited('\uFEFF"x, y",b\n"1, 2",3').rows).toEqual([['x, y', 'b'], ['1, 2', '3']]);
    expect(parseDelimited('only\none\ncolumn').rows).toEqual([['only'], ['one'], ['column']]);
  });
  it('drops blank edges and evens out the rows', () => {
    expect(tidy([['', '', ''], ['', 'a', 'b', ''], ['', '1'], ['', '', '']])).toEqual([['a', 'b'], ['1', '']]);
  });
  it('tells headings from data', () => {
    expect(looksLikeHeader([['Study', 'OR'], ['A', '1.2']])).toBe(true);
    expect(looksLikeHeader([['A', '1.1'], ['B', '1.2']])).toBe(false);
    expect(looksLikeHeader([['Study', 'Section'], ['A', 'x']], roles)).toBe(true);
    expect(looksLikeHeader([['x', 'y'], ['z', 'w']])).toBe(false);
  });
});

describe('matching columns', () => {
  it('goes by name, whatever the order', () => {
    expect(match(['P value', 'Upper CI', 'OR', 'Lower CI', 'Variable']).roles).toEqual(['p', 'high', 'estimate', 'low', 'label']);
  });
  it.each([
    ['LL', 'UL'], ['ci_lower', 'ci_upper'], ['95% CI lower', '95% CI upper'], ['Lower limit', 'Upper limit'], ['LCI', 'UCI'], ['2.5%', '97.5%'], ['Lower 95%', 'Upper 95%']
  ])('knows %s and %s as the limits', (low, high) => {
    expect(match(['Study', 'HR', low, high]).roles).toEqual(['label', 'estimate', 'low', 'high']);
  });
  it('does not press unrelated columns into service', () => {
    const { roles: found } = match(['Study', 'OR', 'Lower', 'Upper', 'Year', 'Comment'], [['A', '1.2', '1.0', '1.5', '2010', 'x']]);
    expect(found.slice(4)).toEqual([null, null]);
  });
  it('falls back on position without headings, and says so', () => {
    const { roles: found, guessed } = match(['Column 1', 'Column 2', 'Column 3', 'Column 4'], [['A', '1.2', '1.0', '1.5'], ['B', '0.9', '0.7', '1.2']]);
    expect(found).toEqual(['label', 'estimate', 'low', 'high']);
    expect(guessed).toBe(true);
  });
  it('gives a role that several columns can play to all that fit', () => {
    const wide: RoleDef[] = [
      { key: 'id', label: 'Subject', kind: 'text', aliases: ['patient'] },
      { key: 'value', label: 'Group of values', kind: 'number', required: true, multiple: true, aliases: [] }
    ];
    const { roles: found } = matchColumns(['Patient', 'Before', 'Comment', 'After'], [['P1', '4', 'fine', '5'], ['P2', '6', '', '7']], wide);
    expect(found).toEqual(['id', 'value', null, 'value']);
  });
  it('splits an interval written in one column', () => {
    const ready = prepareTable([['Study', 'OR (95% CI)'], ['A', '1.52 (1.20–1.90)'], ['B', '0.80 (0.60–1.10)']], roles, 0);
    expect(ready.split).toHaveLength(1);
    expect(ready.match.roles).toEqual(['label', 'estimate', 'low', 'high']);
    expect(ready.body[0]).toEqual(['A', '1.52', '1.20', '1.90']);
  });
  it('builds a dataset whose cells are exactly the text of the file', () => {
    const { dataset, mapping } = buildDataset('x', ['Study', 'OR'], [['A', 'abc'], ['B', '1.50']], ['label', 'estimate']);
    expect(dataset.rows.map((r) => r.cells[mapping.estimate![0]!])).toEqual(['abc', '1.50']);
  });
  it('writes tables that read back the same', () => {
    const rows = [['a "b"', 'x\ty'], ['1,5', 'line\nbreak'], ['', 'z']];
    expect(parseDelimited(toDelimited(rows)).rows).toEqual(rows);
    expect(parseDelimited(toDelimited(rows, ',')).rows).toEqual(rows);
  });
});

describe('editing the table', () => {
  const make = (rows: string[][]): Dataset => buildDataset('t', rows[0]!.map((_, i) => `C${i + 1}`), rows, []).dataset;
  const cells = (d: Dataset) => readRange(d, { top: 0, bottom: d.rows.length - 1, left: 0, right: d.columns.length - 1 });

  it('pastes a block, growing the table', () => {
    const d = make([['1', '2']]);
    const covered = pasteBlock(d, [['a', 'b'], ['c', 'd']], { top: 1, bottom: 1, left: 1, right: 1 });
    expect(covered).toEqual({ top: 1, bottom: 2, left: 1, right: 2 });
    expect(cells(d)).toEqual([['1', '2', ''], ['', 'a', 'b'], ['', 'c', 'd']]);
  });
  it('fills a larger selection with a smaller block', () => {
    const d = make([['1'], ['2'], ['3'], ['4']]);
    pasteBlock(d, [['x'], ['y']], { top: 0, bottom: 3, left: 0, right: 0 });
    expect(cells(d)).toEqual([['x'], ['y'], ['x'], ['y']]);
  });
  it('splits an interval typed into the estimate', () => {
    const d = make([['', '', '']]);
    const [estimate, low, high] = d.columns.map((c) => c.id) as [string, string, string];
    typeCell(d, 0, 0, '1.52 (1.20–1.90)', { estimate, low, high });
    expect(cells(d)).toEqual([['1.52', '1.20', '1.90']]);
  });
  it('moves rows up and down and reports where they went', () => {
    const d = make([['a'], ['b'], ['c'], ['d']]);
    expect(moveRows(d, 0, 1, 4)).toBe(2);
    expect(cells(d).flat()).toEqual(['c', 'd', 'a', 'b']);
    expect(moveRows(d, 2, 3, 0)).toBe(0);
    expect(cells(d).flat()).toEqual(['a', 'b', 'c', 'd']);
    expect(moveRows(d, 1, 2, 2)).toBe(1);
  });
  it('inserts, duplicates, deletes, fills and clears', () => {
    const d = make([['a', '1'], ['b', '2'], ['c', '3']]);
    insertRows(d, 1, 1);
    expect(cells(d)[1]).toEqual(['', '']);
    deleteRows(d, 1, 1);
    duplicateRows(d, 0, 0);
    expect(cells(d).map((r) => r[0])).toEqual(['a', 'a', 'b', 'c']);
    expect(new Set(d.rows.map((r) => r.id)).size).toBe(4);
    fillDown(d, { top: 0, bottom: 2, left: 1, right: 1 });
    expect(cells(d).map((r) => r[1])).toEqual(['1', '1', '1', '3']);
    clearRange(d, { top: 0, bottom: 9, left: 0, right: 1 });
    expect(d.rows).toHaveLength(0);
    expect(isEmptyDataset(d)).toBe(true);
  });
  it('formats rows without leaving empty formats behind', () => {
    const d = make([['a']]);
    formatRows(d, 0, 0, { bold: true, color: '#112233' });
    formatRows(d, 0, 0, { bold: null, color: null });
    expect(d.rows[0]).not.toHaveProperty('format');
  });
});

describe('the clipboard', () => {
  it('keeps the shape of a block copied from a spreadsheet', () => {
    expect(parseClipboard('\ta\r\n1\t\r\n')).toEqual([['', 'a'], ['1', '']]);
    expect(parseClipboard('"two\nlines"\tb')).toEqual([['two\nlines', 'b']]);
  });
  it('reads a column of decimal commas as one column', () => {
    expect(parseClipboard('1,5\n2,5')).toEqual([['1,5'], ['2,5']]);
    expect(parseClipboard('one sentence, with a comma')).toEqual([['one sentence, with a comma']]);
    expect(parseClipboard('Smith et al., 2010\nJones et al., 2011')).toEqual([['Smith et al., 2010'], ['Jones et al., 2011']]);
    expect(parseListed('Study,OR\nA,1.2')).toEqual([['Study', 'OR'], ['A', '1.2']]);
    expect(parseListed('1,5\n2,5')).toBeNull();
  });
  it('keeps blank edges of a block with quotes', () => {
    expect(parseClipboard('\t\t\n\t"a b"\t1')).toEqual([['', '', ''], ['', 'a b', '1']]);
    expect(parseClipboard('')).toEqual([]);
  });
});
