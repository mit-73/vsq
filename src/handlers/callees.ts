import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { symbolKindName } from '../utils/symbols';

export async function handleCallees(
  body: { fqn: string; method: string },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');
  if (!body.method) throw new Error('Missing required field: method');

  const resolved = await resolve(body.fqn, body.method);
  if (isAmbiguous(resolved)) return resolved;

  const items = await vscode.commands.executeCommand<vscode.CallHierarchyItem[]>(
    'vscode.prepareCallHierarchy',
    resolved.uri,
    resolved.position
  );

  if (!items || items.length === 0) {
    return { callees: [] };
  }

  const outgoing = await vscode.commands.executeCommand<vscode.CallHierarchyOutgoingCall[]>(
    'vscode.provideOutgoingCalls',
    items[0]
  );

  const results = (outgoing || []).map(call => ({
    name: call.to.name,
    detail: call.to.detail || '',
    kind: symbolKindName(call.to.kind),
    file: vscode.workspace.asRelativePath(call.to.uri),
    line: call.to.selectionRange.start.line + 1,
  }));

  return { callees: applyFilters(results, query) };
}
