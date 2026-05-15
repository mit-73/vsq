import * as http from 'http';
import { handlers } from './handlers';
import { QueryParams, HandlerContext } from './types';

export function createServer(port: number): http.Server {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');

    if (req.method !== 'POST') {
      res.writeHead(405);
      res.end(JSON.stringify({ ok: false, error: 'method_not_allowed' }));
      return;
    }

    const url = new URL(req.url || '/', `http://localhost:${port}`);
    const route = url.pathname;

    const query: QueryParams = {
      compact: url.searchParams.get('compact') === 'true',
      limit: url.searchParams.has('limit')
        ? parseInt(url.searchParams.get('limit')!, 10)
        : undefined,
      scope: (url.searchParams.get('scope') as QueryParams['scope']) || undefined,
      context: url.searchParams.has('context')
        ? parseInt(url.searchParams.get('context')!, 10)
        : undefined,
      filesOnly: url.searchParams.get('filesOnly') === 'true',
      agent: url.searchParams.get('agent') === 'true',
    };

    let body: any;
    try {
      body = await readBody(req);
    } catch {
      res.writeHead(400);
      res.end(JSON.stringify({ ok: false, error: 'invalid_body', message: 'Invalid JSON body' }));
      return;
    }

    const handler = handlers[route];
    if (!handler) {
      res.writeHead(404);
      res.end(
        JSON.stringify({ ok: false, error: 'not_found', message: `Unknown endpoint: ${route}` })
      );
      return;
    }

    // Create abort controller — cancels handler work when client disconnects
    const controller = new AbortController();
    const onClose = () => controller.abort();
    req.on('close', onClose);

    const context: HandlerContext = { signal: controller.signal };

    try {
      const data = await handler(body, query, context);
      if (controller.signal.aborted) return; // client already gone
      if (data && data.error === 'ambiguous') {
        res.writeHead(400);
        res.end(JSON.stringify({ ok: false, ...data }));
      } else {
        res.writeHead(200);
        res.end(JSON.stringify({ ok: true, data }));
      }
    } catch (err: any) {
      if (controller.signal.aborted) return; // client disconnected, don't bother responding
      res.writeHead(500);
      res.end(
        JSON.stringify({ ok: false, error: 'internal', message: err.message || String(err) })
      );
    } finally {
      req.removeListener('close', onClose);
    }
  });

  return server;
}

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}
