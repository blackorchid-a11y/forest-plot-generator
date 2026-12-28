import * as XLSX from 'xlsx';
import { MAX_COLUMNS, MAX_ROWS } from '../core/data/table';

// Sheet contents as text, the way the user sees them but without losing
// digits that the cell's format hides.

export function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'n' && typeof cell.v === 'number') {
    if (cell.z && XLSX.SSF.is_date(String(cell.z))) return cell.w ?? String(cell.v);
    // "1.50" is kept as shown when it is the whole value: the decimals say
    // how precise the number is. Otherwise the full value is used.
    if (cell.w && Number(cell.w) === cell.v) return cell.w.trim();
    return String(Number(cell.v.toPrecision(15)));
  }
  if (cell.t === 'e') return cell.w ?? '';
  return String(cell.w ?? cell.v);
}

export function sheetRows(sheet: XLSX.WorkSheet, read: typeof cellText = cellText): { rows: string[][]; truncated: boolean } {
  // A sheet can claim any size it likes, and often claims a million rows
  // because one was formatted once. Only cells that hold something count.
  const cells: { r: number; c: number; text: string }[] = [];
  let [top, left, bottom, right] = [Infinity, Infinity, -1, -1];
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue;
    const text = read(sheet[key] as XLSX.CellObject);
    if (!text) continue;
    const { r, c } = XLSX.utils.decode_cell(key);
    cells.push({ r, c, text });
    top = Math.min(top, r);
    left = Math.min(left, c);
    bottom = Math.max(bottom, r);
    right = Math.max(right, c);
  }
  if (!cells.length) return { rows: [], truncated: false };
  const height = Math.min(bottom - top + 1, MAX_ROWS);
  const width = Math.min(right - left + 1, MAX_COLUMNS);
  const rows = Array.from({ length: height }, () => new Array<string>(width).fill(''));
  for (const { r, c, text } of cells) if (r - top < height && c - left < width) rows[r - top]![c - left] = text;
  return { rows, truncated: bottom - top + 1 > height || right - left + 1 > width };
}
