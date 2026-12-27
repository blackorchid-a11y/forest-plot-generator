// A small schema language for chart settings. One definition gives the type,
// the defaults, and a reader that accepts anything: project files are written
// by older versions and edited by hand, so an unknown or malformed value falls
// back to its default instead of reaching a chart.

export interface Field<T> {
  default: () => T;
  read: (raw: unknown) => T;
}

export type Infer<F> = F extends Field<infer T> ? T : never;

const field = <T>(fallback: () => T, read: (raw: unknown) => T | undefined): Field<T> => ({
  default: fallback,
  read: (raw) => {
    const value = read(raw);
    return value === undefined ? fallback() : value;
  }
});

export const str = (fallback = ''): Field<string> =>
  field(() => fallback, (raw) => (typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : undefined));

export const bool = (fallback: boolean): Field<boolean> =>
  field(() => fallback, (raw) => (typeof raw === 'boolean' ? raw : undefined));

export interface Limits {
  min?: number;
  max?: number;
  integer?: boolean;
}

const bounded = (raw: unknown, { min = -Infinity, max = Infinity, integer }: Limits): number | undefined => {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const value = Math.min(Math.max(raw, min), max);
  return integer ? Math.round(value) : value;
};

export const num = (fallback: number, limits: Limits = {}): Field<number> =>
  field(() => fallback, (raw) => bounded(raw, limits));

/** A number the user may leave blank, which means "automatic". */
export const optionalNum = (limits: Limits = {}, fallback: number | null = null): Field<number | null> =>
  field(() => fallback, (raw) => (raw === null ? null : bounded(raw, limits)));

export const oneOf = <const V extends string | number>(values: readonly V[], fallback: V): Field<V> =>
  field<V>(() => fallback, (raw) => values.find((v) => v === raw));

export const color = (fallback: string): Field<string> =>
  field(() => fallback, (raw) => (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toUpperCase() : undefined));

/** A colour the user may leave to the palette. */
export const optionalColor = (): Field<string | null> =>
  field<string | null>(() => null, (raw) => (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toUpperCase() : null));

export const list = <T>(item: Field<T>, fallback: () => T[] = () => [], limit = 1000): Field<T[]> =>
  field(fallback, (raw) => (Array.isArray(raw) ? raw.slice(0, limit).map((v) => item.read(v)) : undefined));

export const record = <T>(item: Field<T>, limit = 5000): Field<Record<string, T>> =>
  field<Record<string, T>>(() => ({}), (raw) => {
    if (!isObject(raw)) return undefined;
    const out: Record<string, T> = {};
    for (const [key, value] of Object.entries(raw).slice(0, limit)) {
      if (key !== '__proto__') out[key] = item.read(value);
    }
    return out;
  });

/** What a record holds under a name the user chose, which may be “constructor”. */
export const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

export const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const object = <S extends Record<string, Field<unknown>>>(shape: S): Field<{ [K in keyof S]: Infer<S[K]> }> => {
  type T = { [K in keyof S]: Infer<S[K]> };
  const build = (pick: (key: string, f: Field<unknown>) => unknown): T =>
    Object.fromEntries(Object.entries(shape).map(([key, f]) => [key, pick(key, f)])) as T;
  return {
    default: () => build((_, f) => f.default()),
    read: (raw) => build((key, f) => (isObject(raw) && Object.hasOwn(raw, key) ? f.read(raw[key]) : f.default()))
  };
};

/** The settings of a numeric axis, shared by every chart. */
export const axisField = (defaults: { title?: string; scale?: 'linear' | 'log'; grid?: boolean } = {}) => object({
  title: str(defaults.title ?? ''),
  scale: oneOf(['linear', 'log'] as const, defaults.scale ?? 'linear'),
  min: optionalNum(),
  max: optionalNum(),
  ticks: list(num(NaN), () => [], 60),
  grid: bool(defaults.grid ?? false)
});
