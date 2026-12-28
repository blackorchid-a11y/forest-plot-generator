import type { Issue } from '../chart/contract';
import type { RoleDef, TableView } from './dataset';

/**
 * "Placebo" and "placebo" are two groups to the app and one to the user. They
 * are never merged, because a name such as "Hb" can be meant; the user is told.
 */
export function spellingIssues(table: TableView, roles: readonly RoleDef[]): Issue[] {
  const issues: Issue[] = [];
  for (const role of roles) {
    if (role.kind !== 'category' || !table.has(role.key)) continue;
    const first = new Map<string, string>();
    const told = new Set<string>();
    for (const row of table.rows) {
      const name = row.text(role.key);
      if (!name || told.has(name)) continue;
      const key = name.toLowerCase().replace(/[\s_.-]+/g, ' ').trim();
      const known = first.get(key);
      if (known === undefined) first.set(key, name);
      else if (known !== name) {
        told.add(name);
        issues.push({
          severity: 'warning', message: `Row ${row.index + 1}: “${name}” and “${known}” count as two different names. If they are the same, use one spelling.`,
          rowId: row.id, role: role.key
        });
      }
    }
  }
  return issues;
}
