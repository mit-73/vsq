import * as vscode from 'vscode';
import { QueryParams } from '../types';

export async function handleOrganizeImports(
  body: { file: string },
  _query: QueryParams
) {
  if (!body.file) throw new Error('Missing required field: file');

  const uris = await vscode.workspace.findFiles(body.file);
  if (uris.length === 0) throw new Error(`File not found: ${body.file}`);
  const uri = uris[0];

  const doc = await vscode.workspace.openTextDocument(uri);
  const wholeRange = new vscode.Range(
    doc.positionAt(0),
    doc.positionAt(doc.getText().length)
  );

  const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
    'vscode.executeCodeActionProvider',
    uri,
    wholeRange,
    vscode.CodeActionKind.SourceOrganizeImports.value
  );

  if (actions && actions.length > 0 && actions[0].edit) {
    await vscode.workspace.applyEdit(actions[0].edit);
    await doc.save();
  }

  return {
    file: vscode.workspace.asRelativePath(uri),
    organized: (actions && actions.length > 0) || false,
  };
}
