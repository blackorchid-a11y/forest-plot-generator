// Finds room for significance brackets above the data. All heights are in
// points above the start of the value axis; places along the group axis are in
// points as well, so it works the same for upright and lying graphs.

export interface BracketRequest {
  from: number;
  to: number;
  /** Size of the label along the group axis and along the value axis. */
  labelAlong: number;
  labelHeight: number;
}

export interface PlacedBracket {
  /** Place in the list of requests. */
  index: number;
  from: number;
  to: number;
  /** Height of the horizontal line. */
  height: number;
  labelAt: number;
}

/** Something brackets have to stay above. */
export interface Obstacle {
  from: number;
  to: number;
  height: number;
}

export interface BracketOptions {
  tick: number;
  /** Space between a bracket and what is below it. */
  gap: number;
  labelGap: number;
  /** Labels stay between these places. */
  limits: readonly [number, number];
}

const overlaps = (a: { from: number; to: number }, b: { from: number; to: number }, slack: number) => a.from < b.to + slack && b.from < a.to + slack;

/** Lowest free place for every bracket, short ones first so that wide ones arch over them. */
export function stackBrackets(requests: readonly BracketRequest[], obstacles: readonly Obstacle[], options: BracketOptions): { placed: PlacedBracket[]; top: number } {
  const { tick, gap, labelGap, limits } = options;
  const order = requests.map((_, i) => i).sort((a, b) => {
    const span = (r: BracketRequest) => Math.abs(r.to - r.from);
    return span(requests[a]!) - span(requests[b]!) || Math.min(requests[a]!.from, requests[a]!.to) - Math.min(requests[b]!.from, requests[b]!.to);
  });
  const taken: (Obstacle & { bottom: number })[] = [];
  const placed: PlacedBracket[] = [];
  let top = 0;
  for (const index of order) {
    const r = requests[index]!;
    // Neighbouring brackets on one level must not run into each other.
    const from = Math.min(r.from, r.to) + 1.2;
    const to = Math.max(r.from, r.to) - 1.2;
    const half = r.labelAlong / 2;
    const labelAt = Math.max(limits[0] + half, Math.min(limits[1] - half, (from + to) / 2));
    const label = { from: labelAt - half, to: labelAt + half };
    const whole = { from: Math.min(from, label.from), to: Math.max(to, label.to) };
    let foot = 0;
    for (const o of obstacles) {
      // The label is higher than the line, so what lies under only the label may come closer.
      if (overlaps(o, { from: r.from < r.to ? r.from : r.to, to: r.from < r.to ? r.to : r.from }, 0)) foot = Math.max(foot, o.height + gap);
      else if (overlaps(o, label, 1)) foot = Math.max(foot, o.height + 1 - tick - labelGap);
    }
    const tall = tick + labelGap + r.labelHeight;
    for (let moved = true; moved;) {
      moved = false;
      for (const t of taken) {
        if (overlaps(t, whole, 2) && foot < t.height + gap && foot + tall + gap > t.bottom) {
          foot = t.height + gap;
          moved = true;
        }
      }
    }
    taken.push({ ...whole, bottom: foot, height: foot + tall });
    placed.push({ index, from, to, height: foot + tick, labelAt });
    top = Math.max(top, foot + tall);
  }
  return { placed, top };
}
