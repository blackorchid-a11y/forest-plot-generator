import { cssName, FONTS, type FontFamily } from '../text/fonts';
import { SCRIPT_SCALE } from '../text/measure';
import { parseRich } from '../text/rich';
import type { Rect, Scene, SceneNode, Stroke } from './types';

// Turns scene nodes into SVG elements. The screen renders these through React
// and the exporters write them as text; both start from svgElement().

export interface SvgElement {
  tag: string;
  attrs: Record<string, string | number>;
  children: (SvgElement | string)[];
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

const stroke = (node: Stroke): Record<string, string | number> => {
  if (!node.stroke || node.stroke === 'none') return {};
  const attrs: Record<string, string | number> = { stroke: node.stroke, 'stroke-width': round(node.strokeWidth ?? 1) };
  if (node.dash?.length) attrs['stroke-dasharray'] = node.dash.map(round).join(' ');
  if (node.cap && node.cap !== 'butt') attrs['stroke-linecap'] = node.cap;
  if (node.join && node.join !== 'miter') attrs['stroke-linejoin'] = node.join;
  return attrs;
};

const fill = (node: { fill?: string; fillOpacity?: number }): Record<string, string | number> => ({
  fill: node.fill ?? 'none',
  ...(node.fillOpacity !== undefined && node.fillOpacity < 1 ? { 'fill-opacity': round(node.fillOpacity) } : {})
});

export const clipId = (clip: Rect, prefix: string): string =>
  `${prefix}clip-${[clip.x, clip.y, clip.width, clip.height].map((v) => Math.round(v * 100)).join('_')}`;

export interface ElementOptions {
  /** Keeps clip ids unique when several scenes share one document. */
  idPrefix?: string;
  /** Marks elements with what they belong to, for clicking on screen. */
  interactive?: boolean;
}

export function svgElement(node: SceneNode, ink: string, options: ElementOptions = {}): SvgElement {
  const { idPrefix = '', interactive } = options;
  const common: Record<string, string | number> = {};
  if (node.opacity !== undefined && node.opacity < 1) common.opacity = round(node.opacity);
  if (interactive) {
    if (node.target) common['data-target'] = node.target;
    if (node.kind === 'text' && node.edit) {
      common['data-edit'] = node.edit;
      common['data-text'] = node.text;
    }
  }

  switch (node.kind) {
    case 'text': {
      const attrs: Record<string, string | number> = {
        ...common, x: round(node.x), y: round(node.y), 'font-size': round(node.size), fill: node.color ?? ink
      };
      if (node.anchor && node.anchor !== 'start') attrs['text-anchor'] = node.anchor;
      if (node.bold) attrs['font-weight'] = 700;
      if (node.italic) attrs['font-style'] = 'italic';
      if (node.rotate) attrs.transform = `rotate(${round(node.rotate)} ${round(node.x)} ${round(node.y)})`;
      const runs = parseRich(node.text);
      if (runs.length <= 1 && !runs.some((r) => r.bold || r.italic || r.script)) {
        return { tag: 'text', attrs, children: [runs[0]?.text ?? ''] };
      }
      let raised = 0;
      const children = runs.map((run): SvgElement => {
        const a: Record<string, string | number> = {};
        if (run.bold) a['font-weight'] = 700;
        if (run.italic) a['font-style'] = node.italic ? 'normal' : 'italic';
        if (run.script) a['font-size'] = round(node.size * SCRIPT_SCALE);
        const target = run.script === 'super' ? -0.36 * node.size : run.script === 'sub' ? 0.18 * node.size : 0;
        if (target !== raised) a.dy = round(target - raised);
        raised = target;
        return { tag: 'tspan', attrs: a, children: [run.text] };
      });
      return { tag: 'text', attrs, children };
    }
    case 'line':
      return {
        tag: 'line',
        attrs: {
          ...common, x1: round(node.x1), y1: round(node.y1), x2: round(node.x2), y2: round(node.y2),
          ...stroke({ stroke: ink, ...node })
        },
        children: []
      };
    case 'rect':
      return {
        tag: 'rect',
        attrs: {
          ...common, x: round(node.x), y: round(node.y), width: round(node.width), height: round(node.height),
          ...(node.radius ? { rx: round(node.radius) } : {}), ...fill(node), ...stroke(node)
        },
        children: []
      };
    case 'circle':
      return {
        tag: 'circle',
        attrs: { ...common, cx: round(node.cx), cy: round(node.cy), r: round(node.r), ...fill(node), ...stroke(node) },
        children: []
      };
    case 'path':
      return {
        tag: 'path',
        attrs: {
          ...common,
          d: node.d.map((c) => c[0] + c.slice(1).map((v) => round(v as number)).join(' ')).join(''),
          ...fill(node),
          ...stroke(node)
        },
        children: []
      };
    case 'group': {
      const attrs: Record<string, string | number> = { ...common };
      if (node.dx || node.dy) attrs.transform = `translate(${round(node.dx ?? 0)} ${round(node.dy ?? 0)})`;
      const children: SvgElement['children'] = [];
      if (node.clip) {
        const id = clipId(node.clip, idPrefix);
        attrs['clip-path'] = `url(#${id})`;
        children.push({
          tag: 'clipPath',
          attrs: { id },
          children: [{
            tag: 'rect',
            attrs: {
              x: round(node.clip.x), y: round(node.clip.y), width: round(node.clip.width), height: round(node.clip.height)
            },
            children: []
          }]
        });
      }
      // Not spread into push: a very large figure would exceed the number of arguments.
      for (const child of node.children) children.push(svgElement(child, ink, options));
      return { tag: 'g', attrs, children };
    }
  }
}

const SPECIAL = /[&<>"\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Characters XML 1.0 forbids are dropped: one would make the whole file unreadable. */
const escape = (value: string): string => value.replace(SPECIAL, (c) => ENTITY[c] ?? '');

const write = (el: SvgElement | string): string => {
  if (typeof el === 'string') return escape(el);
  const attrs = Object.entries(el.attrs).map(([k, v]) => ` ${k}="${escape(String(v))}"`).join('');
  return el.children.length ? `<${el.tag}${attrs}>${el.children.map(write).join('')}</${el.tag}>` : `<${el.tag}${attrs}/>`;
};

export type FontMode =
  /** Ask for the real font by name (Arial), falling back to the bundled one. */
  | 'named'
  /** Only the bundled font, whose files are embedded through `fontCss`. */
  | 'embedded';

export interface SvgOptions {
  fonts?: FontMode;
  /** @font-face rules to embed. */
  fontCss?: string;
}

export const fontStack = (family: FontFamily, mode: FontMode): string => {
  const font = FONTS[family];
  return mode === 'embedded' ? `${cssName(family)}, ${font.generic}` : `${font.stack}, ${cssName(family)}, ${font.generic}`;
};

/** A complete SVG file, sized in millimetres so that it opens at print size. */
export function sceneToSvg(scene: Scene, { fonts = 'named', fontCss = '' }: SvgOptions = {}): string {
  const w = round(scene.width);
  const h = round(scene.height);
  const sizeMm = (points: number) => `${Math.round((points / 72) * 25.4 * 1000) / 1000}mm`;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sizeMm(w)}" height="${sizeMm(h)}" viewBox="0 0 ${w} ${h}"`
      + ` font-family="${escape(fontStack(scene.family, fonts))}" xml:space="preserve">`
  ];
  if (scene.title) parts.push(`<title>${escape(scene.title)}</title>`);
  if (scene.description) parts.push(`<desc>${escape(scene.description)}</desc>`);
  if (fontCss) parts.push(`<style>${fontCss}</style>`);
  if (scene.background) parts.push(`<rect width="${w}" height="${h}" fill="${escape(scene.background)}"/>`);
  for (const node of scene.nodes) parts.push(write(svgElement(node, scene.ink)));
  parts.push('</svg>');
  return parts.join('\n');
}

/** The scene's contents as SVG markup for the screen, without the outer element. */
export const sceneMarkup = (scene: Scene, options: ElementOptions): string =>
  scene.nodes.map((node) => write(svgElement(node, scene.ink, options))).join('');
