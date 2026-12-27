import { describe, expect, it } from 'vitest';
import { groups } from '@charts/groups';
import type { GroupsResult } from '@charts/groups/compute';
import type { GroupsSpec } from '@charts/groups/spec';
import { collectText } from '@core/scene/bounds';
import { DEFAULT_STYLE } from '@core/style';
import { drawChart, expectClean, random } from '../support/figures';
import { makeGroups } from '../support/groups';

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
});
