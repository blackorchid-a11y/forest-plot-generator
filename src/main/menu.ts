import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron';
import type { MenuCommand } from '../shared/bridge';

// The menu bar is hidden on Windows and Linux (Alt shows it) because the app
// has its own buttons. It still carries the keyboard shortcuts, and on macOS
// copy and paste do not work at all without an Edit menu.

export function buildMenu(): Menu {
  const isMac = process.platform === 'darwin';
  const send = (command: MenuCommand) => () => {
    (BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0])?.webContents.send('menu', command);
  };
  const item = (label: string, accelerator: string | undefined, command: MenuCommand): MenuItemConstructorOptions =>
    ({ label, accelerator, click: send(command) });
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    {
      label: 'File',
      submenu: [
        item('New figure…', 'CmdOrCtrl+N', 'new'),
        item('Open…', 'CmdOrCtrl+O', 'open'),
        { type: 'separator' },
        item('Save', 'CmdOrCtrl+S', 'save'),
        item('Save as…', 'CmdOrCtrl+Shift+S', 'save-as'),
        { type: 'separator' },
        item('Import data…', 'CmdOrCtrl+I', 'import'),
        item('Export figure…', 'CmdOrCtrl+E', 'export'),
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'CmdOrCtrl+Z', 'undo'),
        item('Redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y', 'redo'),
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'delete' }, { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        item('Zoom in', 'CmdOrCtrl+Plus', 'zoom-in'),
        item('Zoom out', 'CmdOrCtrl+-', 'zoom-out'),
        item('Fit the figure', 'CmdOrCtrl+0', 'zoom-fit'),
        { type: 'separator' },
        ...(app.isPackaged ? [] : [
          { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }
        ] as MenuItemConstructorOptions[]),
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' },
    { role: 'help', submenu: [item('Keyboard shortcuts', undefined, 'shortcuts'), item('About', undefined, 'about')] }
  ];
  return Menu.buildFromTemplate(template);
}
