import * as vscode from 'vscode';
import { QueryParams } from '../types';

export async function handleFormat(
  body: { file: string },
  _query: QueryParams
) {
  if (!body.file) throw new Error('Missing required field: file');

  const uris = await vscode.workspace.findFiles(body.file);
  if (uris.length === 0) throw new Error(`File not found: ${body.file}`);
  const uri = uris[0];

  const doc = await vscode.workspace.openTextDocument(uri);
  const options: vscode.FormattingOptions = {
    tabSize: 2,
    insertSpaces: true,
  };

  const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>(
    'vscode.executeFormatDocumentProvider',
    uri,
    options
  );

  if (edits && edits.length > 0) {
    const wsEdit = new vscode.WorkspaceEdit();
    for (const edit of edits) {
      wsEdit.replace(uri, edit.range, edit.newText);
    }
    await vscode.workspace.applyEdit(wsEdit);
    await doc.save();
  }

  return {
    file: vscode.workspace.asRelativePath(uri),
    editsApplied: edits?.length || 0,
  };
}
