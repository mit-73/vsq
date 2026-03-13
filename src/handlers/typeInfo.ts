import * as vscode from 'vscode';
import { QueryParams } from '../types';
import { resolve, isAmbiguous, AmbiguousResult } from '../utils/resolve';
import { findClassSymbol, symbolKindName } from '../utils/symbols';
import { getVisibility } from '../utils/visibility';

export async function handleTypeInfo(
  body: { fqn: string; public?: boolean; inherited?: boolean },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  const resolved = await resolve(body.fqn);
  if (isAmbiguous(resolved)) return resolved;

  const doc = await vscode.workspace.openTextDocument(resolved.uri);
  const docSymbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
    'vscode.executeDocumentSymbolProvider',
    resolved.uri
  );

  const className = body.fqn.split('.').pop()!;
  const classSymbol = findClassSymbol(docSymbols || [], className);
  if (!classSymbol) throw new Error(`Class not found in document: ${className}`);

  // Get supertypes
  let supertypes: string[] = [];
  try {
    const items = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
      'vscode.prepareTypeHierarchy',
      resolved.uri,
      resolved.position
    );
    if (items && items.length > 0) {
      const parents = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
        'vscode.provideSupertypes',
        items[0]
      );
      supertypes = (parents || []).map(p => p.name);
    }
  } catch {
    // Type hierarchy may not be available for all languages
  }

  // Build members
  const members = classSymbol.children.map(child => {
    const vis = getVisibility(doc, child.range, child.detail);
    const startLine = child.range.start.line + 1;
    const endLine = child.range.end.line + 1;

    return {
      name: child.name,
      kind: symbolKindName(child.kind),
      detail: child.detail || '',
      visibility: vis,
      line: startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`,
    };
  });

  let filteredMembers = members;
  if (body.public) {
    filteredMembers = filteredMembers.filter(m => m.visibility === '+');
  }
  if (query.limit && query.limit > 0) {
    filteredMembers = filteredMembers.slice(0, query.limit);
  }

  // Handle --inherited: merge members from supertypes
  let inheritedMembers: typeof members = [];
  if (body.inherited && supertypes.length > 0) {
    for (const parent of supertypes) {
      try {
        const parentResult = await handleTypeInfo(
          { fqn: parent, public: body.public },
          { ...query, limit: undefined }
        );
        if (parentResult && !isAmbiguous(parentResult) && parentResult.members) {
          inheritedMembers.push(
            ...parentResult.members.map((m: any) => ({ ...m, inheritedFrom: parent }))
          );
        }
      } catch {
        // Skip unresolvable supertypes
      }
    }
  }

  return {
    name: className,
    kind: symbolKindName(classSymbol.kind),
    file: vscode.workspace.asRelativePath(resolved.uri),
    startLine: classSymbol.range.start.line + 1,
    endLine: classSymbol.range.end.line + 1,
    supertypes,
    members: filteredMembers,
    inherited: inheritedMembers.length > 0 ? inheritedMembers : undefined,
  };
}
