import * as XLSX from 'xlsx';
import { cellText, sheetRows } from './sheet';

// Reads one spreadsheet in a process of its own. A spreadsheet is untrusted
// input: a parser bug set off by a crafted file stays in a process that holds
// nothing but that file, and the main process ends it if it takes too long.
//
// Protocol: { id, type, payload } in, { id, ok, result | error } out.

let workbook: XLSX.WorkBook | null = null;

const handlers: Record<string, (payload: Record<string, unknown>) => unknown> = {
  open: ({ data }) => {
    workbook = XLSX.read(data, { type: 'array', cellNF: true, cellHTML: false, cellFormula: false });
    // Chart sheets have a name but no cells.
    return { sheets: workbook.SheetNames.filter((name) => Object.hasOwn(workbook!.Sheets, name)) };
  },
  read: ({ sheet }) => {
    if (!workbook) throw new Error('No spreadsheet is open.');
    if (typeof sheet !== 'string' || !Object.hasOwn(workbook.Sheets, sheet)) throw new Error(`Sheet “${String(sheet)}” is not in this file.`);
    return sheetRows(workbook.Sheets[sheet]!, cellText);
  }
};

process.parentPort.on('message', ({ data: message }: { data: { id: number; type: string; payload?: Record<string, unknown> } }) => {
  const { id, type, payload } = message;
  try {
    if (!Object.hasOwn(handlers, type)) throw new Error(`Unknown request “${type}”.`);
    process.parentPort.postMessage({ id, ok: true, result: handlers[type]!(payload ?? {}) });
  } catch (error) {
    process.parentPort.postMessage({ id, ok: false, error: String((error as Error)?.message ?? error) });
  }
});
