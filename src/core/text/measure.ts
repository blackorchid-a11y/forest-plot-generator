import { type FontFamily, fontMetrics, styleKey } from './fonts';
import { parseRich, type Run, writeRich } from './rich';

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
    if (measureText(paragraph, style) <= maxWidth) {
      lines.push(paragraph.split(/ +/).join(' '));
      continue;
    }
    if (/[*^~]/.test(paragraph)) {
      lines.push(...wrapRich(parseRich(paragraph), style, maxWidth));
      continue;
    }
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
        const signs = graphemes(line);
        if (signs.length < 2) break;
        let cut = signs.length - 1;
        while (cut > 1 && measureText(signs.slice(0, cut).join(''), style) > maxWidth) cut -= 1;
        lines.push(signs.slice(0, cut).join(''));
        line = signs.slice(cut).join('');
      }
    }
    lines.push(line);
  }
  return lines;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** Characters as readers see them: an emoji or a letter with its accents is one. */
const graphemes = (text: string): string[] => (/^[\u0020-\u02FF]*$/.test(text) ? [...text] : Array.from(segmenter.segment(text), (s) => s.segment));

/** One character with the look of the run it is in. */
type Sign = Run;
const signsOf = (runs: readonly Run[]): Sign[] => runs.flatMap((run) => graphemes(run.text).map((text) => ({ ...run, text })));

/** Lines of text with markup; bold that runs over a line break goes on in the next line. */
function wrapRich(runs: Run[], style: TextStyle, maxWidth: number): string[] {
  const words: Sign[][] = [[]];
  for (const sign of signsOf(runs)) {
    if (sign.text === ' ') words.push([]);
    else words.at(-1)!.push(sign);
  }
  const fits = (signs: Sign[]) => measureRuns(signs, style) <= maxWidth;
  const lines: Sign[][] = [];
  let line: Sign[] = [];
  let bridge: Sign | null = null;
  for (const word of words.filter((w) => w.length)) {
    // A space is bold or italic only between two words that are.
    const [before, after] = [line.at(-1), word[0]!];
    bridge = before ? { text: ' ', ...(before.bold && after.bold ? { bold: true } : {}), ...(before.italic && after.italic ? { italic: true } : {}) } : null;
    const candidate = bridge ? [...line, bridge, ...word] : word;
    if (fits(candidate)) {
      line = candidate;
      continue;
    }
    if (line.length) lines.push(line);
    line = word;
    while (line.length > 1 && !fits(line)) {
      let cut = line.length - 1;
      while (cut > 1 && !fits(line.slice(0, cut))) cut -= 1;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  return [...lines, line].map(writeRich);
}

/** Shortens text with an ellipsis so that it fits. */
export function truncateText(text: string, style: TextStyle, maxWidth: number): string {
  if (measureText(text, style) <= maxWidth) return text;
  const signs = signsOf(parseRich(text));
  const first = (count: number) => {
    const kept = signs.slice(0, count);
    while (kept.at(-1)?.text === ' ') kept.pop();
    return `${writeRich(kept)}…`;
  };
  let low = 0;
  let high = signs.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measureText(first(mid), style) <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return first(low);
}
