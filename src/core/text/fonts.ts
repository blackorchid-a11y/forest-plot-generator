import metricsJson from './metrics.json';

// The figure fonts. Each is bundled, so a figure looks the same on every
// machine, and matches the width of a font journals ask for by name.

export type FontFamily = 'arimo' | 'tinos' | 'carlito' | 'sourcesans3';

export interface FontInfo {
  id: FontFamily;
  /** What the user picks. */
  label: string;
  note: string;
  /** Font stack for exported SVG: the named font first, then the bundled one. */
  stack: string;
  generic: 'sans-serif' | 'serif';
}

/** Name the bundled file is registered under in the app and in exports. */
export const cssName = (family: FontFamily): string => `figure-${family}`;

export const FONTS: Record<FontFamily, FontInfo> = {
  arimo: {
    id: 'arimo',
    label: 'Arial',
    note: 'Same widths as Arial and Helvetica. What most journals ask for.',
    stack: 'Arial, Helvetica, Arimo',
    generic: 'sans-serif'
  },
  tinos: {
    id: 'tinos',
    label: 'Times New Roman',
    note: 'Same widths as Times New Roman.',
    stack: "'Times New Roman', Times, Tinos",
    generic: 'serif'
  },
  carlito: {
    id: 'carlito',
    label: 'Calibri',
    note: 'Same widths as Calibri. Matches default Word documents.',
    stack: 'Calibri, Carlito',
    generic: 'sans-serif'
  },
  sourcesans3: {
    id: 'sourcesans3',
    label: 'Source Sans',
    note: 'A clear modern sans for slides and posters.',
    stack: "'Source Sans 3', 'Source Sans Pro'",
    generic: 'sans-serif'
  }
};

export const FONT_FAMILIES = Object.keys(FONTS) as FontFamily[];

export type FontStyleKey = '400' | '700' | '400i' | '700i';

export const styleKey = (bold?: boolean, italic?: boolean): FontStyleKey =>
  `${bold ? '700' : '400'}${italic ? 'i' : ''}` as FontStyleKey;

interface RawStyle {
  ascent: number;
  descent: number;
  capHeight: number;
  xHeight: number;
  widths: Record<string, string>;
}

export interface FontStyleMetrics {
  /** All in thousandths of the font size. */
  ascent: number;
  descent: number;
  capHeight: number;
  xHeight: number;
  widths: Map<string, number>;
}

const cache = new Map<string, FontStyleMetrics>();

export function fontMetrics(family: FontFamily, style: FontStyleKey): FontStyleMetrics {
  const key = `${family}/${style}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const raw = (metricsJson as unknown as Record<string, Record<string, RawStyle>>)[family]?.[style];
  if (!raw) throw new Error(`No metrics for ${key}`);
  const widths = new Map<string, number>();
  for (const [width, chars] of Object.entries(raw.widths)) {
    for (const char of chars) widths.set(char, Number(width));
  }
  const metrics = {
    ascent: raw.ascent,
    descent: raw.descent,
    capHeight: raw.capHeight,
    xHeight: raw.xHeight,
    widths
  };
  cache.set(key, metrics);
  return metrics;
}
