export interface QueryParams {
  compact?: boolean;
  limit?: number;
  scope?: 'main' | 'test';
  context?: number;
  filesOnly?: boolean;
  agent?: boolean;
}

export interface HandlerContext {
  signal: AbortSignal;
}

export function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Request aborted');
  }
}

export function yieldToEventLoop(): Promise<void> {
  return new Promise(resolve => setImmediate(resolve));
}

export function applyFilters<T extends Record<string, any>>(
  items: T[],
  query: QueryParams,
  fileField = 'file'
): T[] {
  let result = items;

  if (query.scope) {
    result = result.filter(item => {
      const isTest = /[/\\]tests?[/\\]/i.test(item[fileField] || '');
      return query.scope === 'test' ? isTest : !isTest;
    });
  }

  if (query.limit && query.limit > 0) {
    result = result.slice(0, query.limit);
  }

  return result;
}
