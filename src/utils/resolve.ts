import * as vscode from 'vscode';
import { findClassSymbol } from './symbols';

export interface ResolvedSymbol {
  uri: vscode.Uri;
  position: vscode.Position;
  range: vscode.Range;
  kind: vscode.SymbolKind;
  name: string;
  containerName: string;
  detail?: string;
}

export interface AmbiguousResult {
  error: 'ambiguous';
  message: string;
  candidates: Array<{ fqn: string; file: string; line: number }>;
}

export function isAmbiguous(result: any): result is AmbiguousResult {
  return result && result.error === 'ambiguous';
}

export async function resolve(
  fqn: string,
  member?: string
): Promise<ResolvedSymbol | AmbiguousResult> {
  const parts = fqn.split('.');
  const className = parts[parts.length - 1];

  const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[]>(
    'vscode.executeWorkspaceSymbolProvider',
    className
  );

  // Match by full qualified name
  let matches = (symbols || []).filter(s => {
    const fullName = s.containerName ? `${s.containerName}.${s.name}` : s.name;
    return fullName === fqn;
  });

  // Fallback: match by short name if FQN match fails
  if (matches.length === 0) {
    const broader = (symbols || []).filter(s => s.name === className);
    if (broader.length > 1) {
      return {
        error: 'ambiguous',
        message: `Multiple types match "${className}"`,
        candidates: broader.map(m => ({
          fqn: m.containerName ? `${m.containerName}.${m.name}` : m.name,
          file: vscode.workspace.asRelativePath(m.location.uri),
          line: m.location.range.start.line + 1,
        })),
      };
    }
    if (broader.length === 1) {
      matches = broader;
    }
  }

  if (matches.length === 0) {
    throw new Error(`Symbol not found: ${fqn}`);
  }

  if (matches.length > 1) {
    return {
      error: 'ambiguous',
      message: `Multiple types match "${fqn}"`,
      candidates: matches.map(m => ({
        fqn: m.containerName ? `${m.containerName}.${m.name}` : m.name,
        file: vscode.workspace.asRelativePath(m.location.uri),
        line: m.location.range.start.line + 1,
      })),
    };
  }

  const match = matches[0];

  if (member) {
    const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      match.location.uri
    );

    const classSymbol = findClassSymbol(docSymbols || [], className);
    if (!classSymbol) {
      const available = (docSymbols || []).map(s => s.name).join(', ');
      throw new Error(
        `Symbol not found in document: ${className}. Available top-level symbols: ${available || 'none'}`
      );
    }

    const memberSymbol = classSymbol.children.find(
      c => c.name === member || c.name.startsWith(member + '(')
    );
    if (!memberSymbol) {
      const members = classSymbol.children.map(c => c.name).slice(0, 20).join(', ');
      throw new Error(
        `Member not found: ${member} in ${fqn}. Available members: ${members || 'none'}`
      );
    }

    return {
      uri: match.location.uri,
      position: memberSymbol.selectionRange.start,
      range: memberSymbol.range,
      kind: memberSymbol.kind,
      name: memberSymbol.name,
      containerName: fqn,
      detail: memberSymbol.detail,
    };
  }

  return {
    uri: match.location.uri,
    position: match.location.range.start,
    range: match.location.range,
    kind: match.kind,
    name: match.name,
    containerName: match.containerName,
  };
}
