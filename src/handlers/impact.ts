import * as vscode from 'vscode';
import { QueryParams, applyFilters } from '../types';
import { resolve, isAmbiguous } from '../utils/resolve';
import { handleReferences } from './references';
import { handleCallers } from './callers';
import { handleTests } from './tests';
import { handleImplementors } from './implementors';

export async function handleImpact(
  body: { fqn: string; member?: string },
  query: QueryParams
) {
  if (!body.fqn) throw new Error('Missing required field: fqn');

  const noLimitQuery = { ...query, limit: undefined };

  // Gather all impact data in parallel
  const promises: Promise<any>[] = [
    handleReferences({ fqn: body.fqn, member: body.member }, { ...noLimitQuery, filesOnly: true })
      .catch(() => ({ files: [] })),
    handleTests({ fqn: body.fqn, method: body.member }, noLimitQuery)
      .catch(() => ({ tests: [] })),
  ];

  if (body.member) {
    promises.push(
      handleCallers({ fqn: body.fqn, method: body.member }, noLimitQuery)
        .catch(() => ({ callers: [] }))
    );
  }

  const [refsResult, testsResult, callersResult] = await Promise.all(promises);

  // Group references by file
  const refFiles = (refsResult.files || []).map((f: any) => f.file);

  // Group callers by file
  const callersByFile = new Map<string, string[]>();
  if (callersResult?.callers) {
    for (const c of callersResult.callers) {
      const list = callersByFile.get(c.file) || [];
      list.push(c.name);
      callersByFile.set(c.file, list);
    }
  }

  const affectedFiles = [...new Set([
    ...refFiles,
    ...(callersResult?.callers || []).map((c: any) => c.file),
    ...(testsResult.tests || []).map((t: any) => t.file),
  ])];

  return {
    target: body.member ? `${body.fqn}.${body.member}` : body.fqn,
    affectedFiles: applyFilters(
      affectedFiles.map(f => ({ file: f })),
      query
    ).map((f: any) => f.file),
    callers: callersResult?.callers || [],
    tests: testsResult.tests || [],
    callersByFile: Object.fromEntries(callersByFile),
    summary: {
      totalFiles: affectedFiles.length,
      totalCallers: callersResult?.callers?.length || 0,
      totalTests: testsResult.tests?.length || 0,
    },
  };
}
