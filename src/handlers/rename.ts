import * as vscode from 'vscode';
import { QueryParams } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';

export async function handleRename(
  body: { fqn: string; member?: string; newName: string },
  _query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');
  if (!body.newName) throw new Error('Missing required field: newName');

  const resolved = await resolve(body.fqn, body.member);
  if (isAmbiguous(resolved)) return resolved;

  const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>(
    'vscode.executeRenameProvider',
    resolved.uri,
    resolved.position,
    body.newName
  );

  if (!edit) throw new Error('Rename provider returned no edits');

  await vscode.workspace.applyEdit(edit);

  const entries = edit.entries();
  const changedFiles = entries.map(([uri, edits]) => ({
    file: vscode.workspace.asRelativePath(uri),
    editCount: edits.length,
  }));

  return {
    oldName: body.member || body.fqn.split('.').pop(),
    newName: body.newName,
    changedFiles,
  };
}
