import { DEFAULT_NUMBER_FORMAT, type NumberFormat } from './format/numbers';
import type { FontFamily } from './text/fonts';

export type PaletteId = 'clinical' | 'okabe' | 'vivid' | 'blues' | 'grey';

export interface Palette {
  id: PaletteId;
  label: string;
  note: string;
  colors: string[];
}

// The categorical sets keep their order: neighbours were checked for colour-
// blind readers in that order (worst pair ΔE 11.3 for "clinical").
export const PALETTES: Record<PaletteId, Palette> = {
  clinical: {
    id: 'clinical',
    label: 'Clinical',
    note: 'Dark enough for print, safe for colour-blind readers.',
    colors: ['#1B5FA8', '#D1491F', '#0B8A6A', '#8E55B5', '#B87900', '#3D92D6', '#A8325E', '#5B6B7A']
  },
  okabe: {
    id: 'okabe',
    label: 'Okabe–Ito',
    note: 'The colour-blind-safe set many journals recommend.',
    colors: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#000000', '#7F7F7F']
  },
  vivid: {
    id: 'vivid',
    label: 'Vivid',
    note: 'Brighter, for slides and posters.',
    colors: ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#008A17', '#6A4CE2', '#EC4647']
  },
  blues: {
    id: 'blues',
    label: 'Blues',
    note: 'One hue from dark to light, for ordered groups.',
    colors: ['#123F6D', '#1F6FB2', '#5B9FD6', '#9CC5E8', '#C9DFF2', '#0C2A49', '#3D86C6', '#7FB4DF']
  },
  grey: {
    id: 'grey',
    label: 'Greyscale',
    note: 'For journals that charge for colour. Line and marker styles tell groups apart.',
    colors: ['#111111', '#5A5A5A', '#8A8A8A', '#363636', '#737373', '#A0A0A0', '#222222', '#484848']
  }
};

/** Line patterns that tell groups apart without colour, in points. */
export const DASHES: number[][] = [[], [4, 2], [1.2, 1.6], [5, 1.6, 1.2, 1.6], [7, 2.4], [2.4, 1.2]];

export type PanelLetterStyle = 'upper' | 'lower' | 'paren' | 'none';

export interface FigureStyle {
  font: FontFamily;
  /** Size of most text in points; other sizes follow from it. */
  fontSize: number;
  ink: string;
  /** Axis and frame lines, in points. */
  axisWidth: number;
  /** Data lines and error bars, in points. */
  dataWidth: number;
  palette: PaletteId;
  /** Per-slot replacements for palette colours. */
  colors: (string | null)[];
  /** Tell groups apart by line and marker style as well as colour. */
  patterns: boolean;
  tickLength: number;
  numbers: NumberFormat;
  panelLetters: PanelLetterStyle;
  background: 'white' | 'none';
  /** Worked out for a figure of several graphs and never saved: the colour place of each group, so that a name has one colour in all of them. */
  slots?: Map<string, number>;
}

export const DEFAULT_STYLE: FigureStyle = {
  font: 'arimo',
  fontSize: 8,
  ink: '#111111',
  axisWidth: 0.6,
  dataWidth: 1.1,
  palette: 'clinical',
  colors: [],
  patterns: false,
  tickLength: 3,
  numbers: DEFAULT_NUMBER_FORMAT,
  panelLetters: 'upper',
  background: 'white'
};

export const seriesColor = (style: FigureStyle, index: number): string => {
  const { colors } = PALETTES[style.palette];
  const slot = ((index % colors.length) + colors.length) % colors.length;
  return style.colors[slot] ?? colors[slot]!;
};

/** Whether groups need line and marker styles to be told apart. */
export const usesPatterns = (style: FigureStyle): boolean => style.patterns || style.palette === 'grey';

export const seriesDash = (style: FigureStyle, index: number): number[] =>
  usesPatterns(style) ? DASHES[index % DASHES.length]!.map((d) => d * Math.max(0.8, style.dataWidth)) : [];

/** Text sizes used across all charts, so that every figure shares one rhythm. */
export const textSizes = (style: FigureStyle) => ({
  body: style.fontSize,
  /** Tick labels, notes, risk tables. */
  small: Math.max(style.fontSize * 0.9, Math.min(style.fontSize, 6)),
  title: style.fontSize * 1.125,
  letter: style.fontSize * 1.45
});

export type TextSizes = ReturnType<typeof textSizes>;

const channel = (hex: string, at: number): number => {
  const v = parseInt(hex.slice(at, at + 2), 16) / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

export const normaliseHex = (value: string): string | null => {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const digits = match[1]!;
  return `#${(digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits).toUpperCase()}`;
};

export const luminance = (hex: string): number =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);

export const contrast = (a: string, b: string): number => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

/** Mixes a colour towards white; amount 0 leaves it, 1 gives white. */
export const tint = (hex: string, amount: number): string => {
  const mix = (at: number) => {
    const v = parseInt(hex.slice(at, at + 2), 16);
    return Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0');
  };
  return `#${mix(1)}${mix(3)}${mix(5)}`.toUpperCase();
};

/** Black or white, whichever is readable on the given fill. */
export const inkOn = (fill: string): string => (contrast(fill, '#FFFFFF') >= 4.2 ? '#FFFFFF' : '#111111');
