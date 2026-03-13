import { QueryParams } from '../types';
import { handlers } from './index';

export async function handleBatch(
  body: { fqn?: string; commands: string[]; args?: Record<string, any> },
  query: QueryParams
) {
  if (!body.commands || !Array.isArray(body.commands) || body.commands.length === 0) {
    throw new Error('Missing required field: commands (array of command names)');
  }

  const results: Record<string, any> = {};

  for (const cmd of body.commands) {
    const route = `/${cmd}`;
    const handler = handlers[route];
    if (!handler) {
      results[cmd] = { error: 'not_found', message: `Unknown command: ${cmd}` };
      continue;
    }

    const cmdBody = { ...body.args, fqn: body.fqn, ...(body.args?.[cmd] || {}) };
    try {
      results[cmd] = await handler(cmdBody, query);
    } catch (err: any) {
      results[cmd] = { error: 'failed', message: err.message };
    }
  }

  return { results };
}
