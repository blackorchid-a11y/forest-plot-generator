// Remembers slow results (resampling) between redraws. A graph is calculated
// again after every change of a setting, most of which leave the data alone.

const LIMIT = 60;
const kept = new Map<string, unknown>();

/** The result stored under a key, or a new one. The least recently used go first. */
export function remember<T>(key: string, make: () => T): T {
  const found = kept.get(key);
  const value = found === undefined ? make() : (found as T);
  kept.delete(key);
  kept.set(key, value);
  if (kept.size > LIMIT) kept.delete(kept.keys().next().value!);
  return value;
}

/** Short code that stands for a list of numbers: 64 bits, so two lists do not share one by accident. */
export function fingerprint(values: ArrayLike<number>): string {
  const word = new Float64Array(1);
  const halves = new Uint32Array(word.buffer);
  let a = 0x811c9dc5 ^ values.length;
  let b = 0x9e3779b9;
  for (let i = 0; i < values.length; i += 1) {
    word[0] = values[i]!;
    a = Math.imul(a ^ halves[0]!, 0x01000193);
    a = Math.imul(a ^ halves[1]!, 0x01000193) ^ (a >>> 15);
    b = Math.imul(b ^ halves[1]!, 0x85ebca6b) ^ (b >>> 13);
    b = Math.imul(b ^ halves[0]!, 0xc2b2ae35) ^ (b >>> 16);
  }
  return `${values.length}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
