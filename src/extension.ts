import * as vscode from 'vscode';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { createServer } from './server';

let server: http.Server | undefined;
let serverInfoPath: string | undefined;

const SERVERS_DIR = path.join(os.homedir(), '.vsq', 'servers');

function getSessionId(): string {
  const folders = (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath).sort().join('|');
  return crypto.createHash('md5').update(folders || `pid-${process.pid}`).digest('hex').slice(0, 12);
}

function writeServerInfo(port: number) {
  const sessionId = getSessionId();
  fs.mkdirSync(SERVERS_DIR, { recursive: true });
  serverInfoPath = path.join(SERVERS_DIR, `${sessionId}.json`);

  const info = {
    port,
    pid: process.pid,
    workspaceFolders: (vscode.workspace.workspaceFolders || []).map(f => ({
      name: f.name,
      path: f.uri.fsPath,
    })),
    startedAt: new Date().toISOString(),
  };

  fs.writeFileSync(serverInfoPath, JSON.stringify(info, null, 2));
}

function removeServerInfo() {
  if (serverInfoPath) {
    try { fs.unlinkSync(serverInfoPath); } catch {}
    serverInfoPath = undefined;
  }
}

function cleanStaleServers() {
  try {
    if (!fs.existsSync(SERVERS_DIR)) return;
    for (const file of fs.readdirSync(SERVERS_DIR)) {
      const filePath = path.join(SERVERS_DIR, file);
      try {
        const info = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        // Check if the process is still alive
        try { process.kill(info.pid, 0); } catch {
          fs.unlinkSync(filePath);
        }
      } catch {
        try { fs.unlinkSync(filePath); } catch {}
      }
    }
  } catch {}
}

export function activate(context: vscode.ExtensionContext) {
  cleanStaleServers();

  const config = vscode.workspace.getConfiguration('vsq');
  const preferredPort = config.get<number>('port', 9742);

  server = createServer(preferredPort);

  // Try preferred port first; if busy, let OS assign a free one
  server.listen(preferredPort, '127.0.0.1', () => {
    const actualPort = (server!.address() as { port: number }).port;
    writeServerInfo(actualPort);
    if (actualPort !== preferredPort) {
      vscode.window.showInformationMessage(`VSQ server running on port ${actualPort} (${preferredPort} was busy)`);
    } else {
      vscode.window.showInformationMessage(`VSQ server running on port ${actualPort}`);
    }
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      // Retry on a random free port
      server!.listen(0, '127.0.0.1', () => {
        const actualPort = (server!.address() as { port: number }).port;
        writeServerInfo(actualPort);
        vscode.window.showInformationMessage(`VSQ server running on port ${actualPort} (${preferredPort} was busy)`);
      });
    } else {
      vscode.window.showErrorMessage(`VSQ server error: ${err.message}`);
    }
  });

  registerCli(context);

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('vsq.port')) {
        const newPort = vscode.workspace.getConfiguration('vsq').get<number>('port', 9742);
        vscode.window.showInformationMessage(
          `VSQ: Port changed to ${newPort}. Restart VSCode to apply.`
        );
      }
    })
  );

  context.subscriptions.push({
    dispose: () => {
      removeServerInfo();
      server?.close();
    },
  });
}

export function deactivate() {
  removeServerInfo();
  server?.close();
}

function registerCli(context: vscode.ExtensionContext) {
  const cliSource = path.join(context.extensionPath, 'dist', 'cli', 'vsq.js');
  const isWindows = process.platform === 'win32';
  const binDir = isWindows
    ? path.join(os.homedir(), '.vsq', 'bin')
    : path.join(os.homedir(), '.local', 'bin');
  const binPath = path.join(binDir, isWindows ? 'vsq.cmd' : 'vsq');

  try {
    fs.mkdirSync(binDir, { recursive: true });

    const script = isWindows
      ? `@echo off\r\nnode "${cliSource}" %*\r\n`
      : `#!/bin/sh\nexec node "${cliSource}" "$@"\n`;

    fs.writeFileSync(binPath, script, { mode: 0o755 });

    // Inject binDir into PATH for all integrated terminals automatically
    const envCollection = context.environmentVariableCollection;
    envCollection.prepend('PATH', binDir + path.delimiter);
  } catch (err: any) {
    console.error('VSQ: Failed to register CLI:', err.message);
  }
}
