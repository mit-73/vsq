import { QueryParams, HandlerContext, checkAborted } from '../types';
import { handlers } from './index';

export async function handleBatch(
  body: { fqn?: string; fqns?: string[]; commands: string[]; args?: Record<string, any> },
  query: QueryParams,
  context?: HandlerContext
) {
  if (!body.commands || !Array.isArray(body.commands) || body.commands.length === 0) {
    throw new Error('Missing required field: commands (array of command names)');
  }

  // Multi-FQN mode: run each command for every FQN, keyed by FQN
  const fqns = body.fqns || (body.fqn ? [body.fqn] : []);
  if (fqns.length === 0) {
    throw new Error('Missing required field: fqn or fqns');
  }

  if (fqns.length === 1) {
    // Single-FQN mode — original behavior, keyed by command
    return runForSingleFqn(fqns[0], body.commands, body.args, query, context);
  }

  // Multi-FQN mode — keyed by FQN, then by command
  const results: Record<string, Record<string, any>> = {};

  for (const fqn of fqns) {
    checkAborted(context?.signal);
    results[fqn] = {};
    for (const cmd of body.commands) {
      checkAborted(context?.signal);
      const route = `/${cmd}`;
      const handler = handlers[route];
      if (!handler) {
        results[fqn][cmd] = { error: 'not_found', message: `Unknown command: ${cmd}` };
        continue;
      }
      const cmdBody = { ...body.args, fqn, ...(body.args?.[cmd] || {}) };
      try {
        results[fqn][cmd] = await handler(cmdBody, query, context);
      } catch (err: any) {
        results[fqn][cmd] = { error: 'failed', message: err.message };
      }
    }
  }

  return { results };
}

async function runForSingleFqn(
  fqn: string,
  commands: string[],
  args: Record<string, any> | undefined,
  query: QueryParams,
  context?: HandlerContext
) {
  const results: Record<string, any> = {};

  for (const cmd of commands) {
    checkAborted(context?.signal);
    const route = `/${cmd}`;
    const handler = handlers[route];
    if (!handler) {
      results[cmd] = { error: 'not_found', message: `Unknown command: ${cmd}` };
      continue;
    }

    const cmdBody = { ...args, fqn, ...(args?.[cmd] || {}) };
    try {
      results[cmd] = await handler(cmdBody, query, context);
    } catch (err: any) {
      results[cmd] = { error: 'failed', message: err.message };
    }
  }

  return { results };
}
