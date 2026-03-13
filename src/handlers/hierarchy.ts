import * as vscode from 'vscode';
import { QueryParams } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { symbolKindName } from '../utils/symbols';

interface TreeNode {
  name: string;
  file: string;
  line: number;
  kind: string;
  children: TreeNode[];
}

async function buildSubtypeTree(item: vscode.TypeHierarchyItem, depth: number): Promise<TreeNode[]> {
  if (depth > 10) return [];

  const children = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
    'vscode.provideSubtypes',
    item
  );

  const nodes: TreeNode[] = [];
  for (const child of children || []) {
    nodes.push({
      name: child.name,
      file: vscode.workspace.asRelativePath(child.uri),
      line: child.range.start.line + 1,
      kind: symbolKindName(child.kind),
      children: await buildSubtypeTree(child, depth + 1),
    });
  }
  return nodes;
}

async function collectSupertypesFlat(item: vscode.TypeHierarchyItem, depth: number): Promise<Array<{ name: string; file: string; line: number; kind: string }>> {
  if (depth > 10) return [];

  const parents = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
    'vscode.provideSupertypes',
    item
  );

  const results: Array<{ name: string; file: string; line: number; kind: string }> = [];
  for (const parent of parents || []) {
    results.push({
      name: parent.name,
      file: vscode.workspace.asRelativePath(parent.uri),
      line: parent.range.start.line + 1,
      kind: symbolKindName(parent.kind),
    });
    results.push(...(await collectSupertypesFlat(parent, depth + 1)));
  }
  return results;
}

export async function handleHierarchy(
  body: { fqn: string },
  _query: QueryParams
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
    return {
      target: body.fqn,
      supertypes: [],
      subtypes: [],
    };
  }

  const root = items[0];
  const supertypes = await collectSupertypesFlat(root, 0);
  const subtypes = await buildSubtypeTree(root, 0);

  return {
    target: {
      name: root.name,
      file: vscode.workspace.asRelativePath(root.uri),
      line: root.range.start.line + 1,
      kind: symbolKindName(root.kind),
    },
    supertypes,
    subtypes,
  };
}
