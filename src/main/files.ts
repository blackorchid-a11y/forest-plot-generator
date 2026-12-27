import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { app } from 'electron';
import type { OpenedFile, RecentFile, Recovery } from '../shared/bridge';

const MAX_PROJECT_BYTES = 200 * 1024 * 1024;
const MAX_RECENT = 12;

/** Writes to a neighbour first, so a crash or full disk cannot leave half a file. */
export async function writeSafely(path: string, data: string | Uint8Array) {
  const temporary = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  try {
    await writeFile(temporary, data);
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    // Some network and synced folders refuse the rename; write in place then.
    if (['EPERM', 'EBUSY', 'EXDEV', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) await writeFile(path, data);
    else throw error;
  }
}

export const explain = (error: unknown, doing: string): Error => {
  const { code, message } = error as NodeJS.ErrnoException;
  const why: Record<string, string> = {
    ENOENT: 'the file is no longer there', EACCES: 'you do not have permission', EPERM: 'you do not have permission or the file is in use',
    ENOSPC: 'the disk is full', EBUSY: 'the file is open in another program', EROFS: 'the folder is read-only', EISDIR: 'it is a folder'
  };
  return new Error(`${doing}: ${code && why[code] ? why[code] : message}.`);
};

export async function readProjectFile(path: string): Promise<OpenedFile> {
  try {
    const { size } = await stat(path);
    if (size > MAX_PROJECT_BYTES) throw new Error('it is too large to be a project');
    return { name: basename(path), text: await readFile(path, 'utf8'), canOverwrite: extname(path).toLowerCase() === '.medfig' };
  } catch (error) {
    throw explain(error, `Could not open “${basename(path)}”`);
  }
}

// ------------------------------------------------------------------- recents

interface StoredRecent {
  id: string;
  path: string;
  openedAt: number;
}

const recentPath = () => join(app.getPath('userData'), 'recent.json');

async function storedRecents(): Promise<StoredRecent[]> {
  try {
    const raw: unknown = JSON.parse(await readFile(recentPath(), 'utf8'));
    return Array.isArray(raw) ? raw.filter((r): r is StoredRecent =>
      typeof r?.id === 'string' && typeof r.path === 'string' && typeof r.openedAt === 'number') : [];
  } catch {
    return [];
  }
}

const storeRecents = async (list: StoredRecent[]) => {
  await mkdir(app.getPath('userData'), { recursive: true });
  await writeSafely(recentPath(), JSON.stringify(list.slice(0, MAX_RECENT)));
};

export async function addRecent(path: string) {
  const list = await storedRecents();
  const known = list.find((r) => r.path === path);
  await storeRecents([{ id: known?.id ?? randomUUID(), path, openedAt: Date.now() }, ...list.filter((r) => r.path !== path)]);
  app.addRecentDocument(path);
}

export async function removeRecent(id: string) {
  await storeRecents((await storedRecents()).filter((r) => r.id !== id));
}

export const recentFiles = async (): Promise<RecentFile[]> =>
  (await storedRecents()).map(({ id, path, openedAt }) => ({ id, openedAt, name: basename(path), folder: dirname(path) }));

export async function recentById(id: string): Promise<string> {
  const found = (await storedRecents()).find((r) => r.id === id);
  if (!found) throw new Error('That file is no longer in the list.');
  return found.path;
}

// ------------------------------------------------------------------ recovery

const recoveryPath = () => join(app.getPath('userData'), 'recovery.json');
let writing: Promise<void> = Promise.resolve();

/** Keeps the unsaved project, or removes the copy when there is nothing to keep. */
export function autosave(state: { name: string; text: string } | null): Promise<void> {
  // One at a time, so that an old write cannot land after a newer one.
  writing = writing.catch(() => {}).then(async () => {
    if (!state) {
      await rm(recoveryPath(), { force: true });
      return;
    }
    await mkdir(app.getPath('userData'), { recursive: true });
    await writeSafely(recoveryPath(), JSON.stringify({ ...state, savedAt: Date.now() }));
  });
  return writing;
}

export async function recovery(): Promise<Recovery | null> {
  try {
    const raw = JSON.parse(await readFile(recoveryPath(), 'utf8')) as Recovery;
    return typeof raw.text === 'string' && typeof raw.name === 'string' && typeof raw.savedAt === 'number' ? raw : null;
  } catch {
    return null;
  }
}
