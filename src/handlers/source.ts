import * as vscode from 'vscode';
import { QueryParams } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';

export async function handleSource(
  body: { fqn: string; member?: string },
  _query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  const resolved = await resolve(body.fqn, body.member);
  if (isAmbiguous(resolved)) return resolved;

  const doc = await vscode.workspace.openTextDocument(resolved.uri);
  const text = doc.getText(resolved.range);
  const file = vscode.workspace.asRelativePath(resolved.uri);
  const startLine = resolved.range.start.line + 1;
  const endLine = resolved.range.end.line + 1;

  return { file, startLine, endLine, source: text };
}
