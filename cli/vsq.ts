import { Command } from 'commander';
import { request, listServers, getPort } from './client';
import { formatters, formatError } from './formatters';

const program = new Command();

program
  .name('vsq')
  .description('Semantic CLI for code navigation via VSCode Language API')
  .version('0.0.1');

// Global options
function addGlobalOpts(cmd: Command): Command {
  return cmd
    .option('--json', 'Output raw JSON')
    .option('--compact', 'Minimal output')
    .option('--agent', 'LLM-optimized output (minimal tokens)')
    .option('--limit <n>', 'Max results', parseInt)
    .option('--scope <scope>', 'Filter by scope: main|test')
    .option('--context <n>', 'Lines of context around each result', parseInt)
    .option('--files-only', 'Only show unique file paths');
}

interface GlobalOpts {
  json?: boolean;
  compact?: boolean;
  agent?: boolean;
  limit?: number;
  scope?: string;
  context?: number;
  filesOnly?: boolean;
}

/** Apply VSQ_AGENT=1 env var defaults: auto-enable --agent and --limit if not set */
function applyAgentDefaults(opts: GlobalOpts): GlobalOpts {
  if (process.env.VSQ_AGENT === '1' || process.env.VSQ_AGENT === 'true') {
    return {
      ...opts,
      agent: opts.agent !== undefined ? opts.agent : true,
      compact: opts.compact !== undefined ? opts.compact : true,
      limit: opts.limit !== undefined ? opts.limit : 50,
    };
  }
  return opts;
}

async function run(command: string, body: Record<string, any>, opts: GlobalOpts) {
  opts = applyAgentDefaults(opts);
  try {
    const response = await request({
      endpoint: `/${command}`,
      body,
      compact: opts.compact || opts.agent,
      limit: opts.limit,
      scope: opts.scope,
      context: opts.context,
      filesOnly: opts.filesOnly,
      agent: opts.agent,
    });

    if (opts.json) {
      console.log(JSON.stringify(response, null, 2));
      return;
    }

    if (!response.ok) {
      console.error(formatError(response));
      process.exit(1);
    }

    const formatter = formatters[command];
    if (formatter) {
      console.log(formatter(response.data, !!opts.compact));
    } else {
      console.log(JSON.stringify(response.data, null, 2));
    }
  } catch (err: any) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

// --- Commands ---

addGlobalOpts(
  program
    .command('find <pattern>')
    .description('Search symbols by name')
    .option('--kind <kind>', 'Filter by kind: Class|Interface|Enum|Method|Field')
).action((pattern: string, opts: GlobalOpts & { kind?: string }) => {
  run('find', { pattern, kind: opts.kind }, opts);
});

addGlobalOpts(
  program
    .command('type-info <fqn>')
    .description('Structural overview of a type')
    .option('--public', 'Only public members')
    .option('--inherited', 'Include inherited members')
).action((fqn: string, opts: GlobalOpts & { public?: boolean; inherited?: boolean }) => {
  run('type-info', { fqn, public: opts.public, inherited: opts.inherited }, opts);
});

addGlobalOpts(
  program
    .command('source <fqn> [member]')
    .description('Source code of a type or member')
).action((fqn: string, member: string | undefined, opts: GlobalOpts) => {
  run('source', { fqn, member }, opts);
});

addGlobalOpts(
  program
    .command('references <fqn> [member]')
    .description('All references to a type or member')
).action((fqn: string, member: string | undefined, opts: GlobalOpts) => {
  run('references', { fqn, member }, opts);
});

addGlobalOpts(
  program
    .command('implementors <fqn> <method>')
    .description('Implementations of an interface method')
).action((fqn: string, method: string, opts: GlobalOpts) => {
  run('implementors', { fqn, method }, opts);
});

addGlobalOpts(
  program
    .command('subtypes <fqn>')
    .description('All subtypes / implementations')
).action((fqn: string, opts: GlobalOpts) => {
  run('subtypes', { fqn }, opts);
});

addGlobalOpts(
  program
    .command('supertypes <fqn>')
    .description('All supertypes')
).action((fqn: string, opts: GlobalOpts) => {
  run('supertypes', { fqn }, opts);
});

addGlobalOpts(
  program
    .command('hierarchy <fqn>')
    .description('Full type hierarchy (up and down)')
).action((fqn: string, opts: GlobalOpts) => {
  run('hierarchy', { fqn }, opts);
});

addGlobalOpts(
  program
    .command('callers <fqn> [method]')
    .description('Who calls this method (or who uses this type)')
).action((fqn: string, method: string | undefined, opts: GlobalOpts) => {
  run('callers', { fqn, method }, opts);
});

addGlobalOpts(
  program
    .command('callees <fqn> <method>')
    .description('What this method calls')
).action((fqn: string, method: string, opts: GlobalOpts) => {
  run('callees', { fqn, method }, opts);
});

addGlobalOpts(
  program
    .command('errors [file]')
    .description('Compilation errors')
    .option('--warnings', 'Include warnings')
    .option('--count', 'Only show count')
).action((file: string | undefined, opts: GlobalOpts & { warnings?: boolean; count?: boolean }) => {
  run('errors', { file, warnings: opts.warnings, count: opts.count }, opts);
});

addGlobalOpts(
  program
    .command('rename <fqn> [member] <newName>')
    .description('Semantic rename')
).action((fqn: string, memberOrNewName: string, newNameOrOpts: string | GlobalOpts, maybeOpts?: GlobalOpts) => {
  // Handle 2 or 3 positional args
  let member: string | undefined;
  let newName: string;
  let opts: GlobalOpts;

  if (typeof newNameOrOpts === 'string') {
    // 3 args: fqn member newName
    member = memberOrNewName;
    newName = newNameOrOpts;
    opts = maybeOpts || {};
  } else {
    // 2 args: fqn newName (rename the type itself)
    newName = memberOrNewName;
    opts = newNameOrOpts || {};
  }

  run('rename', { fqn, member, newName }, opts);
});

addGlobalOpts(
  program
    .command('format <file>')
    .description('Format a file')
).action((file: string, opts: GlobalOpts) => {
  run('format', { file }, opts);
});

addGlobalOpts(
  program
    .command('organize-imports <file>')
    .description('Organize imports in a file')
).action((file: string, opts: GlobalOpts) => {
  run('organize-imports', { file }, opts);
});

addGlobalOpts(
  program
    .command('explain <fqn> [method]')
    .description('Full context of a type or method')
).action((fqn: string, method: string | undefined, opts: GlobalOpts) => {
  run('explain', { fqn, method }, opts);
});

addGlobalOpts(
  program
    .command('overrides <fqn>')
    .description('Overridden methods in a class')
    .option('--missing', 'Show unimplemented abstract methods')
).action((fqn: string, opts: GlobalOpts & { missing?: boolean }) => {
  run('overrides', { fqn, missing: opts.missing }, opts);
});

addGlobalOpts(
  program
    .command('deps <fqn>')
    .description('Dependencies (imports) of a type')
    .option('--reverse', 'Show reverse dependencies')
).action((fqn: string, opts: GlobalOpts & { reverse?: boolean }) => {
  run('deps', { fqn, reverse: opts.reverse }, opts);
});

addGlobalOpts(
  program
    .command('tests <fqn> [method]')
    .description('Find tests for a type or method')
).action((fqn: string, method: string | undefined, opts: GlobalOpts) => {
  run('tests', { fqn, method }, opts);
});

program
  .command('status')
  .description('Check VSQ server status and workspace info')
  .option('--json', 'Output raw JSON')
  .action(async (opts: { json?: boolean }) => {
    try {
      const servers = listServers();
      const port = getPort();

      if (!opts.json) {
        if (servers.length > 1) {
          console.log(`Active servers: ${servers.length}`);
          for (const s of servers) {
            const marker = s.port === port ? ' ← selected' : '';
            const folders = s.workspaceFolders.map(f => f.name).join(', ') || 'no workspace';
            console.log(`  :${s.port} [${folders}]${marker}`);
          }
          console.log();
        }
        console.log(`Connecting to port ${port}...`);
      }

      const response = await request({ endpoint: '/status', body: {} });
      if (opts.json) {
        console.log(JSON.stringify({ ...response, _servers: servers, _selectedPort: port }, null, 2));
        return;
      }
      if (!response.ok) {
        console.error(formatError(response));
        process.exit(1);
      }
      const d = response.data;
      console.log(`Workspace: ${d.hasWorkspace ? 'open' : 'NO WORKSPACE OPEN'}`);
      if (d.workspaceFolders?.length > 0) {
        for (const f of d.workspaceFolders) {
          console.log(`  ${f.name}: ${f.path}`);
        }
      }
      console.log(`Symbol provider: ${d.symbolProviderActive ? 'active' : 'NOT ACTIVE'} (${d.symbolCount} symbols for test query)`);
      if (d.languageExtensions?.length > 0) {
        console.log(`Language extensions:`);
        for (const e of d.languageExtensions) {
          console.log(`  ${e.active ? '●' : '○'} ${e.id}`);
        }
      } else {
        console.log(`Language extensions: NONE INSTALLED`);
      }
    } catch (err: any) {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    }
  });

// --- New commands ---

addGlobalOpts(
  program
    .command('batch <fqns...>')
    .description('Run multiple commands on one or more symbols in a single request')
    .requiredOption('--commands <cmds>', 'Comma-separated commands: type-info,deps,tests')
).action((fqns: string[], opts: GlobalOpts & { commands: string }) => {
  const commands = opts.commands.split(',').map(c => c.trim());
  if (fqns.length === 1) {
    run('batch', { fqn: fqns[0], commands }, opts);
  } else {
    run('batch', { fqns, commands }, opts);
  }
});

addGlobalOpts(
  program
    .command('map')
    .description('Workspace overview: modules, types, structure')
    .option('--depth <n>', 'Directory grouping depth', parseInt)
    .option('--module <name>', 'Filter to a specific module/directory')
).action((opts: GlobalOpts & { depth?: number; module?: string }) => {
  run('map', { depth: opts.depth, module: opts.module }, opts);
});

addGlobalOpts(
  program
    .command('impact <fqn> [member]')
    .description('Impact analysis: what breaks if this changes')
).action((fqn: string, member: string | undefined, opts: GlobalOpts) => {
  run('impact', { fqn, member }, opts);
});

addGlobalOpts(
  program
    .command('diff-scope <files...>')
    .description('Scope of changes: symbols defined in files and what references them')
).action((files: string[], opts: GlobalOpts) => {
  run('diff-scope', { files }, opts);
});

addGlobalOpts(
  program
    .command('grep <pattern>')
    .description('Semantic grep: find symbol + all references. Falls back to text search if no symbols match.')
    .option('--semantic', 'Also find all references (not just symbol matches)')
    .option('--text', 'Force text search mode (like grep but respects .gitignore)')
    .option('--include <glob>', 'File glob to search within (e.g. "src/**/*.ts")')
).action((pattern: string, opts: GlobalOpts & { semantic?: boolean; text?: boolean; include?: string }) => {
  run('grep', { pattern, semantic: opts.semantic, text: opts.text, include: opts.include }, opts);
});

addGlobalOpts(
  program
    .command('docs <fqns...>')
    .description('Documentation + structure for any symbol (including dependencies and SDK)')
    .option('--member <name>', 'Look up a specific member within the type')
    .option('--file <path>', 'Disambiguate by file path when multiple symbols match')
).action((fqns: string[], opts: GlobalOpts & { member?: string; file?: string }) => {
  if (fqns.length === 1) {
    run('docs', { fqn: fqns[0], member: opts.member, file: opts.file }, opts);
  } else {
    run('docs', { fqns, member: opts.member, file: opts.file }, opts);
  }
});

program.parse();
