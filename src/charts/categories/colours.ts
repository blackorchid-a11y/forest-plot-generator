import { resolveSeries, type Series, seriesStyle } from '@core/chart/series';
import { type FigureStyle, luminance, PALETTES, seriesColor, tint, usesPatterns } from '@core/style';
import type { CategoriesResult } from './compute';
import type { CategoriesSpec } from './spec';

export interface Paint {
  fill: string;
  /** Pattern for figures without colour; 0 is none. */
  hatch: number;
}

const darken = (hex: string, amount: number): string =>
  `#${[1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * (1 - amount)).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** Shades of one colour from light to dark. A colour that is dark already is the end of the row, any other its middle. */
export function ramp(hex: string, count: number): string[] {
  if (count === 1) return [hex];
  const turn = luminance(hex) < 0.06 ? 1 : 0.65;
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    return t <= turn ? tint(hex, 0.84 * (1 - t / turn)) : darken(hex, 0.45 * ((t - turn) / (1 - turn)));
  });
}

/** Two colours that fade towards a neutral middle, as for answers from "disagree" to "agree". */
export function diverging(left: string, right: string, count: number): string[] {
  const half = Math.floor(count / 2);
  const side = (hex: string) => Array.from({ length: half }, (_, i) => tint(hex, half === 1 ? 0.15 : (0.62 * i) / (half - 1)));
  return [...side(left), ...(count % 2 ? ['#D9DDE1'] : []), ...side(right).reverse()];
}

/** Colour of every category that is drawn. */
export function categoryPaints(result: Pick<CategoriesResult, 'allCategories' | 'categories'>, spec: CategoriesSpec, style: FigureStyle): Map<string, Paint> {
  const { categories } = result;
  const all = new Map(resolveSeries(result.allCategories, spec.categories, style).map((s) => [s.name, s]));
  const patterns = usesPatterns(style);
  if (spec.shades === 'distinct') return new Map(categories.map((c) => [c, paintOf(all.get(c)!, style)]));
  const base = spec.color ?? seriesColor(style, 0);
  const shades = spec.shades === 'ordered' ? ramp(base, categories.length) : diverging(seriesColor(style, 1), base, categories.length);
  if (spec.reverseShades) shades.reverse();
  const half = Math.floor(categories.length / 2);
  return new Map(categories.map((c, i) => {
    const own = seriesStyle(spec.categories, c).color;
    const first = spec.reverseShades ? i >= categories.length - half : i < half;
    return [c, { fill: own ?? shades[i]!, hatch: patterns && spec.shades === 'diverging' && first ? 1 : 0 }];
  }));
}

/** Beyond the last colour of the palette they start again, told apart by a pattern. */
export function paintOf(series: Series, style: FigureStyle): Paint {
  const again = series.color === seriesColor(style, series.slot) ? Math.floor(series.slot / PALETTES[style.palette].colors.length) : 0;
  return { fill: series.color, hatch: usesPatterns(style) ? series.slot : again };
}
