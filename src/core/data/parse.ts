// Reading numbers from cells as people write them.

export interface ParsedNumber {
  /** Null when the cell is blank or cannot be read. */
  value: number | null;
  /** "<" or ">" when the cell gives only a bound, as in "<0.001". */
  bound: '<' | '>' | null;
  /** The cell has text that is not a number. */
  bad: boolean;
}

const BLANK: ParsedNumber = { value: null, bound: null, bad: false };
const BAD: ParsedNumber = { value: null, bound: null, bad: true };

// Conventional ways to write "no value".
const MISSING = /^(na|n\/a|nan|null|none|missing|\.|-|–|—|ne|nr|not reported)$/i;

export function parseNumber(raw: string): ParsedNumber {
  let text = raw.trim();
  if (!text) return BLANK;
  if (MISSING.test(text)) return BLANK;
  let bound: '<' | '>' | null = null;
  const sign = /^([<>≤≥])\s*/.exec(text);
  if (sign) {
    bound = sign[1] === '<' || sign[1] === '≤' ? '<' : '>';
    text = text.slice(sign[0].length);
  }
  text = text
    .replace(/[\u2212\u2010\u2011\u2013]/g, '-')
    .replace(/^([+-])\s+/, '$1').replace(/\s+%$/, '%')
    .replace(/·/g, '.');
  // Spaces and apostrophes only separate thousands: "12 500", but not "1 2" or "2020 01 05".
  if (/[\s'’]/.test(text)) {
    if (!/^[+-]?\d{1,3}([\s'’]\d{3})+([.,]\d+)?%?$/.test(text)) return BAD;
    text = text.replace(/[\s'’]/g, '');
  }
  const percent = text.endsWith('%');
  if (percent) text = text.slice(0, -1);
  const commas = (text.match(/,/g) ?? []).length;
  if (commas) {
    if (/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(text) || (commas > 1 && /^[+-]?\d{1,3}(,\d{3})+$/.test(text))) {
      text = text.replace(/,/g, '');
    } else if (commas === 1 && !text.includes('.')) {
      // A lone comma is a decimal mark unless it could be a thousands mark:
      // "1,520" is ambiguous and is not guessed. "0,025" cannot be thousands.
      const [whole, decimals] = text.split(',') as [string, string];
      if (decimals.length !== 3 || /^[+-]?0?$/.test(whole)) text = `${whole}.${decimals}`;
      else return BAD;
    } else {
      return BAD;
    }
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) return BAD;
  const value = Number(text);
  return Number.isFinite(value) ? { value: percent ? value / 100 : value, bound, bad: false } : BAD;
}

/** Decimal places as typed: "1.50" -> 2. */
export const typedDecimals = (raw: string): number => /[.,·](\d+)\s*%?$/.exec(raw.trim())?.[1]?.length ?? 0;

export interface ParsedInterval {
  estimate: string;
  low: string;
  high: string;
}

const NUMBER = String.raw`[+-]?(?:\d+[.,·]?\d*|[.,·]\d+)`;
const SEPARATOR = String.raw`(?:\s*(?:to|a|;|–|—|\.\.)\s*|\s*,\s+|\s*-\s*)`;
const INTERVAL = new RegExp(
  String.raw`^\s*(${NUMBER})\s*[([{]\s*(?:95\s*%\s*(?:CI|IC)\s*[:,=]?\s*)?(${NUMBER})${SEPARATOR}(${NUMBER})\s*[)\]}]\s*$`, 'i'
);

/** Splits "1.52 (1.20–1.90)" into its three numbers, still as text. */
export function parseInterval(raw: string): ParsedInterval | null {
  const match = INTERVAL.exec(raw.replace(/\u2212/g, '-'));
  return match ? { estimate: match[1]!, low: match[2]!, high: match[3]! } : null;
}

const YES = new Set(['1', 'yes', 'y', 'true', 't', 'event', 'dead', 'died', 'death', 'positive', 'pos', 'case', 'si', 'sí', 'diseased', 'relapse', 'recurrence']);
const NO = new Set(['0', 'no', 'n', 'false', 'f', 'censored', 'alive', 'none', 'negative', 'neg', 'control', 'healthy', 'no event']);

/** Reads a yes/no cell such as an event indicator. Null when it is neither. */
export function parseBinary(raw: string): boolean | null {
  const key = raw.trim().toLowerCase().replace(/[.,]0+$/, '');
  if (YES.has(key)) return true;
  if (NO.has(key)) return false;
  return null;
}
