import * as vscode from 'vscode';
import { flattenSymbols } from './symbols';

// --- Language-agnostic API approach ---

/**
 * Extract imports via VSCode API (DocumentSymbol + DefinitionProvider).
 * Works for any language whose LSP provides import symbols.
 */
export async function extractImportsViaAPI(
  doc: vscode.TextDocument,
  uri: vscode.Uri
): Promise<Array<{ fqn: string; source: string; file: string | null }>> {
  const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
    'vscode.executeDocumentSymbolProvider',
    uri
  );
  if (!docSymbols || docSymbols.length === 0) return [];

  // Find symbols that look like imports (Module, Package, Namespace at top level,
  // or any symbol whose name contains import-related keywords)
  const importSymbols = findImportSymbols(docSymbols, doc);

  if (importSymbols.length === 0) return [];

  const results: Array<{ fqn: string; source: string; file: string | null }> = [];
  const seen = new Set<string>();

  for (const sym of importSymbols) {
    if (seen.has(sym.name)) continue;
    seen.add(sym.name);

    // Use DefinitionProvider to determine where the import points to
    const pos = sym.selectionRange.start;
    const defs = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
      'vscode.executeDefinitionProvider',
      uri,
      pos
    );

    let source = 'library';
    let file: string | null = null;

    if (defs && defs.length > 0) {
      const defUri = 'targetUri' in defs[0] ? defs[0].targetUri : (defs[0] as vscode.Location).uri;
      const wsFolder = vscode.workspace.getWorkspaceFolder(defUri);
      if (wsFolder) {
        source = 'project';
        file = vscode.workspace.asRelativePath(defUri);
      }
    }

    results.push({ fqn: sym.name, source, file });
  }

  return results;
}

/**
 * Heuristic: find DocumentSymbols that represent imports.
 * Different LSPs represent imports differently:
 * - Java LSP: top-level Module/Package symbols
 * - TypeScript: symbols inside an "import" Container
 * - Python: Import symbols at the top
 * We look for common patterns.
 */
function findImportSymbols(
  symbols: vscode.DocumentSymbol[],
  doc: vscode.TextDocument
): vscode.DocumentSymbol[] {
  const importSymbols: vscode.DocumentSymbol[] = [];

  for (const sym of symbols) {
    // Many LSPs return imports as Module/Package/Namespace symbols at top level
    if (
      sym.kind === vscode.SymbolKind.Module ||
      sym.kind === vscode.SymbolKind.Package ||
      sym.kind === vscode.SymbolKind.Namespace
    ) {
      // Check if the text at this position starts with an import keyword
      const lineText = doc.lineAt(sym.range.start.line).text.trimStart();
      if (/^(import|from|using|require|use)\b/.test(lineText)) {
        importSymbols.push(sym);
      }
    }

    // Some LSPs nest imports under a container symbol
    if (sym.children.length > 0) {
      const nameLC = sym.name.toLowerCase();
      if (nameLC === 'imports' || nameLC === 'import declarations') {
        importSymbols.push(...sym.children);
      } else {
        importSymbols.push(...findImportSymbols(sym.children, doc));
      }
    }
  }

  return importSymbols;
}

// --- Regex fallback strategy (extensible) ---

/**
 * Interface for language-specific import extractors.
 * Each extractor returns raw import strings from source text.
 * Register via importExtractors.register().
 */
export interface ImportExtractor {
  /** VSCode languageId (e.g. "java", "python", "typescriptreact") */
  languageId: string;
  /** Extract raw import identifiers from file content */
  extract(text: string): string[];
}

class ImportExtractorRegistry {
  private registry = new Map<string, ImportExtractor>();

  register(extractor: ImportExtractor): void {
    this.registry.set(extractor.languageId, extractor);
  }

  get(languageId: string): ImportExtractor | undefined {
    return this.registry.get(languageId);
  }

  has(languageId: string): boolean {
    return this.registry.has(languageId);
  }
}

export const importExtractors = new ImportExtractorRegistry();

// Helper to run multiple regex patterns and collect group 1 matches
function extractByPatterns(text: string, patterns: RegExp[]): string[] {
  const results: string[] = [];
  for (const pattern of patterns) {
    const regex = new RegExp(pattern.source, pattern.flags);
    let match;
    while ((match = regex.exec(text)) !== null) {
      if (match[1]) results.push(match[1]);
    }
  }
  return results;
}

// --- Built-in extractors (can be extended by users/plugins) ---

importExtractors.register({
  languageId: 'java',
  extract: (text) => extractByPatterns(text, [
    /^import\s+(?:static\s+)?([\w.]+);/gm,
  ]),
});

importExtractors.register({
  languageId: 'kotlin',
  extract: (text) => extractByPatterns(text, [
    /^import\s+([\w.]+)/gm,
  ]),
});

importExtractors.register({
  languageId: 'typescript',
  extract: (text) => extractByPatterns(text, [
    /from\s+['"]([@\w./\\-]+)['"]/gm,
    /require\(\s*['"]([@\w./\\-]+)['"]\s*\)/gm,
  ]),
});

importExtractors.register({
  languageId: 'typescriptreact',
  extract: (text) => extractByPatterns(text, [
    /from\s+['"]([@\w./\\-]+)['"]/gm,
    /require\(\s*['"]([@\w./\\-]+)['"]\s*\)/gm,
  ]),
});

importExtractors.register({
  languageId: 'javascript',
  extract: (text) => extractByPatterns(text, [
    /from\s+['"]([@\w./\\-]+)['"]/gm,
    /require\(\s*['"]([@\w./\\-]+)['"]\s*\)/gm,
  ]),
});

importExtractors.register({
  languageId: 'javascriptreact',
  extract: (text) => extractByPatterns(text, [
    /from\s+['"]([@\w./\\-]+)['"]/gm,
    /require\(\s*['"]([@\w./\\-]+)['"]\s*\)/gm,
  ]),
});

importExtractors.register({
  languageId: 'python',
  extract: (text) => extractByPatterns(text, [
    /^import\s+([\w.]+)/gm,
    /^from\s+([\w.]+)\s+import/gm,
  ]),
});

importExtractors.register({
  languageId: 'go',
  extract: (text) => extractByPatterns(text, [
    /^\s*"([\w./\\-]+)"/gm,
  ]),
});

importExtractors.register({
  languageId: 'csharp',
  extract: (text) => extractByPatterns(text, [
    /^using\s+(?:static\s+)?([\w.]+);/gm,
  ]),
});

importExtractors.register({
  languageId: 'rust',
  extract: (text) => extractByPatterns(text, [
    /^use\s+([\w:]+)/gm,
  ]),
});

importExtractors.register({
  languageId: 'ruby',
  extract: (text) => extractByPatterns(text, [
    /^require\s+['"]([\w./\\-]+)['"]/gm,
    /^require_relative\s+['"]([\w./\\-]+)['"]/gm,
  ]),
});

importExtractors.register({
  languageId: 'php',
  extract: (text) => extractByPatterns(text, [
    /^use\s+([\w\\]+);/gm,
  ]),
});

importExtractors.register({
  languageId: 'scala',
  extract: (text) => extractByPatterns(text, [
    /^import\s+([\w.]+)/gm,
  ]),
});

importExtractors.register({
  languageId: 'swift',
  extract: (text) => extractByPatterns(text, [
    /^import\s+(\w+)/gm,
  ]),
});

importExtractors.register({
  languageId: 'dart',
  extract: (text) => extractByPatterns(text, [
    /^import\s+['"]([\w:./\\-]+)['"]/gm,
  ]),
});
