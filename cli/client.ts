import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const DEFAULT_PORT = 9742;
const DEFAULT_HOST = '127.0.0.1';
const SERVERS_DIR = path.join(os.homedir(), '.vsq', 'servers');

export interface RequestOptions {
  endpoint: string;
  body: Record<string, any>;
  compact?: boolean;
  limit?: number;
  scope?: string;
  context?: number;
  filesOnly?: boolean;
  agent?: boolean;
  timeout?: number;
}

interface ServerInfo {
  port: number;
  pid: number;
  workspaceFolders: { name: string; path: string }[];
  startedAt: string;
}

function readServerInfoFiles(): ServerInfo[] {
  try {
    if (!fs.existsSync(SERVERS_DIR)) return [];
    const files = fs.readdirSync(SERVERS_DIR).filter(f => f.endsWith('.json'));
    const servers: ServerInfo[] = [];
    for (const file of files) {
      try {
        const info: ServerInfo = JSON.parse(fs.readFileSync(path.join(SERVERS_DIR, file), 'utf-8'));
        // Check if the process is still alive
        try { process.kill(info.pid, 0); servers.push(info); } catch {
          // Stale file — process is dead, clean up
          try { fs.unlinkSync(path.join(SERVERS_DIR, file)); } catch {}
        }
      } catch {}
    }
    return servers;
  } catch {
    return [];
  }
}

function discoverPort(): number {
  // 1. Explicit env var or --port always wins
  const envPort = parseInt(process.env.VSQ_PORT || '', 10);
  if (envPort > 0) return envPort;

  // 2. Read server registry and match by cwd
  const servers = readServerInfoFiles();
  if (servers.length === 0) return DEFAULT_PORT;
  if (servers.length === 1) return servers[0].port;

  // Multiple servers — find the one whose workspace contains cwd
  const cwd = process.cwd();
  for (const s of servers) {
    for (const folder of s.workspaceFolders) {
      if (cwd.startsWith(folder.path)) {
        return s.port;
      }
    }
  }

  // No workspace match — return the most recently started
  servers.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  return servers[0].port;
}

export function getPort(): number {
  return discoverPort();
}

export function listServers(): ServerInfo[] {
  return readServerInfoFiles();
}

// Heavy endpoints that may take longer on large codebases
const ENDPOINT_TIMEOUTS: Record<string, number> = {
  '/map': 300_000,       // 5 min — scans all workspace files
  '/batch': 120_000,     // 2 min — runs multiple commands
  '/impact': 120_000,    // 2 min — references + callers + tests
  '/explain': 60_000,    // 1 min — source + callers + callees
  '/diff-scope': 120_000, // 2 min — symbols + references for multiple files
  '/grep': 60_000,       // 1 min — symbol search + references
};
const DEFAULT_TIMEOUT = 30_000;

function getTimeout(endpoint: string, explicit?: number): number {
  if (explicit !== undefined && explicit > 0) return explicit;
  return ENDPOINT_TIMEOUTS[endpoint] || DEFAULT_TIMEOUT;
}

export async function request(opts: RequestOptions): Promise<any> {
  const port = getPort();
  const params = new URLSearchParams();
  if (opts.compact) params.set('compact', 'true');
  if (opts.limit !== undefined) params.set('limit', String(opts.limit));
  if (opts.scope) params.set('scope', opts.scope);
  if (opts.context !== undefined) params.set('context', String(opts.context));
  if (opts.filesOnly) params.set('filesOnly', 'true');
  if (opts.agent) params.set('agent', 'true');

  const qs = params.toString();
  const path = opts.endpoint + (qs ? `?${qs}` : '');
  const bodyStr = JSON.stringify(opts.body);

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: DEFAULT_HOST,
        port,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr),
        },
        timeout: getTimeout(opts.endpoint, opts.timeout),
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf-8');
          try {
            const json = JSON.parse(raw);
            resolve(json);
          } catch {
            reject(new Error(`Invalid JSON response: ${raw.substring(0, 200)}`));
          }
        });
      }
    );

    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED') {
        reject(new Error(`VSQ server is not running on port ${port}. Open VSCode with the VSQ extension.`));
      } else {
        reject(err);
      }
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });

    req.write(bodyStr);
    req.end();
  });
}
