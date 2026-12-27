import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { MAX_COLUMNS, MAX_ROWS } from '@core/data/table';
import { cellText, sheetRows } from '../../src/worker/sheet';

const sheet = (rows: unknown[][]) => XLSX.utils.aoa_to_sheet(rows);

describe('spreadsheets', () => {
  it('are read by a release without the known security holes', () => {
    // 0.18.5 carries CVE-2023-30533 and CVE-2024-22363.
    const [major, minor, patch] = XLSX.version.split('.').map(Number) as [number, number, number];
    expect(major > 0 || minor > 20 || (minor === 20 && patch >= 3)).toBe(true);
  });
  it('give text the way it is shown, without losing hidden digits', () => {
    expect(cellText({ t: 'n', v: 1.5, w: '1.50', z: '0.00' })).toBe('1.50');
    expect(cellText({ t: 'n', v: 1.23456, w: '1.23', z: '0.00' })).toBe('1.23456');
    expect(cellText({ t: 'n', v: 0.1 + 0.2, w: '0.3', z: 'General' })).toBe('0.3');
    expect(cellText({ t: 'n', v: 0.45, w: '45%', z: '0%' })).toBe('0.45');
    expect(cellText({ t: 'b', v: true, w: 'TRUE' })).toBe('TRUE');
    expect(cellText(undefined)).toBe('');
  });
  it('handle sheets with one cell, no cells, or an absurd claimed size', () => {
    expect(sheetRows({ B2: { t: 's', v: 'only' }, '!ref': 'B2' })).toEqual({ rows: [['only']], truncated: false });
    expect(sheetRows({})).toEqual({ rows: [], truncated: false });
    expect(sheetRows({ A1: { t: 's', v: 'x' }, '!ref': 'A1:XFD1048576' })).toEqual({ rows: [['x']], truncated: false });
    const wide = sheetRows({ A1: { t: 's', v: 'x' }, ZZ60000: { t: 's', v: 'y' }, '!ref': 'A1:ZZ60000' });
    expect([wide.truncated, wide.rows.length, wide.rows[0]!.length]).toEqual([true, MAX_ROWS, MAX_COLUMNS]);
  });
  it('keep the rows and columns of the sheet', () => {
    expect(sheetRows(sheet([['Study', 'OR'], ['A', 1.2], ['B', null]])).rows).toEqual([['Study', 'OR'], ['A', '1.2'], ['B', '']]);
  });
});
