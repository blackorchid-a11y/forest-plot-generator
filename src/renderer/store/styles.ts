import { create } from 'zustand';
import { readStyle } from '@core/project/format';
import { DEFAULT_STYLE, type FigureStyle } from '@core/style';

// Looks the user has saved, kept on this computer rather than in a project.

export interface SavedStyle {
  id: string;
  name: string;
  style: FigureStyle;
}

interface Stored {
  styles: SavedStyle[];
  /** Used for new figures. */
  preferred: string | null;
}

const KEY = 'figure-styles';

function load(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Stored>;
    const styles = (Array.isArray(raw.styles) ? raw.styles : [])
      .filter((s) => typeof s?.id === 'string' && typeof s.name === 'string')
      .map((s) => ({ id: s.id, name: s.name, style: readStyle(s.style) }));
    return { styles, preferred: styles.some((s) => s.id === raw.preferred) ? raw.preferred! : null };
  } catch {
    return { styles: [], preferred: null };
  }
}

export const useStyles = create<Stored>(() => load());
useStyles.subscribe((state) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Without storage the styles last until the app closes.
  }
});

export const saveStyle = (name: string, style: FigureStyle): void => {
  const id = `s${Date.now().toString(36)}`;
  useStyles.setState((s) => ({ styles: [...s.styles.filter((x) => x.name !== name), { id, name, style }] }));
};
export const deleteStyle = (id: string): void => {
  useStyles.setState((s) => ({ styles: s.styles.filter((x) => x.id !== id), preferred: s.preferred === id ? null : s.preferred }));
};
export const preferStyle = (id: string | null): void => { useStyles.setState({ preferred: id }); };

export const preferredStyle = (): FigureStyle => {
  const { styles, preferred } = useStyles.getState();
  return styles.find((s) => s.id === preferred)?.style ?? DEFAULT_STYLE;
};
