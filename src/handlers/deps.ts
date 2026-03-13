import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { flattenSymbols } from '../utils/symbols';
import { ImportExtractor, extractImportsViaAPI, importExtractors } from '../utils/imports';

export async function handleDeps(
  body: { fqn: string; reverse?: boolean },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  if (body.reverse) {
    return handleReverseDeps(body.fqn, query);
  }

  const resolved = await resolve(body.fqn);
  if (isAmbiguous(resolved)) return resolved;

  const doc = await vscode.workspace.openTextDocument(resolved.uri);

  // 1. Try language-agnostic approach via VSCode API (DocumentSymbol + Definition)
  let imports = await extractImportsViaAPI(doc, resolved.uri);

  // 2. Fallback: try registered regex extractor for this language
  if (imports.length === 0) {
    const langId = doc.languageId;
    const extractor = importExtractors.get(langId);
    if (extractor) {
      const rawImports = extractor.extract(doc.getText());
      imports = await classifyImports(rawImports);
    }
  }

  return { deps: applyFilters(imports, query, 'file') };
}

async function classifyImports(
  rawImports: string[]
): Promise<Array<{ fqn: string; source: string; file: string | null }>> {
  const results = [];
  for (const imp of rawImports) {
    const classification = await classifyImport(imp);
    results.push({ fqn: imp, ...classification });
  }
  return results;
}

async function classifyImport(
  imp: string
): Promise<{ source: string; file: string | null }> {
  const shortName = imp.split('.').pop() || imp.split('/').pop() || imp;

  try {
    const found = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
      'vscode.executeWorkspaceSymbolProvider',
      shortName
    );
    const projectMatch = (found || []).find(s =>
      vscode.workspace.getWorkspaceFolder(s.location.uri) !== undefined
    );
    if (projectMatch) {
      return { source: 'project', file: vscode.workspace.asRelativePath(projectMatch.location.uri) };
    }
  } catch {
    // Ignore
  }

  return { source: 'library', file: null };
}

async function handleReverseDeps(fqn: string, query: QueryParams) {
  const resolved = await resolve(fqn);
  if (isAmbiguous(resolved)) return resolved;

  const locations = await vscode.commands.executeCommand<vscode.Location[]>(
    'vscode.executeReferenceProvider',
    resolved.uri,
    resolved.position
  );

  const uniqueFiles = new Map<string, string>();
  for (const loc of locations || []) {
    const file = vscode.workspace.asRelativePath(loc.uri);
    if (!uniqueFiles.has(file)) {
      uniqueFiles.set(file, loc.uri.toString());
    }
  }

  const results = Array.from(uniqueFiles.entries()).map(([file]) => ({
    file,
    fqn: file,
  }));

  return { reverseDeps: applyFilters(results, query) };
}
