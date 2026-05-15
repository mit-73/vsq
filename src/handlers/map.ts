import * as vscode from 'vscode';
import { QueryParams, HandlerContext, checkAborted, yieldToEventLoop, applyFilters } from '../types';
import { symbolKindName, isTypeKind } from '../utils/symbols';

const BATCH_SIZE = 15;

/**
 * Combines files.exclude settings + .gitignore rules into a single glob pattern.
 * Returns null if there is nothing to exclude (findFiles will apply no excludes).
 */
async function buildExcludeGlob(
  folders: readonly vscode.WorkspaceFolder[]
): Promise<string | null> {
  const patterns: string[] = [];

  // Collect enabled entries from the files.exclude setting
  const filesExclude = vscode.workspace
    .getConfiguration('files')
    .get<Record<string, boolean>>('exclude', {});
  for (const [pattern, enabled] of Object.entries(filesExclude)) {
    if (enabled) patterns.push(pattern);
  }

  // Parse .gitignore from each workspace root
  for (const folder of folders) {
    const uri = vscode.Uri.joinPath(folder.uri, '.gitignore');
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = new TextDecoder().decode(bytes);
      for (const rawLine of text.split('\n')) {
        const line = rawLine.trim();
        // Skip comments, empty lines, and negation patterns
        if (!line || line.startsWith('#') || line.startsWith('!')) continue;
        const clean = line.replace(/\/$/, '');
        patterns.push(`**/${clean}`);
        patterns.push(`**/${clean}/**`);
      }
    } catch { /* no .gitignore */ }
  }

  if (patterns.length === 0) return null;
  return `{${[...new Set(patterns)].join(',')}}`;
}

/** Top-level symbol kinds worth showing on the map */
function isMapKind(kind: vscode.SymbolKind): boolean {
  return (
    isTypeKind(kind) ||
    kind === vscode.SymbolKind.Function ||
    kind === vscode.SymbolKind.Module ||
    kind === vscode.SymbolKind.Namespace ||
    kind === vscode.SymbolKind.Package
  );
}

export async function handleMap(
  body: { depth?: number; module?: string },
  query: QueryParams,
  context?: HandlerContext
) {
  const depth = body.depth ?? 2;
  const signal = context?.signal;
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    throw new Error('No workspace open');
  }

  // Find source files, scoped to module if provided.
  // Exclude = files.exclude settings + .gitignore rules combined.
  const include = body.module ? `**/${body.module}/**` : '**/*';
  const exclude = await buildExcludeGlob(folders);
  const files = await vscode.workspace.findFiles(include, exclude, 5000);
  checkAborted(signal);

  // Group by directory/module
  type Entry = {
    name: string;
    fqn: string;
    kind: string;
    file: string;
    line: number;
    memberCount: number;
  };
  const moduleMap = new Map<string, Entry[]>();

  // Process files in batches to avoid overwhelming the language server
  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    checkAborted(signal);
    // Yield to event loop between batches so other requests can be served
    if (i > 0) await yieldToEventLoop();

    const batch = files.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(uri =>
        vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
          'vscode.executeDocumentSymbolProvider',
          uri
        ).then(
          symbols => ({ uri, symbols: symbols || [] }),
          () => ({ uri, symbols: [] as vscode.DocumentSymbol[] })
        )
      )
    );

    for (const { uri, symbols } of results) {
      const file = vscode.workspace.asRelativePath(uri);
      const parts = file.split('/');
      const moduleKey = parts.slice(0, Math.min(depth, parts.length - 1)).join('/') || '.';

      for (const s of symbols) {
        if (!isMapKind(s.kind)) continue;

        if (!moduleMap.has(moduleKey)) {
          moduleMap.set(moduleKey, []);
        }

        moduleMap.get(moduleKey)!.push({
          name: s.name,
          fqn: s.name,
          kind: symbolKindName(s.kind),
          file,
          line: s.range.start.line + 1,
          memberCount: s.children.length,
        });
      }
    }
  }

  // Convert to sorted array
  const modules = Array.from(moduleMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([module, types]) => ({
      module,
      types: types.sort((a, b) => a.name.localeCompare(b.name)),
      typeCount: types.length,
    }));

  let allTypes = modules.flatMap(m => m.types);
  allTypes = applyFilters(allTypes, query);

  return {
    modules,
    totalTypes: allTypes.length,
    totalModules: modules.length,
  };
}
