import { describe, expect, it } from 'vitest';
import { readIncoming, refit } from '@charts/incoming';
import { allGalleryEntries, chartFor, panelFromGallery } from '@charts/registry';
import { buildDataset, type TextTable } from '@core/data/table';

const read = (card: string, text: string, example = false) => {
  const { panel } = panelFromGallery(allGalleryEntries().find((e) => e.id === card)!, { example });
  const rows: TextTable = text.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
  const found = readIncoming(panel, rows, 0, { example });
  const roles = Object.fromEntries(found.ready.headers.map((h, i) => [h, found.ready.match.roles[i]]));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { roles, spec: found.spec as any, notes: found.notes.join(' '), ready: found.ready, panel };
};

describe('a pasted table', () => {
  it('never uses the number of a patient as a measurement', () => {
    const { roles } = read('scatter', 'Subject|Age|eGFR\n1|50|90\n2|61|70\n3|70|55\n4|44|99');
    expect(roles).toEqual({ Subject: null, Age: 'x', eGFR: 'y' });
  });
  it('finds the disease by its two values', () => {
    const { roles } = read('roc-curve', 'ID|Troponin (ng/L)|MI (Yes/No)\n1|50|Yes\n2|6|No\n3|70|Yes\n4|4|No');
    expect(roles).toEqual({ ID: null, 'Troponin (ng/L)': 'value', 'MI (Yes/No)': 'outcome' });
  });
  it.each([['OR', 'OR'], ['aOR (95% CI)', 'OR'], ['Adjusted hazard ratio', 'HR'], ['RR', 'RR'], ['SMD', 'SMD']])('takes the measure from %s', (heading, measure) => {
    for (const card of ['funnel', 'forest-published']) {
      const { spec, roles } = read(card, `Trial|${heading}|95% CI lower|95% CI upper\nA|1.2|0.9|1.6\nB|0.8|0.6|1.1`);
      expect(spec.measure).toBe(measure);
      expect(Object.values(roles)).toEqual(['label', 'estimate', 'low', 'high']);
    }
  });
  it('reads counts and names the groups after the headings, in either order', () => {
    for (const text of [
      'Study|Events (statin)|Total (statin)|Events (placebo)|Total (placebo)\nA|5|50|9|51\nB|7|70|9|69',
      'Study|Events statin|Events placebo|N statin|N placebo\nA|5|9|50|51\nB|7|9|70|69'
    ]) {
      const { spec, roles } = read('forest-published', text);
      expect(spec).toMatchObject({ input: 'counts', arm1: 'Statin', arm2: 'Placebo' });
      expect(new Set(Object.values(roles))).toEqual(new Set(['label', 'e1', 'n1', 'e2', 'n2']));
    }
  });
  it('sees a column for each group, and for each time', () => {
    const box = read('groups-box', 'Control|Drug A|Drug B\n1.2|2.2|3.1\n1.4|2.5|3.6\n1.1|2.9|3.3');
    expect(box.spec.input).toBe('wide');
    expect(Object.values(box.roles)).toEqual(['value', 'value', 'value']);
    const time = read('timecourse', 'Patient|Arm|Baseline|Week 4|Week 8\n1|A|140|130|121\n2|B|141|139|138\n3|A|150|132|119');
    expect(time.spec.input).toBe('wide');
    expect(time.roles).toEqual({ Patient: 'id', Arm: 'group', Baseline: 'value', 'Week 4': 'value', 'Week 8': 'value' });
    const long = read('groups-paired', 'Arm|Score\nA|12\nA|14\nB|19\nB|22');
    expect(long.spec.input).toBe('long');
    const means = read('groups-box', 'Group|Mean|SEM|N\nA|12|1|20\nB|15|2|22');
    expect(means.spec).toMatchObject({ input: 'summary', spread: 'sem' });
  });
  it('tells kinds of counts apart', () => {
    const table = read('categories', 'Response|Placebo|Drug\nImproved|12|25\nUnchanged|20|15\nWorse|9|3');
    expect(table.spec).toMatchObject({ input: 'table', transposed: false });
    expect(Object.values(table.roles)).toEqual(['label', 'count', 'count']);
    expect(read('categories', 'Treatment|Improved|Unchanged|Worse\nPlacebo|12|20|9\nDrug|25|15|3').spec.transposed).toBe(true);
    expect(read('categories', 'Arm|Outcome\nA|Improved\nB|Worse\nA|Worse').spec.input).toBe('raw');
    expect(read('categories-counts', 'Outcome|Arm|Events|Total\nNausea|A|4|50\nNausea|B|9|51').spec.input).toBe('events');
  });
  it('leaves no wording of the example on the user’s own data', () => {
    expect(read('forest-published', 'Study|HR|Lower|Upper\nA|1.2|0.9|1.6', true).spec.favoursLeft).toBe('');
    expect(read('groups-box', 'Group|Value\nA|1\nB|2\nA|3', true).spec.y.title).toBe('');
  });
  it('keeps every example as it is', () => {
    for (const entry of allGalleryEntries()) {
      const { panel, dataset } = panelFromGallery(entry, { example: true });
      const rows = [dataset.columns.map((c) => c.name), ...dataset.rows.map((r) => dataset.columns.map((c) => r.cells[c.id] ?? ''))];
      const { spec, ready } = readIncoming(panel, rows, 0);
      expect(spec, entry.id).toEqual({ ...(panel.spec as object), ...('arm1' in spec ? { arm1: spec.arm1, arm2: spec.arm2 } : {}) });
      const roles = dataset.columns.map((c) => Object.keys(panel.mapping).find((k) => panel.mapping[k]!.includes(c.id)));
      // Optional columns with a heading of the user's own, such as "Follow-up" for a section, are the user's choice.
      const optional = new Set(chartFor(entry.type).roles(panel.spec).filter((r) => !r.required).map((r) => r.key));
      ready.match.roles.forEach((r, i) => { if (r !== null || !optional.has(roles[i]!)) expect(r, `${entry.id}, ${dataset.columns[i]!.name}`).toBe(roles[i]); });
    }
  });
});

describe('changing what the table holds', () => {
  const groups = chartFor('groups');
  const spec = (input: string) => groups.spec.read({ ...groups.spec.default(), input });
  it('matches all columns again', () => {
    const { dataset, mapping } = buildDataset('d', ['Control', 'Drug A', 'Drug B'], [['1', '2', '3'], ['4', '5', '7']], ['value', null, null]);
    expect(refit('groups', spec('long'), spec('wide'), dataset, mapping)!.mapping.value).toEqual(dataset.columns.map((c) => c.id));
  });
  it('gives an empty table the right headings', () => {
    const { panel, dataset } = panelFromGallery(allGalleryEntries().find((e) => e.id === 'groups-box')!, { example: false });
    expect(refit('groups', spec('long'), spec('summary'), dataset, panel.mapping)!.columns!.map((c) => c.name)).toEqual(['Group', 'Subgroup', 'Mean', 'SD', 'N']);
  });
  it('leaves the columns alone when a setting asks for nothing new', () => {
    const { panel, dataset } = panelFromGallery(allGalleryEntries().find((e) => e.id === 'groups-box')!, { example: true });
    expect(refit('groups', panel.spec, { ...(panel.spec as object), showN: true }, dataset, panel.mapping)).toBeNull();
  });
});
