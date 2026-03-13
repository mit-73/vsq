import * as vscode from 'vscode';
import { QueryParams } from '../types';

export async function handleStatus(_body: any, _query: QueryParams) {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  const folders = (workspaceFolders || []).map(f => ({
    name: f.name,
    path: f.uri.fsPath,
  }));

  // Quick check: can the workspace symbol provider respond with results?
  let symbolProviderActive = false;
  let symbolCount = 0;
  try {
    const result = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
      'vscode.executeWorkspaceSymbolProvider',
      'a'
    );
    symbolProviderActive = result !== undefined && result !== null;
    symbolCount = result?.length || 0;
  } catch {
    symbolProviderActive = false;
  }

  // List installed language extensions
  const languageExtensions = vscode.extensions.all
    .filter(ext => {
      const pkg = ext.packageJSON;
      if (!pkg?.contributes) return false;
      return pkg.contributes.languages || pkg.contributes.grammars;
    })
    .map(ext => ({
      id: ext.id,
      active: ext.isActive,
    }));

  return {
    workspaceFolders: folders,
    hasWorkspace: folders.length > 0,
    symbolProviderActive,
    symbolCount,
    languageExtensions,
  };
}
