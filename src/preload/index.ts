import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AppBridge, MenuCommand } from '../shared/bridge';

// Runs sandboxed, before the page. This is the page's only way out.

/** Electron wraps every error in "Error invoking remote method '…': Error: ". */
const invoke = async (channel: string, ...args: unknown[]) => {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (error) {
    throw new Error(String((error as Error)?.message ?? error).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, ''));
  }
};

const listen = <T>(channel: string) => (handler: (value: T) => void) => {
  const wrapped = (_event: unknown, value: T) => handler(value);
  ipcRenderer.on(channel, wrapped);
  return () => { ipcRenderer.removeListener(channel, wrapped); };
};

const bridge: AppBridge = {
  platform: process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux',
  info: () => invoke('app:info'),

  openProject: () => invoke('project:open'),
  openRecent: (id) => invoke('project:open-recent', id),
  openDropped: (file) => invoke('project:open-path', webUtils.getPathForFile(file)),
  saveProject: (request) => invoke('project:save', request),
  fileShown: (canOverwrite) => invoke('project:shown', canOverwrite),
  forgetFile: () => invoke('project:forget'),
  recentFiles: () => invoke('project:recents'),
  removeRecent: (id) => invoke('project:remove-recent', id),

  setDocument: (state) => ipcRenderer.send('document:state', state),
  autosave: (state) => invoke('document:autosave', state),
  recovery: () => invoke('document:recovery'),
  discardRecovery: (id) => invoke('document:discard-recovery', id),
  closing: (dirty) => ipcRenderer.send('document:closing', dirty),
  closeNow: () => ipcRenderer.send('document:close-now'),

  chooseDataFile: () => invoke('data:choose'),
  readDroppedData: (file) => invoke('data:open-path', webUtils.getPathForFile(file)),
  readSheet: (handle, sheet) => invoke('data:read-sheet', handle, sheet),
  closeWorkbook: (handle) => invoke('data:close', handle),

  makePdf: (page) => invoke('export:pdf', page),
  exportFile: (file) => invoke('export:save', file),
  showExported: () => invoke('export:show'),
  copyImage: (png) => invoke('export:copy-image', png),
  copyText: (text) => invoke('export:copy-text', text),

  onMenu: listen<MenuCommand>('menu'),
  onFileWaiting: listen<string>('project:waiting'),
  waitingFile: () => invoke('project:waiting')
};

contextBridge.exposeInMainWorld('app', bridge);
