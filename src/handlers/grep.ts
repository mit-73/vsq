import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { symbolKindName } from '../utils/symbols';

export async function handleGrep(
  body: { pattern: string; semantic?: boolean; text?: boolean; include?: string },
  query: QueryParams
) {
  if (!body.pattern) throw new Error('Missing required field: pattern');

  // Text search mode — like grep but uses VSCode's search API
  // (respects .gitignore, files.exclude, etc.)
  if (body.text) {
    return handleTextGrep(body.pattern, body.include, query);
  }

  // Step 1: Find symbols matching the pattern
  const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
    'vscode.executeWorkspaceSymbolProvider',
    body.pattern
  );

  const matches = (symbols || []).filter(s =>
    s.name === body.pattern || s.name.includes(body.pattern)
  );

  if (!body.semantic || matches.length === 0) {
    // Non-semantic: just return symbol matches.
    // If no symbol matches at all, fall back to text search automatically
    if (matches.length === 0) {
      return handleTextGrep(body.pattern, body.include, query);
    }
    const results = matches.map(s => ({
      fqn: s.containerName ? `${s.containerName}.${s.name}` : s.name,
      file: vscode.workspace.asRelativePath(s.location.uri),
      line: s.location.range.start.line + 1,
      kind: symbolKindName(s.kind),
    }));
    return { symbols: applyFilters(results, query), references: [] };
  }

  // Step 2: Semantic — find references for the best match
  const bestMatch = matches.find(s => s.name === body.pattern) || matches[0];

  const refs = await vscode.commands.executeCommand<vscode.Location[]>(
    'vscode.executeReferenceProvider',
    bestMatch.location.uri,
    bestMatch.location.range.start
  );

  if (query.filesOnly) {
    const files = new Set<string>();
    for (const ref of refs || []) {
      files.add(vscode.workspace.asRelativePath(ref.uri));
    }
    return {
      symbol: {
        fqn: bestMatch.containerName ? `${bestMatch.containerName}.${bestMatch.name}` : bestMatch.name,
        file: vscode.workspace.asRelativePath(bestMatch.location.uri),
        line: bestMatch.location.range.start.line + 1,
        kind: symbolKindName(bestMatch.kind),
      },
      files: applyFilters([...files].map(f => ({ file: f })), query),
    };
  }

  const contextLines = query.context || 0;
  const results: Array<{ file: string; line: number; text: string; context?: string[] }> = [];

  for (const ref of refs || []) {
    const doc = await vscode.workspace.openTextDocument(ref.uri);
    const lineNum = ref.range.start.line;
    const lineText = doc.lineAt(lineNum).text.trim();
    const entry: any = {
      file: vscode.workspace.asRelativePath(ref.uri),
      line: lineNum + 1,
      text: lineText,
    };
    if (contextLines > 0) {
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

  return {
    symbol: {
      fqn: bestMatch.containerName ? `${bestMatch.containerName}.${bestMatch.name}` : bestMatch.name,
      file: vscode.workspace.asRelativePath(bestMatch.location.uri),
      line: bestMatch.location.range.start.line + 1,
      kind: symbolKindName(bestMatch.kind),
    },
    references: applyFilters(results, query),
  };
}

/**
 * Text-based search using VSCode workspace search API.
 * Respects .gitignore and files.exclude — better than raw grep.
 */
async function handleTextGrep(
  pattern: string,
  include: string | undefined,
  query: QueryParams
) {
  const limit = query.limit || 200;
  const results: Array<{ file: string; line: number; text: string }> = [];

  // Use workspace.findFiles + openTextDocument for reliable text search
  const includeGlob = include || '**/*';
  const files = await vscode.workspace.findFiles(includeGlob, undefined, 2000);
  const regex = new RegExp(pattern, 'i');

  for (const uri of files) {
    if (results.length >= limit) break;
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      const lineCount = doc.lineCount;
      for (let i = 0; i < lineCount; i++) {
        if (results.length >= limit) break;
        const lineText = doc.lineAt(i).text;
        if (regex.test(lineText)) {
          results.push({
            file: vscode.workspace.asRelativePath(uri),
            line: i + 1,
            text: lineText.trim(),
          });
        }
      }
    } catch {
      // Skip files that can't be opened (binary, etc.)
    }
  }

  return {
    symbols: [],
    references: applyFilters(results, query),
    mode: 'text',
  };
}
