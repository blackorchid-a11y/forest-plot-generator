import { setPngDpi } from '@core/raster/png';
import { encodeTiff } from '@core/raster/tiff';
import { sceneToSvg } from '@core/scene/svg';
import type { Scene } from '@core/scene/types';
import { embeddedFontCss } from './fonts';

export type ExportFormat = 'pdf' | 'svg' | 'png' | 'tiff';

export const FORMATS: { id: ExportFormat; name: string; note: string; raster: boolean }[] = [
  { id: 'pdf', name: 'PDF', note: 'Sharp at any size. The safest choice for journals and printing.', raster: false },
  { id: 'svg', name: 'SVG', note: 'Sharp at any size, and can be edited in Illustrator, Inkscape or PowerPoint.', raster: false },
  { id: 'png', name: 'PNG', note: 'For Word, PowerPoint and the web.', raster: true },
  { id: 'tiff', name: 'TIFF', note: 'For journals that ask for an image file. Compressed without loss.', raster: true }
];

export interface ExportOptions {
  dpi: number;
  /** PNG only: no white behind the figure. */
  transparent: boolean;
}

/** Chromium refuses canvases above these. */
const MAX_SIDE = 32767;
const MAX_AREA = 16384 * 16384;

export const pixelSize = (scene: Scene, dpi: number) => ({
  width: Math.max(1, Math.round((scene.width / 72) * dpi)), height: Math.max(1, Math.round((scene.height / 72) * dpi))
});

export const tooLarge = (scene: Scene, dpi: number): boolean => {
  const { width, height } = pixelSize(scene, dpi);
  return width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_AREA;
};

async function draw(scene: Scene, dpi: number, transparent: boolean): Promise<HTMLCanvasElement> {
  if (tooLarge(scene, dpi)) throw new Error(`At ${dpi} dpi this figure is too large for an image file. Choose a lower resolution, or export a PDF.`);
  const { width, height } = pixelSize(scene, dpi);
  // An SVG used as an image cannot see the page's fonts, so they travel in it.
  const svg = sceneToSvg({ ...scene, background: transparent ? null : scene.background ?? '#FFFFFF' }, {
    fonts: 'embedded', fontCss: await embeddedFontCss(scene)
  }).replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, `<svg $1width="${width}" height="${height}"`);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This computer could not draw an image that large.');
    context.drawImage(image, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function pngBytes(scene: Scene, dpi: number, transparent: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = await draw(scene, dpi, transparent);
  const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/png'); });
  if (!blob) throw new Error('This computer could not draw an image that large.');
  return setPngDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
}

export async function renderFile(scene: Scene, format: ExportFormat, options: ExportOptions): Promise<Uint8Array> {
  switch (format) {
    case 'svg':
      return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n${sceneToSvg(scene, { fonts: 'named', fontCss: await embeddedFontCss(scene) })}`);
    case 'pdf': {
      const fontCss = await embeddedFontCss(scene);
      return window.app.makePdf({
        svg: sceneToSvg(scene, { fonts: 'embedded' }), fontCss, title: scene.title ?? 'Figure', widthPt: scene.width, heightPt: scene.height
      });
    }
    case 'png':
      return pngBytes(scene, options.dpi, options.transparent);
    case 'tiff': {
      const canvas = await draw(scene, options.dpi, false);
      const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      return encodeInWorker(data, width, height, options.dpi, scene.title ?? '');
    }
  }
}

function encodeInWorker(data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, dpi: number, title: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./tiff.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<Uint8Array>) => { resolve(event.data); worker.terminate(); };
    worker.onerror = () => {
      worker.terminate();
      try {
        resolve(encodeTiff({ data, width, height }, dpi, title));
      } catch (error) {
        reject(error as Error);
      }
    };
    worker.postMessage({ data, width, height, dpi, title });
  });
}

/** Copies the figure as a picture that pastes into Word at its true size. */
export async function copyFigure(scene: Scene): Promise<void> {
  const dpi = tooLarge(scene, 600) ? 300 : 600;
  await window.app.copyImage(await pngBytes(scene, dpi, false));
}
