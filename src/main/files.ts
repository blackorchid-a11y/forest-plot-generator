import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { app } from 'electron';
import type { OpenedFile, RecentFile, Recovery } from '../shared/bridge';

const MAX_PROJECT_BYTES = 200 * 1024 * 1024;
const MAX_RECENT = 12;

/** Writes to a neighbour first, so a crash or full disk cannot leave half a file. */
export async function writeSafely(path: string, data: string | Uint8Array) {
  const temporary = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  try {
    const file = await open(temporary, 'w');
    try {
      await file.writeFile(data);
      // On the disk before it takes the place of the old one, or a power cut could leave neither.
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } catch (error) {
    // Some network and synced folders refuse the rename; write in place then. The neighbour goes only once that worked.
    if (['EPERM', 'EBUSY', 'EXDEV', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) await writeFile(path, data);
    await rm(temporary, { force: true }).catch(() => {});
    if (!['EPERM', 'EBUSY', 'EXDEV', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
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

const LEFT = /^recovery-(\d+)\.json$/;
const MAX_LEFT = 5;

async function leftBehind(): Promise<string[]> {
  const names = await readdir(app.getPath('userData')).catch(() => []);
  return names.filter((n) => LEFT.test(n)).sort((a, b) => Number(LEFT.exec(b)![1]) - Number(LEFT.exec(a)![1]));
}

/** Moves the copy of a run that ended badly out of the way of this one. */
export async function setAsideRecovery(): Promise<void> {
  await writing.catch(() => {});
  await rename(recoveryPath(), join(app.getPath('userData'), `recovery-${Date.now()}.json`)).catch(() => {});
  for (const old of (await leftBehind()).slice(MAX_LEFT)) await rm(join(app.getPath('userData'), old), { force: true }).catch(() => {});
}

/** The newest unsaved work the user has not answered about yet. */
export async function recovery(): Promise<Recovery | null> {
  for (const id of await leftBehind()) {
    try {
      const raw = JSON.parse(await readFile(join(app.getPath('userData'), id), 'utf8')) as Recovery;
      if (typeof raw.text === 'string' && typeof raw.name === 'string' && typeof raw.savedAt === 'number') return { ...raw, id };
    } catch {
      // Half a file: nothing to offer.
    }
  }
  return null;
}

export async function discardRecovery(id: string): Promise<void> {
  if (LEFT.test(id)) await rm(join(app.getPath('userData'), id), { force: true });
}
