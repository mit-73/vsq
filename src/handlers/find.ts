import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { symbolKindName } from '../utils/symbols';

export async function handleFind(
  body: { pattern: string; kind?: string },
  query: QueryParams
) {
  if (!body.pattern) throw new Error('Missing required field: pattern');

  const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
    'vscode.executeWorkspaceSymbolProvider',
    body.pattern
  );

  let results = (symbols || []).map(s => ({
    fqn: s.containerName ? `${s.containerName}.${s.name}` : s.name,
    file: vscode.workspace.asRelativePath(s.location.uri),
    line: s.location.range.start.line + 1,
    kind: symbolKindName(s.kind),
  }));

  if (body.kind) {
    const kind = body.kind.toLowerCase();
    results = results.filter(r => r.kind === kind);
  }

  return { symbols: applyFilters(results, query) };
}
