import { encodeTiff } from '@core/raster/tiff';

// Compressing a full-page figure at 600 dpi takes a second or two; doing it
// here keeps the window responsive.
self.onmessage = (event: MessageEvent<{ data: Uint8ClampedArray; width: number; height: number; dpi: number; title: string }>) => {
  const { data, width, height, dpi, title } = event.data;
  const bytes = encodeTiff({ data, width, height }, dpi, title);
  (self as unknown as { postMessage: (value: unknown, transfer: Transferable[]) => void }).postMessage(bytes, [bytes.buffer]);
};
