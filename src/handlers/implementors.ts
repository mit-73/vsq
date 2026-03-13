import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { flattenSymbols, isTypeKind } from '../utils/symbols';

export async function handleImplementors(
  body: { fqn: string; method: string },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');
  if (!body.method) throw new Error('Missing required field: method');

  const resolved = await resolve(body.fqn, body.method);
  if (isAmbiguous(resolved)) return resolved;

  const locations = await vscode.commands.executeCommand<vscode.Location[]>(
    'vscode.executeImplementationProvider',
    resolved.uri,
    resolved.position
  );

  const results: Array<{ fqn: string; file: string; line: number }> = [];

  for (const loc of locations || []) {
    const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      loc.uri
    );

    let containerFqn = '';
    if (docSymbols) {
      // Find the class containing the implementation
      for (const s of flattenSymbols(docSymbols)) {
        if (isTypeKind(s.kind) && s.range.contains(loc.range.start)) {
          containerFqn = s.name;
        }
      }
    }

    results.push({
      fqn: containerFqn ? `${containerFqn}.${body.method}` : body.method,
      file: vscode.workspace.asRelativePath(loc.uri),
      line: loc.range.start.line + 1,
    });
  }

  return { implementations: applyFilters(results, query) };
}
