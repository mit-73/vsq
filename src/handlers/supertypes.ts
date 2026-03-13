import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { symbolKindName } from '../utils/symbols';

interface HierarchyEntry {
  name: string;
  file: string;
  line: number;
  kind: string;
}

async function collectSupertypes(item: vscode.TypeHierarchyItem, depth: number): Promise<HierarchyEntry[]> {
  const parents = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
    'vscode.provideSupertypes',
    item
  );

  const results: HierarchyEntry[] = [];
  for (const parent of parents || []) {
    results.push({
      name: parent.name,
      file: vscode.workspace.asRelativePath(parent.uri),
      line: parent.range.start.line + 1,
      kind: symbolKindName(parent.kind),
    });
    if (depth < 10) {
      results.push(...(await collectSupertypes(parent, depth + 1)));
    }
  }
  return results;
}

export { collectSupertypes };

export async function handleSupertypes(
  body: { fqn: string },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  const resolved = await resolve(body.fqn);
  if (isAmbiguous(resolved)) return resolved;

  const items = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
    'vscode.prepareTypeHierarchy',
    resolved.uri,
    resolved.position
  );

  if (!items || items.length === 0) {
    return { supertypes: [] };
  }

  const supertypes = await collectSupertypes(items[0], 0);
  return { supertypes: applyFilters(supertypes, query, 'file') };
}
