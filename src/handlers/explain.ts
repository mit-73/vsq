import * as vscode from 'vscode';
import { QueryParams } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { handleSource } from './source';
import { handleCallers } from './callers';
import { handleCallees } from './callees';
import { handleTypeInfo } from './typeInfo';
import { handleDeps } from './deps';
import { handleTests } from './tests';
import { handleReferences } from './references';

export async function handleExplain(
  body: { fqn: string; method?: string },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  // If no method — explain the whole type
  if (!body.method) {
    return explainType(body.fqn, query);
  }

  const resolved = await resolve(body.fqn, body.method);
  if (isAmbiguous(resolved)) return resolved;

  // Gather all data in parallel where possible
  const [sourceResult, callersResult, calleesResult] = await Promise.all([
    handleSource({ fqn: body.fqn, member: body.method }, query),
    handleCallers({ fqn: body.fqn, method: body.method }, query),
    handleCallees({ fqn: body.fqn, method: body.method }, query),
  ]);

  if (isAmbiguous(sourceResult)) return sourceResult;
  if (isAmbiguous(callersResult)) return callersResult;
  if (isAmbiguous(calleesResult)) return calleesResult;

  // Try to extract parameter types and return type from DocumentSymbol
  const paramTypes = extractParamTypes(resolved.name);
  // DocumentSymbol.detail often contains return type or signature info (language-agnostic)
  const detail = resolved.detail || '';
  const returnType = extractReturnType(resolved.name, detail);

  // Try to resolve parameter and return types
  const paramTypeInfos = await resolveTypes(paramTypes, query);
  const returnTypeInfo = returnType ? await resolveTypes([returnType], query) : [];

  return {
    method: `${body.fqn}.${resolved.name}`,
    file: vscode.workspace.asRelativePath(resolved.uri),
    startLine: resolved.range.start.line + 1,
    endLine: resolved.range.end.line + 1,
    source: sourceResult.source,
    callers: callersResult.callers || [],
    callees: calleesResult.callees || [],
    parameterTypes: paramTypeInfos,
    returnType: returnTypeInfo.length > 0 ? returnTypeInfo[0] : null,
  };
}

function extractParamTypes(name: string): string[] {
  const match = name.match(/\(([^)]*)\)/);
  if (!match || !match[1]) return [];
  return match[1].split(',').map(p => {
    const parts = p.trim().split(/\s+/);
    return parts.length > 1 ? parts[parts.length - 2] : parts[0];
  }).filter(Boolean);
}

/**
 * Extract return type from DocumentSymbol name/detail.
 * Language-agnostic: checks multiple conventions:
 *   - "name(...): ReturnType" (TS, Kotlin, Scala, Dart)
 *   - "ReturnType name(...)" (Java, C#, C++)
 *   - detail field from LSP (many servers put return type here)
 */
function extractReturnType(name: string, detail: string): string | undefined {
  // 1. Check detail field from LSP — most reliable, language-agnostic
  if (detail) {
    // Some LSPs put just the return type in detail
    const trimmed = detail.trim();
    // If detail looks like a type (no parens, no keywords), use it directly
    if (trimmed && !/^(public|private|protected|static|abstract|override|async|final)\b/.test(trimmed)) {
      // Detail might be "ReturnType" or ": ReturnType" or "-> ReturnType"
      const cleaned = trimmed.replace(/^[:\->\s]+/, '').trim();
      if (cleaned && !cleaned.includes('\n')) {
        return cleaned;
      }
    }
  }

  // 2. "name(...): ReturnType" style (TS, Kotlin, etc.)
  const colonMatch = name.match(/\)\s*:\s*(.+)$/);
  if (colonMatch) return colonMatch[1].trim();

  // 3. "name(...) -> ReturnType" style (Python, Rust, Swift)
  const arrowMatch = name.match(/\)\s*->\s*(.+)$/);
  if (arrowMatch) return arrowMatch[1].trim();

  return undefined;
}

async function resolveTypes(typeNames: string[], query: QueryParams): Promise<any[]> {
  const results = [];
  for (const typeName of typeNames) {
    const cleanName = typeName.replace(/<.*>/, '').replace(/\[\]/, '');
    try {
      const info = await handleTypeInfo({ fqn: cleanName }, query);
      if (info && !isAmbiguous(info)) {
        results.push({
          name: cleanName,
          file: info.file,
          line: info.startLine,
          members: (info.members || []).map((m: any) => `${m.name}: ${m.detail}`).join(', '),
        });
      }
    } catch {
      results.push({ name: cleanName, file: null, line: null, members: null });
    }
  }
  return results;
}

async function explainType(fqn: string, query: QueryParams) {
  const noLimitQuery = { ...query, limit: undefined };

  const [typeInfoResult, depsResult, testsResult, refsResult] = await Promise.all([
    handleTypeInfo({ fqn }, noLimitQuery),
    handleDeps({ fqn }, noLimitQuery).catch(() => ({ deps: [] })),
    handleTests({ fqn }, noLimitQuery).catch(() => ({ tests: [] })),
    handleReferences({ fqn }, { ...noLimitQuery, filesOnly: true }).catch(() => ({ files: [] })),
  ]);

  if (isAmbiguous(typeInfoResult)) return typeInfoResult;

  // Summarize key methods with signatures
  const methods = (typeInfoResult.members || [])
    .filter((m: any) => m.kind === 'method' || m.kind === 'function')
    .map((m: any) => ({
      name: m.name,
      visibility: m.visibility,
      detail: m.detail || '',
      line: m.line,
    }));

  const fields = (typeInfoResult.members || [])
    .filter((m: any) => m.kind === 'field' || m.kind === 'property')
    .map((m: any) => ({
      name: m.name,
      visibility: m.visibility,
      detail: m.detail || '',
      line: m.line,
    }));

  return {
    type: fqn,
    kind: typeInfoResult.kind,
    file: typeInfoResult.file,
    startLine: typeInfoResult.startLine,
    endLine: typeInfoResult.endLine,
    supertypes: typeInfoResult.supertypes || [],
    fields,
    methods,
    deps: (depsResult as any).deps || [],
    tests: (testsResult as any).tests || [],
    referencedBy: ((refsResult as any).files || []).map((f: any) => f.file),
    refCount: ((refsResult as any).files || []).length,
  };
}
