import * as vscode from 'vscode';

export function findClassSymbol(
  symbols: vscode.DocumentSymbol[],
  name: string
): vscode.DocumentSymbol | undefined {
  // First pass: match by name and type kind (Class, Interface, Enum, Struct)
  for (const s of symbols) {
    if (s.name === name && isTypeKind(s.kind)) {
      return s;
    }
    const found = findClassSymbol(s.children, name);
    if (found) return found;
  }
  // Second pass: match by name with any kind that can have children
  // This handles mixins, modules, namespaces, objects, etc.
  for (const s of symbols) {
    if (s.name === name && s.children.length > 0) {
      return s;
    }
    const found = findContainerSymbol(s.children, name);
    if (found) return found;
  }
  // Third pass: match by name regardless of kind/children (top-level functions, etc.)
  for (const s of symbols) {
    if (s.name === name) {
      return s;
    }
  }
  return undefined;
}

/** Find a named symbol that has children (container-like) */
function findContainerSymbol(
  symbols: vscode.DocumentSymbol[],
  name: string
): vscode.DocumentSymbol | undefined {
  for (const s of symbols) {
    if (s.name === name && s.children.length > 0) {
      return s;
    }
    const found = findContainerSymbol(s.children, name);
    if (found) return found;
  }
  return undefined;
}

export function flattenSymbols(symbols: vscode.DocumentSymbol[]): vscode.DocumentSymbol[] {
  const result: vscode.DocumentSymbol[] = [];
  for (const s of symbols) {
    result.push(s);
    if (s.children.length > 0) {
      result.push(...flattenSymbols(s.children));
    }
  }
  return result;
}

export function isTypeKind(kind: vscode.SymbolKind): boolean {
  return (
    kind === vscode.SymbolKind.Class ||
    kind === vscode.SymbolKind.Interface ||
    kind === vscode.SymbolKind.Enum ||
    kind === vscode.SymbolKind.Struct
  );
}

export function symbolKindName(kind: vscode.SymbolKind): string {
  const map: Record<number, string> = {
    [vscode.SymbolKind.File]: 'file',
    [vscode.SymbolKind.Module]: 'module',
    [vscode.SymbolKind.Namespace]: 'namespace',
    [vscode.SymbolKind.Package]: 'package',
    [vscode.SymbolKind.Class]: 'class',
    [vscode.SymbolKind.Method]: 'method',
    [vscode.SymbolKind.Property]: 'property',
    [vscode.SymbolKind.Field]: 'field',
    [vscode.SymbolKind.Constructor]: 'constructor',
    [vscode.SymbolKind.Enum]: 'enum',
    [vscode.SymbolKind.Interface]: 'interface',
    [vscode.SymbolKind.Function]: 'function',
    [vscode.SymbolKind.Variable]: 'variable',
    [vscode.SymbolKind.Constant]: 'constant',
    [vscode.SymbolKind.String]: 'string',
    [vscode.SymbolKind.Number]: 'number',
    [vscode.SymbolKind.Boolean]: 'boolean',
    [vscode.SymbolKind.Array]: 'array',
    [vscode.SymbolKind.Object]: 'object',
    [vscode.SymbolKind.Key]: 'key',
    [vscode.SymbolKind.Null]: 'null',
    [vscode.SymbolKind.EnumMember]: 'enum-member',
    [vscode.SymbolKind.Struct]: 'struct',
    [vscode.SymbolKind.Event]: 'event',
    [vscode.SymbolKind.Operator]: 'operator',
    [vscode.SymbolKind.TypeParameter]: 'type-parameter',
  };
  return map[kind] || 'unknown';
}

export function isTestFile(uri: vscode.Uri): boolean {
  return /[/\\]tests?[/\\]/i.test(uri.fsPath);
}
