import { type FontFamily, fontMetrics, styleKey } from './fonts';
import { parseRich, type Run } from './rich';

// Text measurement from the bundled fonts' own width tables. It needs no
// browser, so the same layout code runs in the app, in exports and in tests.

export interface TextStyle {
  family: FontFamily;
  /** Points. */
  size: number;
  bold?: boolean;
  italic?: boolean;
}

/** Superscripts and subscripts are set at this fraction of the text size. */
export const SCRIPT_SCALE = 0.68;

const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Extended_Pictographic}/u;
const COMBINING = /\p{Mn}/u;

function charWidth(char: string, widths: Map<string, number>): number {
  const known = widths.get(char);
  if (known !== undefined) return known;
  if (COMBINING.test(char)) return 0;
  // Not in the bundled font: the system draws it, so allow for a wide glyph.
  return WIDE.test(char) ? 1000 : 750;
}

export function measurePlain(text: string, style: TextStyle): number {
  const { widths } = fontMetrics(style.family, styleKey(style.bold, style.italic));
  let total = 0;
  for (const char of text) total += charWidth(char, widths);
  return (total * style.size) / 1000;
}

export function measureRuns(runs: Run[], style: TextStyle): number {
  let total = 0;
  for (const run of runs) {
    total += measurePlain(run.text, {
      family: style.family,
      size: run.script ? style.size * SCRIPT_SCALE : style.size,
      bold: style.bold || run.bold,
      italic: run.italic ? !style.italic : style.italic
    });
  }
  return total;
}

/** Width in points of a label, which may contain *italic*, ^sup^ and ~sub~. */
export const measureText = (text: string, style: TextStyle): number => measureRuns(parseRich(text), style);

export interface LineMetrics {
  ascent: number;
  descent: number;
  capHeight: number;
  xHeight: number;
}

export function lineMetrics(style: TextStyle): LineMetrics {
  const m = fontMetrics(style.family, styleKey(style.bold, style.italic));
  const k = style.size / 1000;
  return { ascent: m.ascent * k, descent: m.descent * k, capHeight: m.capHeight * k, xHeight: m.xHeight * k };
}

/** Distance from one baseline to the next. */
export const lineHeight = (size: number): number => size * 1.22;

/** How far below a row's centre the baseline sits for text to look centred. */
export const centreShift = (style: TextStyle): number => lineMetrics(style).capHeight / 2;

/**
 * Breaks text into lines no wider than maxWidth. Explicit newlines are kept. A
 * single word wider than the limit is split rather than left to overflow.
 */
export function wrapText(text: string, style: TextStyle, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/ +/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measureText(candidate, style) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      while (measureText(line, style) > maxWidth && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && measureText(line.slice(0, cut), style) > maxWidth) cut -= 1;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Shortens text with an ellipsis so that it fits. */
export function truncateText(text: string, style: TextStyle, maxWidth: number): string {
  if (measureText(text, style) <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measureText(`${text.slice(0, mid).trimEnd()}…`, style) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low).trimEnd()}…`;
}
