import { join } from 'node:path';
import { utilityProcess, type UtilityProcess } from 'electron';

// Spreadsheets are parsed in a separate process (src/worker), one per open
// workbook, never here: a crafted file that trips a parser bug cannot reach
// the main process, and a parse that hangs is ended on a timeout instead of
// freezing the app. The window holds only a handle, and only rows of plain
// text ever cross back to it.

const OPEN_TIMEOUT_MS = 30000;
const READ_TIMEOUT_MS = 30000;

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface Workbook {
  handle: number;
  owner: number;
  worker: UtilityProcess;
  ready: Promise<void>;
  pending: Map<number, Pending>;
  nextId: number;
  exited: boolean;
}

const workbooks = new Map<number, Workbook>();
let nextHandle = 1;

function failPending(book: Workbook, message: string) {
  for (const { reject, timer } of book.pending.values()) {
    clearTimeout(timer);
    reject(new Error(message));
  }
  book.pending.clear();
}

function release(handle: number) {
  const book = workbooks.get(handle);
  if (!book) return;
  workbooks.delete(handle);
  failPending(book, 'That spreadsheet was closed.');
  if (!book.exited) book.worker.kill();
}

/** A page that reloads loses its handles, so its workbooks go with it. */
export function releaseWorkbooksOf(owner: number) {
  for (const [handle, book] of workbooks) if (book.owner === owner) release(handle);
}

function start(owner: number): Workbook {
  const worker = utilityProcess.fork(join(import.meta.dirname, 'spreadsheet-worker.js'), [], { serviceName: 'Spreadsheet reader' });
  const book: Workbook = {
    handle: nextHandle++, owner, worker, pending: new Map(), nextId: 1, exited: false,
    ready: new Promise((resolve) => { worker.once('spawn', resolve); })
  };
  worker.on('message', (message: { id: number; ok: boolean; result?: unknown; error?: string }) => {
    const request = book.pending.get(message?.id);
    if (!request) return;
    book.pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.ok) request.resolve(message.result);
    else request.reject(new Error(message.error));
  });
  worker.on('exit', () => {
    book.exited = true;
    failPending(book, 'The spreadsheet reader stopped unexpectedly. Please open the file again.');
    workbooks.delete(book.handle);
  });
  workbooks.set(book.handle, book);
  return book;
}

function call<T>(book: Workbook, type: string, payload: object, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (book.exited) {
      reject(new Error('The spreadsheet reader has stopped. Please open the file again.'));
      return;
    }
    const id = book.nextId++;
    const timer = setTimeout(() => {
      book.pending.delete(id);
      reject(new Error('The spreadsheet took too long to read, so it was closed.'));
      release(book.handle);
    }, timeoutMs);
    book.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
    void book.ready.then(() => { if (!book.exited) book.worker.postMessage({ id, type, payload }); });
  });
}

/** One workbook at a time per window; opening another releases the last. */
export async function openWorkbook(owner: number, data: Uint8Array): Promise<{ handle: number; sheets: string[] }> {
  releaseWorkbooksOf(owner);
  const book = start(owner);
  try {
    const { sheets } = await call<{ sheets: string[] }>(book, 'open', { data }, OPEN_TIMEOUT_MS);
    return { handle: book.handle, sheets };
  } catch (error) {
    release(book.handle);
    const message = String((error as Error).message);
    throw new Error(/password|encrypt/i.test(message)
      ? 'This spreadsheet is protected with a password. Save a copy without one and try again.' : message);
  }
}

/** Handles are honoured only for the window that opened them. */
export function readSheet(owner: number, handle: number, sheet: string) {
  const book = workbooks.get(handle);
  if (!book || book.owner !== owner) throw new Error('That spreadsheet is no longer open.');
  return call<{ rows: string[][]; truncated: boolean }>(book, 'read', { sheet }, READ_TIMEOUT_MS);
}

export function closeWorkbook(owner: number, handle: number) {
  if (workbooks.get(handle)?.owner === owner) release(handle);
}
