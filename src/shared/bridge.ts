// What the window may ask of the main process. The window itself has no file
// or system access: it never sees a path it could use, only what the user
// picked in a dialog.

export interface OpenedFile {
  /** File name without folder. */
  name: string;
  text: string;
  /** False when saving must ask for a new name (converted or read-only). */
  canOverwrite: boolean;
}

export interface RecentFile {
  id: string;
  name: string;
  folder: string;
  openedAt: number;
}

export interface Recovery {
  name: string;
  text: string;
  savedAt: number;
  /** To discard this copy. */
  id: string;
}

export type DataFile =
  | { kind: 'text'; name: string; text: string }
  | { kind: 'workbook'; name: string; handle: number; sheets: string[] };

export interface SheetRows {
  rows: string[][];
  truncated: boolean;
}

export type MenuCommand =
  | 'new' | 'open' | 'save' | 'save-as' | 'import' | 'export' | 'undo' | 'redo' | 'zoom-in' | 'zoom-out' | 'zoom-fit' | 'shortcuts' | 'about'
  | 'save-and-close' | 'closing';

export interface AppBridge {
  platform: 'mac' | 'windows' | 'linux';
  info: () => Promise<{ version: string; name: string }>;

  openProject: () => Promise<OpenedFile | null>;
  openRecent: (id: string) => Promise<OpenedFile>;
  openDropped: (file: File) => Promise<OpenedFile>;
  /** Null when the user cancels. */
  saveProject: (request: { text: string; suggestedName: string; saveAs: boolean }) => Promise<{ name: string } | null>;
  /** The file just opened could be read and is on screen now; until then saving still goes to the one before. */
  fileShown: (canOverwrite: boolean) => Promise<void>;
  /** The project on screen no longer belongs to the last file. */
  forgetFile: () => Promise<void>;
  recentFiles: () => Promise<RecentFile[]>;
  removeRecent: (id: string) => Promise<void>;

  /** Keeps the window title and the "unsaved changes" question right. */
  setDocument: (state: { name: string; dirty: boolean }) => void;
  autosave: (state: { name: string; text: string } | null) => Promise<void>;
  /** Work an earlier run left unsaved, until discarded. */
  recovery: () => Promise<Recovery | null>;
  discardRecovery: (id: string) => Promise<void>;
  /** The answer to the command "closing". */
  closing: (dirty: boolean) => void;
  /** After "save" was chosen in the closing question. */
  closeNow: () => void;

  chooseDataFile: () => Promise<DataFile | null>;
  readDroppedData: (file: File) => Promise<DataFile>;
  readSheet: (handle: number, sheet: string) => Promise<SheetRows>;
  closeWorkbook: (handle: number) => Promise<void>;

  makePdf: (page: { svg: string; fontCss: string; title: string; widthPt: number; heightPt: number }) => Promise<Uint8Array>;
  /** Asks where to save. Null when the user cancels. */
  exportFile: (file: { bytes: Uint8Array; suggestedName: string; extension: string; description: string }) => Promise<{ name: string } | null>;
  showExported: () => Promise<void>;
  copyImage: (png: Uint8Array) => Promise<void>;
  copyText: (text: string) => Promise<void>;

  onMenu: (handler: (command: MenuCommand) => void) => () => void;
  /** The user opened a project from the desktop; waitingFile() fetches it. */
  onFileWaiting: (handler: (name: string) => void) => () => void;
  waitingFile: () => Promise<OpenedFile | null>;
}
