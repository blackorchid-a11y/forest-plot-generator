// Baseline TIFF 6.0 writer: 8-bit RGB or grey, LZW with horizontal
// differencing, resolution in dpi. This is what journals mean by "TIFF, LZW
// compression, 300 dpi".

/** LZW as TIFF defines it: codes from 9 to 12 bits, most significant bit first. */
export function lzw(data: Uint8Array): Uint8Array {
  const CLEAR = 256;
  const END = 257;
  let out = new Uint8Array(Math.max(64, data.length >> 2));
  let length = 0;
  let buffer = 0;
  let bits = 0;
  let width = 9;
  const write = (code: number) => {
    buffer = (buffer << width) | code;
    bits += width;
    while (bits >= 8) {
      if (length === out.length) {
        const larger = new Uint8Array(out.length * 2);
        larger.set(out);
        out = larger;
      }
      bits -= 8;
      out[length++] = (buffer >>> bits) & 0xff;
    }
    buffer &= (1 << bits) - 1;
  };
  // Open-addressed table: (prefix code, next byte) -> code.
  const SIZE = 9001;
  const keys = new Int32Array(SIZE).fill(-1);
  const codes = new Uint16Array(SIZE);
  let next = 258;
  write(CLEAR);
  if (data.length) {
    let prefix = data[0]!;
    for (let i = 1; i < data.length; i += 1) {
      const byte = data[i]!;
      const key = (prefix << 8) | byte;
      let slot = ((byte << 5) ^ prefix) % SIZE;
      while (keys[slot] !== -1 && keys[slot] !== key) slot = slot + 1 === SIZE ? 0 : slot + 1;
      if (keys[slot] === key) {
        prefix = codes[slot]!;
        continue;
      }
      write(prefix);
      keys[slot] = key;
      codes[slot] = next++;
      // The reader is always one entry behind, which is why TIFF is said to
      // widen "one code early".
      if (next === 512) width = 10;
      else if (next === 1024) width = 11;
      else if (next === 2048) width = 12;
      else if (next === 4094) {
        write(CLEAR);
        keys.fill(-1);
        next = 258;
        width = 9;
      }
      prefix = byte;
    }
    write(prefix);
    next += 1;
    if (next === 512) width = 10;
    else if (next === 1024) width = 11;
    else if (next === 2048) width = 12;
  }
  write(END);
  if (bits > 0) {
    if (length === out.length) {
      const larger = new Uint8Array(out.length + 1);
      larger.set(out);
      out = larger;
    }
    out[length++] = (buffer << (8 - bits)) & 0xff;
  }
  return out.slice(0, length);
}

export interface RasterImage {
  width: number;
  height: number;
  /** RGBA, four bytes a pixel. */
  data: Uint8Array | Uint8ClampedArray;
}

const isGrey = ({ data }: RasterImage): boolean => {
  for (let i = 0; i < data.length; i += 4) if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) return false;
  return true;
};

export function encodeTiff(image: RasterImage, dpi: number, description = ''): Uint8Array<ArrayBuffer> {
  const { width, height, data } = image;
  const channels = isGrey(image) ? 1 : 3;
  const rowsPerStrip = Math.max(1, Math.floor(65536 / (width * channels)));
  const strips: Uint8Array[] = [];
  for (let top = 0; top < height; top += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, height - top);
    const raw = new Uint8Array(rows * width * channels);
    for (let y = 0; y < rows; y += 1) {
      const start = y * width * channels;
      for (let x = 0; x < width; x += 1) {
        const from = ((top + y) * width + x) * 4;
        // Anything see-through is laid on white: TIFF readers disagree on alpha.
        const alpha = data[from + 3]! / 255;
        for (let c = 0; c < channels; c += 1) raw[start + x * channels + c] = Math.round(data[from + c]! * alpha + 255 * (1 - alpha));
      }
      for (let i = width * channels - 1; i >= channels; i -= 1) raw[start + i] = (raw[start + i]! - raw[start + i - channels]!) & 0xff;
    }
    strips.push(lzw(raw));
  }

  const text = new TextEncoder().encode(`${description.replace(/[^\u0020-\u007e]/g, '?')}\0`);
  type Entry = [tag: number, type: 2 | 3 | 4 | 5, values: number[] | Uint8Array];
  const SHORT = 3;
  const LONG = 4;
  const entries: Entry[] = [
    [256, LONG, [width]], [257, LONG, [height]], [258, SHORT, Array.from({ length: channels }, () => 8)],
    [259, SHORT, [5]], [262, SHORT, [channels === 1 ? 1 : 2]], ...(description ? [[270, 2, text] as Entry] : []),
    [273, LONG, strips.map(() => 0)], [277, SHORT, [channels]], [278, LONG, [rowsPerStrip]], [279, LONG, strips.map((s) => s.length)],
    [282, 5, [Math.round(dpi * 1000), 1000]], [283, 5, [Math.round(dpi * 1000), 1000]], [284, SHORT, [1]], [296, SHORT, [2]], [317, SHORT, [2]]
  ];
  const bytesOf = ([, type, values]: Entry) => values.length * (type === 2 ? 1 : type === 3 ? 2 : 4);
  const directory = 2 + entries.length * 12 + 4;
  let extra = 8 + directory;
  const places = entries.map((entry) => {
    const size = bytesOf(entry);
    if (size <= 4) return null;
    const at = extra;
    extra += size + (size % 2);
    return at;
  });
  let at = extra;
  const offsets = strips.map((s) => { const start = at; at += s.length + (s.length % 2); return start; });
  entries.find((e) => e[0] === 273)![2] = offsets;

  const out = new Uint8Array(at);
  const view = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]);
  view.setUint32(4, 8, true);
  view.setUint16(8, entries.length, true);
  entries.forEach((entry, i) => {
    const [tag, type, values] = entry;
    const base = 10 + i * 12;
    view.setUint16(base, tag, true);
    view.setUint16(base + 2, type, true);
    view.setUint32(base + 4, type === 5 ? values.length / 2 : values.length, true);
    const target = places[i] ?? base + 8;
    if (places[i] !== null) view.setUint32(base + 8, places[i]!, true);
    values.forEach((v, k) => {
      if (type === 2) out[target + k] = v;
      else if (type === 3) view.setUint16(target + k * 2, v, true);
      else view.setUint32(target + k * 4, v, true);
    });
  });
  strips.forEach((s, i) => out.set(s, offsets[i]!));
  return out;
}
