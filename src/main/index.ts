import { readFile, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, type IpcMainInvokeEvent, Menu, nativeTheme, shell } from 'electron';
import type { DataFile, OpenedFile } from '../shared/bridge';
import { addRecent, autosave, discardRecovery, explain, readProjectFile, recentById, recentFiles, recovery, removeRecent, setAsideRecovery, writeSafely } from './files';
import { buildMenu } from './menu';
import { APP_ORIGIN, registerScheme, serveApp } from './pages';
import { makePdf } from './pdf';
import { closeWorkbook, openWorkbook, readSheet, releaseWorkbooksOf } from './workbooks';

const MAX_DATA_BYTES = 100 * 1024 * 1024;
const PROJECT_TYPES = ['.medfig', '.json'];
const WORKBOOK_TYPES = ['.xlsx', '.xls', '.xlsm', '.xlsb', '.ods'];

// Where the project on screen lives. Only this side ever holds paths.
let currentPath: string | null = null;
let lastExport: string | null = null;
let lastFolder: string | null = null;
let doc = { name: '', dirty: false };
let closing = false;
let window: BrowserWindow | null = null;

registerScheme();

// A second launch (such as double-clicking a project) hands over to the
// window already open, so two copies never fight over the recovery file.
if (!app.requestSingleInstanceLock()) app.quit();

const fileFrom = (argv: readonly string[]): string | null =>
  argv.slice(1).findLast((arg) => !arg.startsWith('-') && PROJECT_TYPES.includes(extname(arg).toLowerCase())) ?? null;

let startFile = fileFrom(process.argv);

/** Read, but not yet shown: the file on screen stays the one that is saved until the page could read this one. */
let offered: { path: string; canOverwrite: boolean } | null = null;

async function openFrom(path: string): Promise<OpenedFile> {
  if (!PROJECT_TYPES.includes(extname(path).toLowerCase())) throw new Error(`“${basename(path)}” is not a project file.`);
  const file = await readProjectFile(path);
  offered = { path, canOverwrite: file.canOverwrite };
  return file;
}

function handOver(path: string) {
  if (!window) {
    startFile = path;
    // On a Mac the app can run without a window.
    if (app.isReady()) createWindow();
    return;
  }
  if (window.isMinimized()) window.restore();
  window.focus();
  // The page asks about unsaved changes first, then fetches it.
  startFile = path;
  window.webContents.send('project:waiting', basename(path));
}

app.on('second-instance', (_event, argv) => {
  const path = fileFrom(argv);
  if (path) handOver(path);
  else if (window) {
    if (window.isMinimized()) window.restore();
    window.focus();
  }
});
app.on('open-file', (event, path) => {
  event.preventDefault();
  handOver(path);
});

async function readDataFile(path: string, owner: number): Promise<DataFile> {
  const name = basename(path);
  try {
    if ((await stat(path)).size > MAX_DATA_BYTES) throw new Error('it is larger than 100 MB');
    const bytes = await readFile(path);
    if (WORKBOOK_TYPES.includes(extname(path).toLowerCase())) return { kind: 'workbook', name, ...(await openWorkbook(owner, bytes)) };
    return { kind: 'text', name, text: decodeText(bytes) };
  } catch (error) {
    throw explain(error, `Could not read “${name}”`);
  }
}

/** UTF-8 when it is valid, UTF-16 when marked, else what Excel writes on Windows. */
function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const pathArgument = (value: unknown): string => {
  if (typeof value !== 'string' || !value) throw new Error('That item is not a file.');
  return value;
};

function registerHandlers() {
  // Only the app's own page may call; anything else is refused.
  const handle = (channel: string, run: (event: IpcMainInvokeEvent, ...args: never[]) => unknown) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Not allowed.');
      return run(event, ...(args as never[]));
    });
  };

  handle('app:info', () => ({ version: app.getVersion(), name: app.getName() }));

  // ---------------------------------------------------------------- projects
  handle('project:open', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(window!, {
      title: 'Open project', properties: ['openFile'],
      filters: [{ name: 'Projects', extensions: ['medfig', 'json'] }, { name: 'All files', extensions: ['*'] }]
    });
    return canceled || !filePaths[0] ? null : openFrom(filePaths[0]);
  });
  handle('project:open-recent', async (_e, id: string) => openFrom(await recentById(id)));
  handle('project:open-path', (_e, path: string) => openFrom(pathArgument(path)));
  handle('project:waiting', async () => {
    const path = startFile;
    startFile = null;
    return path ? openFrom(path) : null;
  });
  handle('project:recents', () => recentFiles());
  handle('project:remove-recent', (_e, id: string) => removeRecent(id));
  handle('project:shown', async (_e, canOverwrite: boolean) => {
    if (!offered) return;
    currentPath = offered.canOverwrite && canOverwrite ? offered.path : null;
    await addRecent(offered.path).catch(() => {});
    offered = null;
  });
  handle('project:forget', () => { currentPath = null; });
  handle('project:save', async (_e, { text, suggestedName, saveAs }: { text: string; suggestedName: string; saveAs: boolean }) => {
    let path = saveAs ? null : currentPath;
    if (!path) {
      const { canceled, filePath } = await dialog.showSaveDialog(window!, {
        title: 'Save project', defaultPath: join(currentPath ? join(currentPath, '..') : lastFolder ?? app.getPath('documents'), safeName(suggestedName, 'medfig')),
        filters: [{ name: 'Figure project', extensions: ['medfig'] }]
      });
      if (canceled || !filePath) return null;
      path = extname(filePath).toLowerCase() === '.medfig' ? filePath : `${filePath}.medfig`;
      if (path !== filePath && !(await mayReplace(path))) return null;
    }
    try {
      await writeSafely(path, text);
    } catch (error) {
      throw explain(error, `Could not save “${basename(path)}”`);
    }
    currentPath = path;
    await addRecent(path).catch(() => {});
    return { name: basename(path) };
  });

  // --------------------------------------------------- unsaved work, closing
  ipcMain.on('document:state', (event, state: { name: string; dirty: boolean }) => {
    if (event.sender !== window?.webContents) return;
    doc = { name: String(state.name), dirty: Boolean(state.dirty) };
    window.setTitle(doc.name ? `${doc.dirty ? '• ' : ''}${doc.name} – ${app.getName()}` : app.getName());
    window.setDocumentEdited(doc.dirty);
    if (process.platform === 'darwin') window.setRepresentedFilename(currentPath ?? '');
  });
  handle('document:autosave', (_e, state: { name: string; text: string } | null) => autosave(state));
  handle('document:recovery', () => recovery());
  handle('document:discard-recovery', (_e, id: string) => discardRecovery(id));
  ipcMain.on('document:closing', (event, dirty: boolean) => {
    if (event.sender === window?.webContents) answerClosing?.(Boolean(dirty));
  });
  ipcMain.on('document:close-now', (event) => {
    if (event.sender === window?.webContents) void closeForGood();
  });

  // -------------------------------------------------------------------- data
  handle('data:choose', async (event) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(window!, {
      title: 'Import data', properties: ['openFile'],
      filters: [
        { name: 'Spreadsheets and text', extensions: ['csv', 'tsv', 'txt', ...WORKBOOK_TYPES.map((t) => t.slice(1))] },
        { name: 'All files', extensions: ['*'] }
      ]
    });
    return canceled || !filePaths[0] ? null : readDataFile(filePaths[0], event.sender.id);
  });
  handle('data:open-path', (event, path: string) => readDataFile(pathArgument(path), event.sender.id));
  handle('data:read-sheet', (event, handleId: number, sheet: string) => readSheet(event.sender.id, handleId, sheet));
  handle('data:close', (event, handleId: number) => closeWorkbook(event.sender.id, handleId));

  // ----------------------------------------------------------------- exports
  handle('export:pdf', (_e, page: Parameters<typeof makePdf>[0]) => makePdf(page));
  handle('export:save', async (_e, file: { bytes: Uint8Array; suggestedName: string; extension: string; description: string }) => {
    const extension = file.extension.replace(/[^a-z0-9]/gi, '');
    const folder = lastFolder ?? (currentPath ? join(currentPath, '..') : app.getPath('documents'));
    const { canceled, filePath } = await dialog.showSaveDialog(window!, {
      title: 'Export figure', defaultPath: join(folder, safeName(file.suggestedName, extension)),
      filters: [{ name: file.description, extensions: [extension] }]
    });
    if (canceled || !filePath) return null;
    const path = extname(filePath) ? filePath : `${filePath}.${extension}`;
    if (path !== filePath && !(await mayReplace(path))) return null;
    try {
      await writeSafely(path, file.bytes);
    } catch (error) {
      throw explain(error, `Could not save “${basename(path)}”`);
    }
    lastExport = path;
    lastFolder = join(path, '..');
    return { name: basename(path) };
  });
  handle('export:show', () => { if (lastExport) shell.showItemInFolder(lastExport); });
  handle('export:copy-image', (_e, png: Uint8Array<ArrayBuffer>) =>
    clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]));
  handle('export:copy-text', (_e, text: string) => clipboard.writeText(String(text)));
}

/** Asks what the save dialog could not: it did not know the full name yet. */
async function mayReplace(path: string): Promise<boolean> {
  if (!(await stat(path).then(() => true, () => false))) return true;
  const { response } = await dialog.showMessageBox(window!, {
    type: 'warning', message: `“${basename(path)}” already exists. Replace it?`, buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true
  });
  return response === 0;
}

const safeName = (name: string, extension: string): string => {
   
  const stem = String(name).replace(/\.(medfig|json|csv|xlsx?)$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return `${stem.slice(0, 120) || 'Figure'}.${extension}`;
};

async function closeForGood() {
  await autosave(null).catch(() => {});
  doc = { ...doc, dirty: false };
  closing = true;
  window?.close();
}

function createWindow() {
  window = new BrowserWindow({
    width: 1440, height: 940, minWidth: 900, minHeight: 600, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#161A19' : '#EEF1F0',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false
    }
  });
  const contents = window.webContents;
  // Read now: the id is gone once the window is.
  const { id } = contents;
  window.once('ready-to-show', () => {
    window?.maximize();
    window?.show();
  });
  contents.on('did-start-navigation', (details) => { if (details.isMainFrame && !details.isSameDocument) releaseWorkbooksOf(id); });

  // The window only ever shows the app. A file dropped in the wrong place
  // would otherwise replace it and take unsaved work along.
  contents.on('will-navigate', (event, url) => { if (url !== contents.getURL()) event.preventDefault(); });
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.session.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'clipboard-sanitized-write'));

  // The project is rebuilt from the recovery copy after a crash.
  let crashes: number[] = [];
  contents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    doc = { name: '', dirty: false };
    currentPath = null;
    window?.setTitle(app.getName());
    crashes = [...crashes.filter((t) => Date.now() - t < 60000), Date.now()];
    if (crashes.length > 3) {
      dialog.showErrorBox('The app keeps stopping', 'Your unsaved work is kept and will be offered when you start the app again.');
      closing = true;
      window?.close();
      return;
    }
    void setAsideRecovery().finally(() => { if (!contents.isDestroyed()) contents.reload(); });
  });

  window.on('close', (event) => {
    if (closing) return;
    event.preventDefault();
    void close();
  });
  window.on('closed', () => {
    releaseWorkbooksOf(id);
    window = null;
    closing = false;
  });

  const dev = process.env.ELECTRON_RENDERER_URL;
  void window.loadURL(!app.isPackaged && dev ? dev : `${APP_ORIGIN}/index.html`);
}

let answerClosing: ((dirty: boolean) => void) | null = null;
/** Lets the page take in a cell still being typed before deciding whether anything is unsaved. */
async function close() {
  if (answerClosing || !window) return;
  const { webContents } = window;
  const dirty = webContents.isCrashed() ? doc.dirty : await new Promise<boolean>((resolve) => {
    answerClosing = resolve;
    webContents.send('menu', 'closing');
    // A page that does not answer must not keep the window open.
    setTimeout(() => resolve(doc.dirty), 1500);
  });
  answerClosing = null;
  if (dirty) await askBeforeClosing();
  else await closeForGood();
}

let asking = false;
async function askBeforeClosing() {
  if (asking || !window) return;
  asking = true;
  try {
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', message: `Save changes to “${doc.name || 'Untitled'}”?`, detail: 'Your changes will be lost if you don’t save them.',
      buttons: ['Save', 'Don’t save', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true
    });
    if (response === 0) window.webContents.send('menu', 'save-and-close');
    if (response === 1) await closeForGood();
  } finally {
    asking = false;
  }
}

// Nothing leaves the computer: Chromium would otherwise look for component
// updates and spelling dictionaries on its own.
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
app.on('session-created', (created) => {
  created.setSpellCheckerLanguages([]);
  created.setSpellCheckerEnabled(false);
});

void app.whenReady().then(async () => {
  serveApp();
  registerHandlers();
  Menu.setApplicationMenu(buildMenu());
  // What an earlier run left unsaved is offered until the user answers, whatever is done meanwhile.
  await setAsideRecovery();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
