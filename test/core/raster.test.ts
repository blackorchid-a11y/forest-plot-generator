import { describe, expect, it } from 'vitest';
import { setPngDpi } from '@core/raster/png';
import { encodeTiff, lzw } from '@core/raster/tiff';
import { random } from '../support/figures';

/** A TIFF-flavoured LZW reader, written from the specification. */
function unlzw(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let table: number[][] = [];
  const reset = () => { table = Array.from({ length: 258 }, (_, i) => (i < 256 ? [i] : [])); };
  let at = 0;
  let width = 9;
  let old: number[] | null = null;
  reset();
  const read = () => {
    let code = 0;
    for (let i = 0; i < width; i += 1, at += 1) code = (code << 1) | ((data[at >> 3]! >> (7 - (at & 7))) & 1);
    return code;
  };
  for (;;) {
    const code = read();
    if (code === 257) return new Uint8Array(out);
    if (code === 256) { reset(); width = 9; old = null; continue; }
    const entry: number[] = code < table.length ? table[code]! : [...old!, old![0]!];
    if (code > table.length) throw new Error(`code ${code} is not in the table`);
    out.push(...entry);
    if (old) table.push([...old, entry[0]!]);
    old = entry;
    width = table.length >= 2047 ? 12 : table.length >= 1023 ? 11 : table.length >= 511 ? 10 : 9;
  }
}

describe('TIFF', () => {
  it('compresses without loss, across every code width', () => {
    const { next } = random(5);
    for (const [size, kinds] of [[0, 1], [1, 1], [300, 256], [5000, 2], [40000, 7], [60000, 256]] as const) {
      const data = Uint8Array.from({ length: size }, () => Math.floor(next() * kinds));
      expect(unlzw(lzw(data)), `${size} bytes of ${kinds} kinds`).toEqual(data);
    }
  });
  it('stores size, resolution and the right number of channels', () => {
    const grey = encodeTiff({ width: 2, height: 2, data: new Uint8Array(16).fill(200) }, 600);
    const colour = encodeTiff({ width: 1, height: 1, data: Uint8Array.of(255, 0, 0, 255) }, 300);
    const tag = (file: Uint8Array, wanted: number) => {
      const view = new DataView(file.buffer);
      for (let i = 0; i < view.getUint16(8, true); i += 1) {
        const at = 10 + i * 12;
        if (view.getUint16(at, true) !== wanted) continue;
        const type = view.getUint16(at + 2, true);
        return type === 5 ? view.getUint32(view.getUint32(at + 8, true), true) / view.getUint32(view.getUint32(at + 8, true) + 4, true)
          : type === 3 ? view.getUint16(at + 8, true) : view.getUint32(at + 8, true);
      }
      return null;
    };
    expect([256, 257, 277, 282, 296, 259].map((t) => tag(grey, t))).toEqual([2, 2, 1, 600, 2, 5]);
    expect([277, 282].map((t) => tag(colour, t))).toEqual([3, 300]);
  });
});

describe('PNG', () => {
  const crc = (bytes: Uint8Array) => {
    let c = -1;
    for (const b of bytes) {
      c ^= b;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: number[]) => {
    const body = Uint8Array.of(...new TextEncoder().encode(type), ...data);
    const c = crc(body);
    return [0, 0, data.length >> 8, data.length & 255, ...body, c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255, c & 255];
  };
  const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]), ...chunk('pHYs', [0, 0, 11, 19, 0, 0, 11, 19, 1]), ...chunk('IEND', []));
  it('carries its resolution once, with a valid checksum', () => {
    const out = setPngDpi(png, 600);
    const names: string[] = [];
    const view = new DataView(out.buffer);
    for (let at = 8; at < out.length;) {
      const length = view.getUint32(at);
      const name = String.fromCharCode(...out.slice(at + 4, at + 8));
      names.push(name);
      if (name === 'pHYs') expect([view.getUint32(at + 8), out[at + 16]]).toEqual([Math.round(600 / 0.0254), 1]);
      expect(view.getUint32(at + 8 + length)).toBe(crc(out.slice(at + 4, at + 8 + length)));
      at += length + 12;
    }
    expect(names).toEqual(['IHDR', 'pHYs', 'IEND']);
  });
});
