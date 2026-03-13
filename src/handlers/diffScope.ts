import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { flattenSymbols, isTypeKind, symbolKindName, isTestFile } from '../utils/symbols';

export async function handleDiffScope(
  body: { files: string[] },
  query: QueryParams
) {
  if (!body.files || body.files.length === 0) {
    throw new Error('Missing required field: files (array of file paths)');
  }

  const definedSymbols: Array<{
    name: string;
    fqn: string;
    kind: string;
    file: string;
    line: number;
  }> = [];

  // Step 1: Find all symbols defined in the given files
  for (const filePath of body.files) {
    const uris = await vscode.workspace.findFiles(filePath);
    if (uris.length === 0) continue;
    const uri = uris[0];

    const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      uri
    );

    if (!docSymbols) continue;

    for (const sym of flattenSymbols(docSymbols)) {
      if (isTypeKind(sym.kind) || sym.kind === vscode.SymbolKind.Function || sym.kind === vscode.SymbolKind.Method) {
        definedSymbols.push({
          name: sym.name,
          fqn: sym.name,
          kind: symbolKindName(sym.kind),
          file: vscode.workspace.asRelativePath(uri),
          line: sym.range.start.line + 1,
        });
      }
    }
  }

  // Step 2: For each type-level symbol, find references in other files
  const affectedFiles = new Map<string, Set<string>>();
  const testFiles = new Set<string>();

  for (const sym of definedSymbols) {
    if (!isTypeKind(vscode.SymbolKind[sym.kind as keyof typeof vscode.SymbolKind])) {
      // Only look up references for types and top-level functions
      const kindNum = Object.entries(vscode.SymbolKind).find(([k]) => k.toLowerCase() === sym.kind)?.[1];
      if (kindNum !== vscode.SymbolKind.Class && kindNum !== vscode.SymbolKind.Interface &&
          kindNum !== vscode.SymbolKind.Function && kindNum !== vscode.SymbolKind.Enum) {
        continue;
      }
    }

    try {
      // Resolve and find references
      const wsSymbols = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
        'vscode.executeWorkspaceSymbolProvider',
        sym.name
      );

      const match = (wsSymbols || []).find(s => s.name === sym.name);
      if (!match) continue;

      const refs = await vscode.commands.executeCommand<vscode.Location[]>(
        'vscode.executeReferenceProvider',
        match.location.uri,
        match.location.range.start
      );

      for (const ref of refs || []) {
        const refFile = vscode.workspace.asRelativePath(ref.uri);
        // Skip the changed file itself
        if (body.files.includes(refFile)) continue;

        if (!affectedFiles.has(refFile)) {
          affectedFiles.set(refFile, new Set());
        }
        affectedFiles.get(refFile)!.add(sym.name);

        if (isTestFile(ref.uri)) {
          testFiles.add(refFile);
        }
      }
    } catch {
      // Skip symbols that can't be resolved
    }
  }

  const affected = Array.from(affectedFiles.entries()).map(([file, symbols]) => ({
    file,
    symbols: [...symbols],
    isTest: testFiles.has(file),
  }));

  return {
    changedFiles: body.files,
    definedSymbols: applyFilters(definedSymbols, query),
    affected: applyFilters(affected, query),
    tests: [...testFiles],
    summary: {
      symbolsChanged: definedSymbols.length,
      filesAffected: affected.length,
      testsToRun: testFiles.size,
    },
  };
}
