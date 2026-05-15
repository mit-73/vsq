<p align="center">
  <h1 align="center">vsq</h1>
  <p align="center">Semantic code navigation from the terminal — powered by VSCode Language Servers</p>
</p>

<p align="center">
  <code>vsq</code> gives you IDE-level code intelligence in the terminal. Find symbols, explore type hierarchies, trace call chains, read source, and refactor — all without leaving the command line.
</p>

---

## Why vsq?

Language servers (Pylance, TypeScript, Java, Go, Rust-Analyzer, etc.) already understand your code deeply — types, references, call graphs, diagnostics. But this intelligence is locked inside the editor UI.

**vsq** unlocks it:

- **AI agents** can navigate codebases semantically instead of grepping
- **Terminal workflows** get IDE-accurate symbol search, go-to-definition, and refactoring
- **Automation scripts** can query type hierarchies, find references, and check errors programmatically

It works with **any language** that has a VSCode language extension.

## How it works

```
Terminal                        VSCode
┌─────────┐  HTTP POST  ┌──────────────────┐     ┌─────────────────┐
│  vsq    │ ──────────► │  VSQ Extension   │ ──► │ Language Server │
│  CLI    │ ◄────────── │  (HTTP Server)   │ ◄── │ (Pylance, TS..) │
└─────────┘   JSON      └──────────────────┘     └─────────────────┘
```

A VSCode extension runs a local HTTP server. The `vsq` CLI sends requests and formats the responses. No custom language analysis — it delegates everything to the real language server running in VSCode.

## Quick start

### Easy

1) Download the .vsix file from the [latest release](https://github.com/mit-73/vsq/releases)
2) VSCode → Extensions → Install from VSIX...

### Building from source

1) Clone & build:
```bash
# From source
git clone git@github.com:mit-73/vsq.git && cd vsq
npm install && npm run build

# Package as .vsix
npm run package
```

2) VSCode → Extensions → Install from VSIX...

The extension activates on startup. The `vsq` CLI is automatically added to `PATH` in VSCode's integrated terminal.

### Verify

```bash
vsq status
```

```
Connecting to port 9742...
Workspace: open
  my-project: /home/user/projects/my-project
Symbol provider: active (42 symbols for test query)
Language extensions:
  ● ms-python.vscode-pylance
  ● vscode.typescript-language-features
```

### First commands

```bash
# Find a symbol
vsq find "UserService"

# Explore its structure
vsq type-info "UserService"

# Read a method's source
vsq source "UserService" "authenticate"

# Who calls it?
vsq callers "UserService" "authenticate"

# Get documentation (works for dependencies and SDK too)
vsq docs "UserService"
vsq docs "Intl" --member "DateTimeFormat"

# Full method analysis
vsq explain "UserService" "authenticate"

# Full type overview (structure, deps, tests, usage)
vsq explain "UserService"

# What breaks if I change this?
vsq impact "UserService" "authenticate"

# Workspace map
vsq map
```

## Commands

### Search & Navigation

| Command | Description |
|---------|-------------|
| `vsq find <pattern>` | Search symbols by name (supports globs: `*Service`) |
| `vsq type-info <fqn>` | Structural overview: fields, methods, supertypes |
| `vsq source <fqn> [member]` | Read source code of a type or member |

### References & Call Graph

| Command | Description |
|---------|-------------|
| `vsq references <fqn> [member]` | All references to a symbol |
| `vsq callers <fqn> [method]` | Incoming calls to a method, or all references to a type if method omitted |
| `vsq callees <fqn> <method>` | Outgoing calls from a method |
| `vsq deps <fqn>` | Import dependencies of a type |
| `vsq deps <fqn> --reverse` | Reverse dependencies (who imports this) |

### Type Hierarchy

| Command | Description |
|---------|-------------|
| `vsq subtypes <fqn>` | All subtypes / implementations |
| `vsq supertypes <fqn>` | All parent types |
| `vsq hierarchy <fqn>` | Full hierarchy tree (up and down) |
| `vsq implementors <fqn> <method>` | Implementations of an interface method |
| `vsq overrides <fqn>` | Overridden methods in a class |

### Analysis

| Command | Description |
|---------|-------------|
| `vsq explain <fqn> [method]` | Full context of a type or method (structure, deps, tests, callers) |
| `vsq errors [file]` | Compilation errors and diagnostics |
| `vsq tests <fqn> [method]` | Find related test files and methods |
| `vsq impact <fqn> [member]` | Impact analysis: callers, references, tests — all at once |
| `vsq grep <pattern> --semantic` | Find a symbol and all its references in one call |
| `vsq grep <pattern> --text` | Text search (like grep but respects .gitignore) |
| `vsq diff-scope <file1> [file2...]` | What symbols changed in files and what references them |
| `vsq docs <fqns...>` | Documentation + structure for any symbol (including dependencies/SDK) |

### Workspace

| Command | Description |
|---------|-------------|
| `vsq map` | Workspace overview: modules, types, structure |
| `vsq batch <fqns...> --commands type-info,deps,tests` | Run multiple commands on one or more symbols in a single request |

### Refactoring

| Command | Description |
|---------|-------------|
| `vsq rename <fqn> [member] <newName>` | Semantic rename across the codebase |
| `vsq format <file>` | Format a file using the language formatter |
| `vsq organize-imports <file>` | Sort and clean up imports |

## Flags

All commands support:

```
--json                 Raw JSON output (for scripting)
--compact              Minimal output (no alignment, no context)
--agent                LLM-optimized output (minimal tokens)
--limit N              Cap results at N items
--scope <main|test>    Filter to main code or test code only
--context N            Lines of context around each result (references, callers, errors)
--files-only           Only show unique file paths (references, grep)
```

### Environment variables

| Variable | Description |
|----------|-------------|
| `VSQ_PORT` | Override server port (skip auto-discovery) |
| `VSQ_AGENT=1` | Auto-enable `--agent`, `--compact`, and `--limit 50` for all commands |

## Multi-window support

Each VSCode window runs its own server. If the default port (`9742`) is busy, the extension automatically picks a free port. The CLI discovers the right server by matching your current directory to workspace folders.

```bash
# See all active servers
vsq status
```

```
Active servers: 2
  :9742 [backend] ← selected
  :9743 [frontend]
```

Override manually with `VSQ_PORT`:

```bash
VSQ_PORT=9743 vsq find "Component"
```

## Configuration

| Setting | Default | Description |
|---------|---------|-------------|
| `vsq.port` | `9742` | Preferred HTTP server port |

## For AI agents

vsq is designed to be used by AI coding agents (Copilot, Cursor, Aider, etc.) as a semantic code navigation tool. Key features for agents:

- **`vsq batch`** — run multiple commands on one or more symbols in one request (saves tool call overhead)
- **`vsq docs`** — documentation + structure for any symbol, including dependencies and SDK types
- **`vsq map`** — get a full workspace overview in one call (no need to explore file by file)
- **`vsq explain <Type>`** — structure, deps, tests, and usage count in one response
- **`vsq impact`** — know what breaks before refactoring
- **`vsq grep --semantic`** — find a symbol and all references without knowing the FQN first
- **`VSQ_AGENT=1`** — set env var to auto-enable `--agent`, `--compact`, `--limit 50`
- **`--agent`** flag — LLM-optimized output with minimal tokens
- **`--files-only`** — just file paths when details aren't needed yet
- **`--context N`** — inline surrounding code so you don't need follow-up `read_file` calls
- **Request cancellation** — if the agent disconnects, the server aborts in-flight work immediately

Add rules to your project via **AGENTS.md** (included in this repo).

## Requirements

- **VSCode** ≥ 1.80
- **Node.js** ≥ 18
- A **language extension** for your target language (Pylance, TypeScript, Java Language Support, etc.)

## License

MIT
