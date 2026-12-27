const isMac = typeof window !== 'undefined' && window.app?.platform === 'mac';

/** Writes a shortcut the way this computer does: "⌘⇧S" or "Ctrl+Shift+S". */
export function shortcut(key: string, ...modifiers: ('ctrl' | 'shift' | 'alt')[]): string {
  const list = modifiers.length && !modifiers.every((m) => m === 'shift') ? modifiers : ['ctrl' as const, ...modifiers];
  return isMac
    ? [...list.map((m) => ({ ctrl: '⌘', shift: '⇧', alt: '⌥' })[m]), key].join('')
    : [...list.map((m) => ({ ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt' })[m]), key].join('+');
}
