import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';

export async function handleErrors(
  body: { file?: string; warnings?: boolean; count?: boolean },
  query: QueryParams
) {
  let diagnostics: [vscode.Uri, readonly vscode.Diagnostic[]][];

  if (body.file) {
    const uris = await vscode.workspace.findFiles(body.file);
    if (uris.length === 0) throw new Error(`File not found: ${body.file}`);
    const uri = uris[0];
    const diags = vscode.languages.getDiagnostics(uri);
    diagnostics = [[uri, diags]];
  } else {
    diagnostics = vscode.languages.getDiagnostics() as [vscode.Uri, readonly vscode.Diagnostic[]][];
  }

  const minSeverity = body.warnings
    ? vscode.DiagnosticSeverity.Warning
    : vscode.DiagnosticSeverity.Error;

  const contextLines = query.context || 0;
  let results: Array<{ file: string; line: number; severity: string; message: string; context?: string[] }> = [];

  for (const [uri, diags] of diagnostics) {
    for (const d of diags) {
      if (d.severity > minSeverity) continue;
      const entry: any = {
        file: vscode.workspace.asRelativePath(uri),
        line: d.range.start.line + 1,
        severity: d.severity === vscode.DiagnosticSeverity.Error ? 'error' : 'warning',
        message: d.message,
      };
      if (contextLines > 0) {
        try {
          const doc = await vscode.workspace.openTextDocument(uri);
          const lineNum = d.range.start.line;
          const startCtx = Math.max(0, lineNum - contextLines);
          const endCtx = Math.min(doc.lineCount - 1, lineNum + contextLines);
          const ctxLines: string[] = [];
          for (let i = startCtx; i <= endCtx; i++) {
            ctxLines.push(doc.lineAt(i).text);
          }
          entry.context = ctxLines;
        } catch {}
      }
      results.push(entry);
    }
  }

  results = applyFilters(results, query);

  if (body.count) {
    const errors = results.filter(r => r.severity === 'error').length;
    const warnings = results.filter(r => r.severity === 'warning').length;
    return { errors, warnings };
  }

  return { diagnostics: results };
}
