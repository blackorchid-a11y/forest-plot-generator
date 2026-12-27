import { cssName, type FontFamily, type FontStyleKey } from '@core/text/fonts';
import { collectText } from '@core/scene/bounds';
import type { Scene } from '@core/scene/types';
import { parseRich } from '@core/text/rich';

// Figure fonts, for the screen and for files that leave the app.

const files = import.meta.glob<string>('../../assets/fonts/*.woff2', { query: '?url', import: 'default', eager: true });
const urlOf = (family: FontFamily, style: FontStyleKey): string => files[`../../assets/fonts/${family}-${style}.woff2`]!;

const face = (family: FontFamily, style: FontStyleKey, source: string): string =>
  `@font-face{font-family:${cssName(family)};font-weight:${style.startsWith('700') ? 700 : 400};font-style:${
    style.endsWith('i') ? 'italic' : 'normal'};src:url(${source}) format("woff2")}`;

const STYLES: FontStyleKey[] = ['400', '700', '400i', '700i'];
const FAMILIES: FontFamily[] = ['arimo', 'tinos', 'carlito', 'sourcesans3'];

/** Registers the figure fonts with the page and waits for the ones in use. */
export function registerFonts(): void {
  const style = document.createElement('style');
  style.textContent = FAMILIES.flatMap((f) => STYLES.map((s) => face(f, s, urlOf(f, s)))).join('\n');
  document.head.append(style);
}

const cache = new Map<string, Promise<string>>();

const asDataUrl = (url: string): Promise<string> => {
  let found = cache.get(url);
  if (!found) {
    found = fetch(url).then((r) => r.blob()).then((blob) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('A font could not be read.'));
      reader.readAsDataURL(new Blob([blob], { type: 'font/woff2' }));
    }));
    cache.set(url, found);
  }
  return found;
};

/** @font-face rules with the font data inside, for just the styles a scene uses. */
export async function embeddedFontCss(scene: Scene): Promise<string> {
  const used = new Set<FontStyleKey>();
  for (const { node } of collectText(scene.nodes, scene.family)) {
    for (const run of parseRich(node.text)) {
      const bold = Boolean(node.bold || run.bold);
      const italic = run.italic ? !node.italic : Boolean(node.italic);
      used.add(`${bold ? '700' : '400'}${italic ? 'i' : ''}` as FontStyleKey);
    }
  }
  const rules = await Promise.all([...used].sort().map(async (s) => face(scene.family, s, await asDataUrl(urlOf(scene.family, s)))));
  return rules.join('');
}
