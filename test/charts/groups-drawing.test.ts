import { describe, expect, it } from 'vitest';
import { groups } from '@charts/groups';
import type { GroupsResult } from '@charts/groups/compute';
import type { GroupsSpec } from '@charts/groups/spec';
import { collectText, nodeBounds } from '@core/scene/bounds';
import type { SceneNode } from '@core/scene/types';
import { DEFAULT_STYLE } from '@core/style';
import { drawChart, expectClean, random } from '../support/figures';
import { makeGroups } from '../support/groups';

const flat = (nodes: readonly SceneNode[]): SceneNode[] => nodes.flatMap((n) => (n.kind === 'group' ? [n, ...flat(n.children)] : [n]));

describe('groups: drawing', () => {
  it('never overlaps or cuts off text, over many generated figures', () => {
    for (let seed = 1; seed <= 320; seed += 1) {
      const { roles, rows, settings, options } = makeGroups(random(seed));
      const context = `seed ${seed} ${JSON.stringify(settings)} ${options.widthMm} mm`;
      const { scene, result, spec } = drawChart<GroupsResult>('groups', settings, roles, rows, options);
      expect(collectText(scene.nodes, scene.family).some((t) => t.node.text.includes('could not be drawn')), context).toBe(false);
      expectClean(scene, context);
      const d = groups.describe(result, spec as GroupsSpec, { style: { ...DEFAULT_STYLE, ...options.style } });
      for (const t of d.tables) for (const row of t.rows) expect(row, context).toHaveLength(t.columns.length);
      const words = JSON.stringify(d);
      expect(words, context).not.toMatch(/NaN|undefined|Infinity|\*[A-Za-zP]/);
    }
  });

  it('keeps brackets clear of bars that reach up to 0', () => {
    const rows = ['A', 'B'].flatMap((g, k) => [1, 2, 3, 4, 5, 6].map((i) => [g, -(2 + k * 6 + i * 0.3)]));
    const { scene } = drawChart<GroupsResult>('groups', { display: 'bar' }, ['group', 'value'], rows, { widthMm: 84 });
    const nodes = flat(scene.nodes);
    const bracket = nodes.flatMap((n) => (n.target === 'groups.brackets' ? nodeBounds(n, scene.family) ?? [] : []));
    const bars = nodes.flatMap((n) => (n.kind === 'rect' && n.target?.startsWith('series:') ? [n.y] : []));
    expect(bracket.length).toBeGreaterThan(0);
    expect(bars).toHaveLength(2);
    expect(Math.max(...bracket.map((b) => b.y + b.height))).toBeLessThan(Math.min(...bars) - 1);
  });

  it('does not run below 0 for values that are never negative', () => {
    const rows = ['A', 'B'].flatMap((g) => [0.2, 5, 30, 79].map((v) => [g, v]));
    const { scene } = drawChart<GroupsResult>('groups', { display: 'box' }, ['group', 'value'], rows, { widthMm: 84 });
    expect(collectText(scene.nodes, scene.family).some((t) => t.node.text.startsWith('−'))).toBe(false);
  });
});
