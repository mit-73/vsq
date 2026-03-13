import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';

export async function handleReferences(
  body: { fqn: string; member?: string },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  const resolved = await resolve(body.fqn, body.member);
  if (isAmbiguous(resolved)) return resolved;

  const locations = await vscode.commands.executeCommand<vscode.Location[]>(
    'vscode.executeReferenceProvider',
    resolved.uri,
    resolved.position
  );

  if (query.filesOnly) {
    const files = new Set<string>();
    for (const loc of locations || []) {
      files.add(vscode.workspace.asRelativePath(loc.uri));
    }
    return { files: applyFilters([...files].map(f => ({ file: f })), query) };
  }

  const contextLines = query.context || 0;
  const results: Array<{ file: string; line: number; text: string; context?: string[] }> = [];

  for (const loc of locations || []) {
    const doc = await vscode.workspace.openTextDocument(loc.uri);
    const lineNum = loc.range.start.line;
    const lineText = doc.lineAt(lineNum).text.trim();
    const entry: any = {
      file: vscode.workspace.asRelativePath(loc.uri),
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

  return { references: applyFilters(results, query) };
}
