// The small markup that figure labels accept: *italic*, **bold**, ^superscript^
// and ~subscript~. Anything unbalanced is shown as typed, so a stray asterisk or
// a value such as "5*3" never disappears. A backslash keeps the sign after it.

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  script?: 'super' | 'sub';
}

// The asterisks must sit outside a word, so "2*3*4" stays a product.
const MARKUP = /\\([*^~\\])|(?<![\w*])\*\*(?=\S)(.+?)(?<=\S)\*\*(?![\w*])|(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])|\^(?=\S)([^^\s]+?)\^|~(?=\S)([^~\s]+?)~/g;

const cache = new Map<string, Run[]>();

export function parseRich(text: string): Run[] {
  if (!/[*^~]/.test(text)) return text ? [{ text }] : [];
  const hit = cache.get(text);
  if (hit) return hit;
  const runs = parse(text, {});
  if (cache.size > 5000) cache.clear();
  cache.set(text, runs);
  return runs;
}

function parse(text: string, inherited: Omit<Run, 'text'>): Run[] {
  const runs: Run[] = [];
  let from = 0;
  for (const match of text.matchAll(MARKUP)) {
    if (match.index > from) runs.push({ text: text.slice(from, match.index), ...inherited });
    const [whole, escaped, bold, italic, sup, sub] = match;
    if (escaped !== undefined) runs.push({ text: escaped, ...inherited });
    else if (bold !== undefined) runs.push(...parse(bold, { ...inherited, bold: true }));
    else if (italic !== undefined) runs.push(...parse(italic, { ...inherited, italic: true }));
    else if (sup !== undefined) runs.push({ ...inherited, text: sup, script: 'super' });
    else if (sub !== undefined) runs.push({ ...inherited, text: sub, script: 'sub' });
    from = match.index + whole.length;
  }
  if (from < text.length) runs.push({ text: text.slice(from), ...inherited });
  return runs;
}

/** The label without its markup, for alt text, file names and statistics tables. */
export const plainText = (text: string): string => parseRich(text).map((run) => run.text).join('');

/** Runs as text with markup again. */
export function writeRich(runs: readonly Run[]): string {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && last.bold === run.bold && last.italic === run.italic && last.script === run.script) last.text += run.text;
    else joined.push({ ...run });
  }
  const keep = (text: string) => text.replace(/[*^~]/g, (c) => `\\${c}`);
  let out = '';
  for (let i = 0; i < joined.length;) {
    // Italic words inside bold ones stay inside.
    let end = i;
    while (end < joined.length && Boolean(joined[end]!.bold) === Boolean(joined[i]!.bold)) end += 1;
    const inner = joined.slice(i, end).map((r) => {
      const text = r.script === 'super' ? `^${r.text}^` : r.script === 'sub' ? `~${r.text}~` : keep(r.text);
      return r.italic ? `*${text}*` : text;
    }).join('');
    out += joined[i]!.bold ? `**${inner}**` : inner;
    i = end;
  }
  return out;
}
