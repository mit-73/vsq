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

async function collectSubtypes(item: vscode.TypeHierarchyItem, depth: number): Promise<HierarchyEntry[]> {
  const children = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
    'vscode.provideSubtypes',
    item
  );

  const results: HierarchyEntry[] = [];
  for (const child of children || []) {
    results.push({
      name: child.name,
      file: vscode.workspace.asRelativePath(child.uri),
      line: child.range.start.line + 1,
      kind: symbolKindName(child.kind),
    });
    if (depth < 10) {
      results.push(...(await collectSubtypes(child, depth + 1)));
    }
  }
  return results;
}

export async function handleSubtypes(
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
    return { subtypes: [] };
  }

  const subtypes = await collectSubtypes(items[0], 0);
  return { subtypes: applyFilters(subtypes, query, 'file') };
}
