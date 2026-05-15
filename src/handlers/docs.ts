import * as vscode from 'vscode';
import { QueryParams, HandlerContext, checkAborted } from '../types';
import { resolve, isAmbiguous, ResolvedSymbol } from '../utils/resolve';
import { findClassSymbol, symbolKindName, isTypeKind } from '../utils/symbols';
import { getVisibility } from '../utils/visibility';

export async function handleDocs(
  body: { fqn: string; fqns?: string[]; member?: string; file?: string },
  query: QueryParams,
  context?: HandlerContext
) {
  const fqns = body.fqns || (body.fqn ? [body.fqn] : []);
  if (fqns.length === 0) {
    throw new Error('Missing required field: fqn or fqns');
  }

  if (fqns.length === 1) {
    return getDocsForSymbol(fqns[0], body.member, body.file, query, context);
  }

  // Multi-FQN mode
  const results: Record<string, any> = {};
  for (const fqn of fqns) {
    checkAborted(context?.signal);
    try {
      results[fqn] = await getDocsForSymbol(fqn, body.member, body.file, query, context);
    } catch (err: any) {
      results[fqn] = { error: 'failed', message: err.message };
    }
  }
  return { multi: true, results };
}

/**
 * Disambiguate an ambiguous resolve result by filtering candidates by file path.
 * Returns the matching candidate's fqn, or null if no match / still ambiguous.
 */
function disambiguateByFile(
  ambiguous: { candidates: Array<{ fqn: string; file: string; line: number }> },
  filePath: string
): { fqn: string; file: string; line: number } | null {
  const matching = ambiguous.candidates.filter(c =>
    c.file.includes(filePath) || filePath.includes(c.file)
  );
  if (matching.length === 1) return matching[0];
  return null;
}

/**
 * Extract file path hint from FQN if it contains '/'.
 * e.g. "third_party/dart-nats/lib/src/client.Status" →
 *   { filePath: "third_party/dart-nats/lib/src/client", symbolName: "Status" }
 */
function extractFileHint(fqn: string): { filePath: string; symbolName: string } | null {
  if (!fqn.includes('/')) return null;
  // Last dot separates file path from symbol name
  const lastDot = fqn.lastIndexOf('.');
  if (lastDot === -1) return null;
  return {
    filePath: fqn.substring(0, lastDot),
    symbolName: fqn.substring(lastDot + 1),
  };
}

/**
 * Resolve with file-based disambiguation: if standard resolve returns ambiguous,
 * filter candidates by file path hint and resolve directly from the matching file.
 */
async function resolveWithHint(
  fqn: string,
  member: string | undefined,
  fileHint: string | undefined
): Promise<any> {
  const resolved = await resolve(fqn, member);
  if (!isAmbiguous(resolved)) return resolved;
  if (!fileHint) return resolved;

  // Try to disambiguate
  const match = disambiguateByFile(resolved, fileHint);
  if (!match) return resolved; // Still ambiguous

  // Resolve directly from the file instead of re-calling resolve()
  // (re-calling would produce the same ambiguous result since FQN is still just the name)
  return resolveFromFile(match.file, fqn.split('.').pop()!, member);
}

/**
 * Resolve a symbol directly from a known file path.
 * Bypasses workspace symbol search — useful when we already know which file to look in.
 */
async function resolveFromFile(
  filePath: string,
  symbolName: string,
  member?: string
): Promise<ResolvedSymbol | any> {
  // Find the file URI
  const uris = await vscode.workspace.findFiles(`**/${filePath}`);

  // Also try as-is if it's an absolute path
  let uri: vscode.Uri | undefined;
  if (uris.length > 0) {
    uri = uris[0];
  } else if (filePath.startsWith('/')) {
    uri = vscode.Uri.file(filePath);
  } else {
    // Try relative to workspace
    const folders = vscode.workspace.workspaceFolders;
    if (folders) {
      for (const folder of folders) {
        const candidate = vscode.Uri.joinPath(folder.uri, filePath);
        try {
          await vscode.workspace.fs.stat(candidate);
          uri = candidate;
          break;
        } catch { /* not found */ }
      }
    }
  }

  if (!uri) {
    throw new Error(`File not found: ${filePath}`);
  }

  const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
    'vscode.executeDocumentSymbolProvider',
    uri
  );

  const classSymbol = findClassSymbol(docSymbols || [], symbolName);
  if (!classSymbol) {
    throw new Error(`Symbol not found: ${symbolName} in ${filePath}`);
  }

  if (member) {
    const memberSymbol = classSymbol.children.find(
      c => c.name === member || c.name.startsWith(member + '(')
    );
    if (!memberSymbol) {
      throw new Error(`Member not found: ${member} in ${symbolName}`);
    }
    return {
      uri,
      position: memberSymbol.selectionRange.start,
      range: memberSymbol.range,
      kind: memberSymbol.kind,
      name: memberSymbol.name,
      containerName: symbolName,
      detail: memberSymbol.detail,
    };
  }

  return {
    uri,
    position: classSymbol.selectionRange.start,
    range: classSymbol.range,
    kind: classSymbol.kind,
    name: classSymbol.name,
    containerName: '',
  };
}

async function getDocsForSymbol(
  fqn: string,
  member: string | undefined,
  fileHint: string | undefined,
  query: QueryParams,
  context?: HandlerContext
) {
  // Check if FQN contains a file path (e.g. "path/to/file.ClassName")
  const extracted = extractFileHint(fqn);
  if (extracted) {
    fileHint = extracted.filePath;
    fqn = extracted.symbolName;
  }

  // Auto-parse "Type.member" notation when no explicit --member provided
  if (!member && fqn.includes('.')) {
    const parts = fqn.split('.');
    const candidateType = parts.slice(0, -1).join('.');
    const candidateMember = parts[parts.length - 1];
    try {
      const resolved = await resolveWithHint(candidateType, candidateMember, fileHint);
      if (isAmbiguous(resolved)) {
        return resolved;
      }
      member = candidateMember;
      fqn = candidateType;
    } catch {
      // Not a Type.member pattern — treat as full FQN
    }
  }

  // Step 1: Resolve symbol location — try project first, then dependencies
  let location: ResolvedLocation | null = null;
  let symbolKind: vscode.SymbolKind | undefined;
  let symbolName = fqn;
  let containerName = '';
  let fromDependency = false;

  // Try project resolve first
  try {
    const resolved = await resolveWithHint(fqn, member, fileHint);
    if (isAmbiguous(resolved)) return resolved;
    location = resolved;
    symbolKind = resolved.kind;
    symbolName = resolved.name;
    containerName = resolved.containerName;
  } catch {
    // Not found in project — will try dependencies below
  }

  // If project resolve returned a low-quality match (e.g. enum-member for a type name),
  // or didn't find anything — try dependency/SDK resolution
  if (!location || (isLowQualityMatch(symbolKind) && !member)) {
    const depResult = await resolveFromDependency(fqn, member);
    if (depResult) {
      // Prefer dependency result if project match was low quality
      location = depResult;
      symbolKind = depResult.kind;
      symbolName = depResult.name || fqn;
      fromDependency = true;
    }
  }

  if (!location) {
    // Final fallback: can't resolve to definition, but we can try to get docs
    // directly from a usage site in workspace code. This works for SDK built-in
    // types like int, String, bool that don't have a navigable source file.
    const usageDocs = await getDocsFromUsageSite(fqn);
    if (usageDocs) {
      return {
        fqn,
        name: fqn,
        kind: 'unknown',
        file: usageDocs.usageFile,
        line: usageDocs.usageLine,
        external: true,
        documentation: usageDocs.documentation,
      };
    }
    throw new Error(`Symbol not found: ${member ? `${fqn}.${member}` : fqn}`);
  }

  checkAborted(context?.signal);

  // Step 2: Ensure we have a precise position for hover (on the symbol name, not declaration start).
  // SymbolInformation.range.start may point to keywords/modifiers before the name.
  const hoverPosition = await findPreciseHoverPosition(location);

  // Step 3: Get hover documentation (works for project code AND dependencies/SDK)
  let documentation = await getHoverDocs(location.uri, hoverPosition);

  // Fallback 1: Extract doc comments directly from source code
  if (!documentation) {
    documentation = await extractDocComment(location.uri, location.range);
  }

  // Fallback 2: Try hover at a usage/reference site (some LSPs only give hover there)
  if (!documentation && symbolName) {
    const targetName = member ? symbolName : fqn;
    const usageDocs = await getHoverAtUsageSite(location.uri, targetName);
    if (usageDocs) {
      documentation = usageDocs;
    }
  }

  checkAborted(context?.signal);

  // Step 4: Get structure info (members) for types.
  // If kind is unknown, try to determine it from DocumentSymbol and always attempt structure.
  let members: any[] | undefined;
  let supertypes: string[] | undefined;

  if (!member) {
    // Try to determine kind from DocumentSymbol if not set
    if (symbolKind === undefined) {
      try {
        const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
          'vscode.executeDocumentSymbolProvider',
          location.uri
        );
        const sym = docSymbols ? findClassSymbol(docSymbols, symbolName) : undefined;
        if (sym) {
          symbolKind = sym.kind;
        }
      } catch { /* ignore */ }
    }

    try {
      const info = await getTypeStructure(location.uri, symbolName, hoverPosition);
      if (info.members.length > 0) {
        members = info.members;
      }
      if (info.supertypes.length > 0) {
        supertypes = info.supertypes;
      }
    } catch {
      // Structure not available (e.g. for dependency types without source)
    }
  }

  checkAborted(context?.signal);

  // Step 5: For project symbols, get relationships
  let relationships: any = undefined;
  if (!fromDependency) {
    relationships = await getRelationships(fqn, member, query, context);
  }

  const file = vscode.workspace.asRelativePath(location.uri);
  const isWorkspaceFile = !file.startsWith('/') && !file.includes('node_modules');

  return {
    fqn: member ? `${fqn}.${symbolName}` : fqn,
    name: symbolName,
    kind: symbolKind !== undefined ? symbolKindName(symbolKind) : 'unknown',
    file,
    line: location.range.start.line + 1,
    external: !isWorkspaceFile,
    documentation,
    ...(supertypes && supertypes.length > 0 ? { supertypes } : {}),
    ...(members ? { members } : {}),
    ...(relationships ? { relationships } : {}),
  };
}

type ResolvedLocation = {
  uri: vscode.Uri;
  position: vscode.Position;
  range: vscode.Range;
  kind?: vscode.SymbolKind;
  name?: string;
};

/**
 * Low-quality matches are member-level symbols (enum-member, field, variable)
 * that likely matched because a keyword collides with an SDK type name (e.g. "int").
 */
function isLowQualityMatch(kind: vscode.SymbolKind | undefined): boolean {
  if (kind === undefined) return true;
  return (
    kind === vscode.SymbolKind.EnumMember ||
    kind === vscode.SymbolKind.Field ||
    kind === vscode.SymbolKind.Variable ||
    kind === vscode.SymbolKind.Constant
  );
}

/**
 * Find precise hover position by getting DocumentSymbol's selectionRange.
 * SymbolInformation.range.start can point to keyword/modifiers before the name,
 * but hover needs to be ON the symbol name text. selectionRange is exactly the name span.
 */
async function findPreciseHoverPosition(location: ResolvedLocation): Promise<vscode.Position> {
  // If position is already from a selectionRange (e.g. from resolve() member path), it's good
  // But for top-level symbols from SymbolInformation, range.start may be wrong for hover.

  try {
    const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      location.uri
    );
    if (docSymbols && docSymbols.length > 0 && location.name) {
      const found = findSymbolByName(docSymbols, location.name, location.range);
      if (found) {
        return found.selectionRange.start;
      }
    }
  } catch {
    // Fallback to original position
  }

  // Fallback: try to find the symbol name text on the declaration line
  try {
    const doc = await vscode.workspace.openTextDocument(location.uri);
    const line = doc.lineAt(location.range.start.line).text;
    const name = location.name || '';
    if (name) {
      const idx = line.indexOf(name);
      if (idx >= 0) {
        return new vscode.Position(location.range.start.line, idx);
      }
    }
  } catch {
    // Fallback
  }

  return location.position;
}

/**
 * Find a DocumentSymbol by name within the range, searching recursively.
 */
function findSymbolByName(
  symbols: vscode.DocumentSymbol[],
  name: string,
  range: vscode.Range
): vscode.DocumentSymbol | undefined {
  for (const s of symbols) {
    if (s.name === name && s.range.start.line === range.start.line) {
      return s;
    }
    // Also check by name match within children, in case it's nested
    if (s.range.contains(range.start)) {
      const child = findSymbolByName(s.children, name, range);
      if (child) return child;
    }
  }
  // Broader: match just by name
  for (const s of symbols) {
    if (s.name === name) return s;
    const child = findSymbolByName(s.children, name, range);
    if (child) return child;
  }
  return undefined;
}

/**
 * Try to find a symbol via definition provider — works for dependencies and SDK types.
 * Strategy: find any workspace file that imports/uses the symbol, then jump to definition.
 */
async function resolveFromDependency(
  fqn: string,
  member?: string
): Promise<ResolvedLocation | null> {
  const name = fqn.split('.').pop()!;

  // Try workspace symbol provider first (some LSPs index dependency types)
  const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
    'vscode.executeWorkspaceSymbolProvider',
    name
  );

  // Look for symbols that match but are outside workspace (dependencies)
  const depMatches = (symbols || []).filter(s => {
    if (s.name !== name) return false;
    const relPath = vscode.workspace.asRelativePath(s.location.uri, false);
    // If asRelativePath returns unchanged, it's outside workspace
    return relPath === s.location.uri.fsPath || relPath.includes('node_modules') ||
           relPath.includes('.pub-cache') || relPath.includes('packages/');
  });

  if (depMatches.length > 0) {
    // Prefer type-level symbols (class, interface, enum) over members
    const sorted = [...depMatches].sort((a, b) => {
      const aType = isTypeKind(a.kind) ? 0 : 1;
      const bType = isTypeKind(b.kind) ? 0 : 1;
      return aType - bType;
    });
    const match = sorted[0];
    const loc = match.location;

    if (member) {
      // Resolve member within the dependency type
      const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
        'vscode.executeDocumentSymbolProvider',
        loc.uri
      );
      const container = findClassSymbol(docSymbols || [], name);
      if (container) {
        const memberSymbol = container.children.find(
          c => c.name === member || c.name.startsWith(member + '(')
        );
        if (memberSymbol) {
          return {
            uri: loc.uri,
            position: memberSymbol.selectionRange.start,
            range: memberSymbol.range,
            kind: memberSymbol.kind,
            name: memberSymbol.name,
          };
        }
      }
    }

    return {
      uri: loc.uri,
      position: loc.range.start,
      range: loc.range,
      kind: match.kind,
      name: match.name,
    };
  }

  // Fallback: find a type-annotation usage in workspace and use definition provider.
  // Use word-boundary regex to avoid matching "int" inside "print", "internal", etc.
  const wordPattern = new RegExp(`(?<![a-zA-Z0-9_])${escapeRegex(name)}(?![a-zA-Z0-9_])`);
  // Prefer Dart/TS files with type annotations for reliable definition resolution
  const workspaceFiles = await vscode.workspace.findFiles(
    '**/*.{dart,ts,tsx,js,jsx,java,kt,py,go,rs,cs,swift}',
    undefined,
    500
  );
  for (const fileUri of workspaceFiles) {
    try {
      const doc = await vscode.workspace.openTextDocument(fileUri);
      const text = doc.getText();
      const match = wordPattern.exec(text);
      if (!match) continue;

      const pos = doc.positionAt(match.index);
      const definitions = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
        'vscode.executeDefinitionProvider',
        fileUri,
        pos
      );

      if (definitions && definitions.length > 0) {
        const first = definitions[0];
        const defUri = 'targetUri' in first ? first.targetUri : first.uri;
        const defRange = 'targetRange' in first ? first.targetRange : first.range;

        // Only accept if definition is outside the current file (i.e. it's a real definition, not self-reference)
        const defPath = defUri.fsPath;
        if (defPath === fileUri.fsPath) continue;

        if (member) {
          const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
            'vscode.executeDocumentSymbolProvider',
            defUri
          );
          const container = findClassSymbol(docSymbols || [], name);
          if (container) {
            const memberSymbol = container.children.find(
              c => c.name === member || c.name.startsWith(member + '(')
            );
            if (memberSymbol) {
              return {
                uri: defUri,
                position: memberSymbol.selectionRange.start,
                range: memberSymbol.range,
                kind: memberSymbol.kind,
                name: memberSymbol.name,
              };
            }
          }
        }
        return {
          uri: defUri,
          position: defRange.start,
          range: defRange,
          name,
        };
      }
    } catch {
      continue;
    }
  }

  return null;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Last-resort: find a usage of the symbol name in workspace code and get hover docs
 * directly at the usage site. Works for language built-in types (int, String, bool, etc.)
 * that may not have a navigable definition file.
 */
async function getDocsFromUsageSite(
  name: string
): Promise<{ documentation: string; usageFile: string; usageLine: number } | null> {
  const wordPattern = new RegExp(`(?<![a-zA-Z0-9_])${escapeRegex(name)}(?![a-zA-Z0-9_])`);
  const files = await vscode.workspace.findFiles(
    '**/*.{dart,ts,tsx,js,jsx,java,kt,py,go,rs,cs,swift}',
    undefined,
    200
  );

  for (const fileUri of files) {
    try {
      const doc = await vscode.workspace.openTextDocument(fileUri);
      const text = doc.getText();
      const match = wordPattern.exec(text);
      if (!match) continue;

      const pos = doc.positionAt(match.index);
      const docs = await getHoverDocs(fileUri, pos);
      if (docs && docs.length > 20) {
        // Got meaningful docs — return them
        return {
          documentation: docs,
          usageFile: vscode.workspace.asRelativePath(fileUri),
          usageLine: pos.line + 1,
        };
      }
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Get documentation from hover provider.
 * This is the most reliable way to get docs — works for project code,
 * dependencies, SDK/stdlib, and any language with an LSP.
 */
async function getHoverDocs(uri: vscode.Uri, position: vscode.Position): Promise<string | null> {
  const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
    'vscode.executeHoverProvider',
    uri,
    position
  );

  if (!hovers || hovers.length === 0) return null;

  const parts: string[] = [];
  for (const hover of hovers) {
    for (const content of hover.contents) {
      if (typeof content === 'string') {
        parts.push(content);
      } else if ('value' in content) {
        // MarkdownString or MarkedString {language, value}
        parts.push(content.value);
      }
    }
  }

  const raw = parts.join('\n\n');
  return raw || null;
}

/**
 * Extract documentation comments from source code directly.
 * Handles:
 *   - `///` line doc comments (Dart, Rust)
 *   - `/** ... * /` block doc comments (Java, TS, Dart, Kotlin)
 *   - `#` line comments (Python — docstrings would need different handling)
 */
async function extractDocComment(uri: vscode.Uri, range: vscode.Range): Promise<string | null> {
  try {
    const doc = await vscode.workspace.openTextDocument(uri);
    const startLine = range.start.line;

    // Scan upward from the symbol declaration to collect doc comments
    const commentLines: string[] = [];
    let line = startLine - 1;

    while (line >= 0) {
      const text = doc.lineAt(line).text.trim();

      // `///` line doc comment (Dart, Rust)
      if (text.startsWith('///')) {
        commentLines.unshift(text.replace(/^\/\/\/\s?/, ''));
        line--;
        continue;
      }

      // `//` line comment (some styles)
      if (text.startsWith('//') && !text.startsWith('//!')) {
        // Only if preceding lines were also comments (not a random stray comment)
        if (commentLines.length > 0 || line === startLine - 1) {
          // Skip regular // comments, only accept /// as doc
          break;
        }
      }

      // Block comment end `*/`
      if (text.endsWith('*/') || text === '*/') {
        // Scan back to find `/**`
        const blockLines: string[] = [];
        if (text !== '*/') {
          blockLines.unshift(text.replace(/\*\/\s*$/, '').replace(/^\*\s?/, '').trim());
        }
        line--;
        while (line >= 0) {
          const blockText = doc.lineAt(line).text.trim();
          if (blockText.startsWith('/**')) {
            const first = blockText.replace(/^\/\*\*\s?/, '').trim();
            if (first) blockLines.unshift(first);
            break;
          } else if (blockText.startsWith('/*')) {
            break; // Regular comment, not doc
          }
          blockLines.unshift(blockText.replace(/^\*\s?/, ''));
          line--;
        }
        if (blockLines.length > 0) {
          return blockLines.join('\n').trim() || null;
        }
        break;
      }

      // Annotation/decorator line — skip over (e.g. @override, @deprecated)
      if (text.startsWith('@') || text.startsWith('#[')) {
        line--;
        continue;
      }

      // Empty line between annotation and doc comment — keep scanning
      if (text === '' && line > 0) {
        const prevText = doc.lineAt(line - 1).text.trim();
        if (prevText.startsWith('///') || prevText.endsWith('*/')) {
          line--;
          continue;
        }
      }

      // Non-comment line — stop
      break;
    }

    if (commentLines.length > 0) {
      return commentLines.join('\n').trim() || null;
    }
  } catch {
    // Source not available
  }

  return null;
}

/**
 * Try to get hover documentation at a reference/usage site instead of the definition.
 * Some LSP servers (including Dart analyzer) provide richer hover info at usage sites.
 */
async function getHoverAtUsageSite(
  definitionUri: vscode.Uri,
  symbolName: string
): Promise<string | null> {
  try {
    // Find references to this symbol
    const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      definitionUri
    );

    // Find the symbol's selectionRange to use as reference provider input
    const sym = docSymbols ? findSymbolDeep(docSymbols, symbolName) : null;
    if (!sym) return null;

    const refs = await vscode.commands.executeCommand<vscode.Location[]>(
      'vscode.executeReferenceProvider',
      definitionUri,
      sym.selectionRange.start
    );

    if (!refs || refs.length === 0) return null;

    // Try hover on each reference until we get docs
    for (const ref of refs) {
      // Skip the definition itself
      if (ref.uri.fsPath === definitionUri.fsPath &&
          ref.range.start.line === sym.selectionRange.start.line) {
        continue;
      }
      const docs = await getHoverDocs(ref.uri, ref.range.start);
      if (docs && docs.length > 20) {
        return docs;
      }
    }
  } catch {
    // skip
  }

  return null;
}

function findSymbolDeep(
  symbols: vscode.DocumentSymbol[],
  name: string
): vscode.DocumentSymbol | undefined {
  for (const s of symbols) {
    if (s.name === name) return s;
    const child = findSymbolDeep(s.children, name);
    if (child) return child;
  }
  return undefined;
}

/**
 * Get type structure: members and supertypes.
 */
async function getTypeStructure(
  uri: vscode.Uri,
  name: string,
  position: vscode.Position
): Promise<{ members: any[]; supertypes: string[] }> {
  const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
    'vscode.executeDocumentSymbolProvider',
    uri
  );

  const doc = await vscode.workspace.openTextDocument(uri);
  const symbol = findClassSymbol(docSymbols || [], name);
  const members: any[] = [];

  if (symbol) {
    for (const child of symbol.children) {
      const vis = getVisibility(doc, child.range, child.detail);
      members.push({
        name: child.name,
        kind: symbolKindName(child.kind),
        detail: child.detail || '',
        visibility: vis,
        line: child.range.start.line + 1,
      });
    }
  }

  // Get supertypes
  let supertypes: string[] = [];
  try {
    const items = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
      'vscode.prepareTypeHierarchy',
      uri,
      position
    );
    if (items && items.length > 0) {
      const parents = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
        'vscode.provideSupertypes',
        items[0]
      );
      supertypes = (parents || []).map(p => p.name);
    }
  } catch {
    // Type hierarchy not available
  }

  return { members, supertypes };
}

/**
 * Get relationships for project symbols: references count, callers (for methods), deps, tests.
 */
async function getRelationships(
  fqn: string,
  member: string | undefined,
  query: QueryParams,
  context?: HandlerContext
): Promise<any> {
  const noLimitQuery = { ...query, limit: undefined };
  const result: any = {};

  try {
    // References count
    const refs = await vscode.commands.executeCommand<vscode.Location[]>(
      'vscode.executeReferenceProvider',
      ...(await getRefArgs(fqn, member))
    );
    result.refCount = (refs || []).length;

    // Unique files that reference this symbol
    const refFiles = new Set<string>();
    for (const ref of refs || []) {
      refFiles.add(vscode.workspace.asRelativePath(ref.uri));
    }
    result.referencedByFiles = refFiles.size;
  } catch {
    result.refCount = 0;
    result.referencedByFiles = 0;
  }

  // For methods: callers
  if (member) {
    try {
      const resolved = await resolve(fqn, member);
      if (!isAmbiguous(resolved)) {
        const items = await vscode.commands.executeCommand<vscode.CallHierarchyItem[]>(
          'vscode.prepareCallHierarchy',
          resolved.uri,
          resolved.position
        );
        if (items && items.length > 0) {
          const incoming = await vscode.commands.executeCommand<vscode.CallHierarchyIncomingCall[]>(
            'vscode.provideIncomingCalls',
            items[0]
          );
          result.callerCount = (incoming || []).length;
        }
      }
    } catch {
      // skip
    }
  }

  return result;
}

async function getRefArgs(
  fqn: string,
  member?: string
): Promise<[vscode.Uri, vscode.Position]> {
  const resolved = await resolve(fqn, member);
  if (isAmbiguous(resolved)) {
    throw new Error('ambiguous');
  }
  return [resolved.uri, resolved.position];
}

function isContainerKind(kind: vscode.SymbolKind): boolean {
  return (
    isTypeKind(kind) ||
    kind === vscode.SymbolKind.Module ||
    kind === vscode.SymbolKind.Namespace ||
    kind === vscode.SymbolKind.Package ||
    kind === vscode.SymbolKind.Object
  );
}
