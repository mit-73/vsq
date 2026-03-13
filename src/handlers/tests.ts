import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { flattenSymbols, isTestFile } from '../utils/symbols';

export async function handleTests(
  body: { fqn: string; method?: string },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  const className = body.fqn.split('.').pop()!;
  const suffixes = ['Test', 'Tests', 'IT', 'Spec'];
  const candidates = suffixes.map(s => className + s);

  const testClasses: Array<{ fqn: string; file: string; uri: vscode.Uri }> = [];

  // Step 1: Search by naming convention
  for (const name of candidates) {
    const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
      'vscode.executeWorkspaceSymbolProvider',
      name
    );

    for (const s of symbols || []) {
      if (
        (s.kind === vscode.SymbolKind.Class || s.kind === vscode.SymbolKind.Module) &&
        isTestFile(s.location.uri)
      ) {
        testClasses.push({
          fqn: s.containerName ? `${s.containerName}.${s.name}` : s.name,
          file: vscode.workspace.asRelativePath(s.location.uri),
          uri: s.location.uri,
        });
      }
    }
  }

  // Step 2: Search by references in test files
  try {
    const resolved = await resolve(body.fqn);
    if (!isAmbiguous(resolved)) {
      const refs = await vscode.commands.executeCommand<vscode.Location[]>(
        'vscode.executeReferenceProvider',
        resolved.uri,
        resolved.position
      );

      const seenFiles = new Set(testClasses.map(t => t.file));
      for (const ref of refs || []) {
        if (isTestFile(ref.uri)) {
          const file = vscode.workspace.asRelativePath(ref.uri);
          if (!seenFiles.has(file)) {
            seenFiles.add(file);
            testClasses.push({ fqn: file, file, uri: ref.uri });
          }
        }
      }
    }
  } catch {
    // Continue with naming convention results
  }

  // Step 3: If method specified, find test methods
  if (body.method && testClasses.length > 0) {
    const testMethods: Array<{ fqn: string; file: string; line: number }> = [];

    for (const tc of testClasses) {
      const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
        'vscode.executeDocumentSymbolProvider',
        tc.uri
      );

      const methods = flattenSymbols(symbols || [])
        .filter(s => s.kind === vscode.SymbolKind.Method || s.kind === vscode.SymbolKind.Function)
        .filter(s => s.name.toLowerCase().includes(body.method!.toLowerCase()));

      for (const m of methods) {
        testMethods.push({
          fqn: `${tc.fqn}.${m.name}`,
          file: tc.file,
          line: m.range.start.line + 1,
        });
      }
    }

    return { tests: applyFilters(testMethods, query) };
  }

  // Deduplicate
  const unique = [...new Map(testClasses.map(t => [t.fqn, t])).values()];
  return {
    tests: applyFilters(
      unique.map(t => ({ fqn: t.fqn, file: t.file })),
      query
    ),
  };
}
