// Resolution for PNG files. Canvas writes PNGs without any, so programs fall
// back to 72 or 96 dpi and a figure drawn for 90 mm opens at half a metre.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc = (bytes: Uint8Array): number => {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const SIGNATURE_AND_IHDR = 8 + 25;

/** Removes a resolution already in the file; it may hold only one. */
function withoutResolution(png: Uint8Array): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let at = SIGNATURE_AND_IHDR; at + 12 <= png.length;) {
    const size = view.getUint32(at) + 12;
    const name = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (name === 'IDAT') break;
    if (name === 'pHYs') {
      const out = new Uint8Array(png.length - size);
      out.set(png.subarray(0, at));
      out.set(png.subarray(at + size), at);
      return out;
    }
    at += size;
  }
  return png;
}

/** Writes the resolution right after the header. */
export function setPngDpi(source: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const png = withoutResolution(source);
  const perMetre = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1;
  view.setUint32(17, crc(chunk.subarray(4, 17)));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, SIGNATURE_AND_IHDR));
  out.set(chunk, SIGNATURE_AND_IHDR);
  out.set(png.subarray(SIGNATURE_AND_IHDR), SIGNATURE_AND_IHDR + chunk.length);
  return out;
}
