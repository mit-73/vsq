import * as vscode from 'vscode';
import { QueryParams } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { handleTypeInfo } from './typeInfo';

export async function handleOverrides(
  body: { fqn: string; missing?: boolean },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  // Get type info for target class
  const targetInfo = await handleTypeInfo({ fqn: body.fqn }, { ...query, limit: undefined });
  if (isAmbiguous(targetInfo)) return targetInfo;

  const targetMethods = (targetInfo.members || [])
    .filter((m: any) => m.kind === 'method' || m.kind === 'constructor');

  const targetMethodNames = new Set(
    targetMethods.map((m: any) => normalizeMethodName(m.name))
  );

  // Get supertypes and their methods
  const overrides: Array<{ method: string; overrides: string }> = [];
  const missingMethods: Array<{ method: string; from: string }> = [];

  for (const superName of targetInfo.supertypes || []) {
    try {
      const superInfo = await handleTypeInfo({ fqn: superName }, { ...query, limit: undefined });
      if (!superInfo || isAmbiguous(superInfo)) continue;

      const superMethods = (superInfo.members || [])
        .filter((m: any) => m.kind === 'method');

      for (const sm of superMethods) {
        const normalized = normalizeMethodName(sm.name);
        if (targetMethodNames.has(normalized)) {
          overrides.push({
            method: sm.name,
            overrides: `${superName}.${normalizeMethodName(sm.name)}`,
          });
        } else if (body.missing) {
          // Check if method is abstract (heuristic: from interface or has abstract keyword)
          if (superInfo.kind === 'interface' || sm.detail?.includes('abstract')) {
            missingMethods.push({
              method: sm.name,
              from: superName,
            });
          }
        }
      }
    } catch {
      // Skip unresolvable supertypes
    }
  }

  const result: any = { overrides };
  if (body.missing) {
    result.missing = missingMethods;
  }

  return result;
}

function normalizeMethodName(name: string): string {
  // Extract just the method name without parameters for comparison
  const parenIdx = name.indexOf('(');
  return parenIdx >= 0 ? name.substring(0, parenIdx) : name;
}
