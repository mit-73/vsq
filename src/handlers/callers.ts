import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { symbolKindName } from '../utils/symbols';

export async function handleCallers(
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
    return { callers: [] };
  }

  const incoming = await vscode.commands.executeCommand<vscode.CallHierarchyIncomingCall[]>(
    'vscode.provideIncomingCalls',
    items[0]
  );

  const contextLines = query.context || 0;
  const results: any[] = [];

  for (const call of incoming || []) {
    const entry: any = {
      name: call.from.name,
      detail: call.from.detail || '',
      kind: symbolKindName(call.from.kind),
      file: vscode.workspace.asRelativePath(call.from.uri),
      line: call.from.selectionRange.start.line + 1,
    };
    if (contextLines > 0) {
      const doc = await vscode.workspace.openTextDocument(call.from.uri);
      const lineNum = call.from.selectionRange.start.line;
      const startCtx = Math.max(0, lineNum - contextLines);
      const endCtx = Math.min(doc.lineCount - 1, lineNum + contextLines);
      const ctxLines: string[] = [];
      for (let i = startCtx; i <= endCtx; i++) {
        ctxLines.push(doc.lineAt(i).text);
      }
      entry.context = ctxLines;
    }
    results.push(entry);
  }

  return { callers: applyFilters(results, query) };
}
