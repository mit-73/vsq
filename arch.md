# Architecture

This document describes the design, internals, and data flow of vsq — a system that exposes VSCode's Language Server Protocol (LSP) intelligence as an HTTP API with a CLI frontend.

## Table of contents

- [Core idea](#core-idea)
- [System architecture](#system-architecture)
- [Project structure](#project-structure)
- [Extension lifecycle](#extension-lifecycle)
- [HTTP server](#http-server)
- [Handler system](#handler-system)
- [Symbol resolution](#symbol-resolution)
- [CLI](#cli)
- [Multi-window support](#multi-window-support)
- [Language agnostic design](#language-agnostic-design)
- [VSCode APIs used](#vscode-apis-used)

---

## Core idea

VSCode language extensions (Pylance, TypeScript Language Features, Java Language Support, etc.) provide deep semantic understanding of code through the Language Server Protocol. They know about types, references, call hierarchies, diagnostics, and more. But this intelligence is only accessible through the VSCode editor UI.

vsq bridges this gap by:

1. Running an HTTP server **inside** the VSCode extension host process
2. Translating HTTP requests into VSCode API calls (`vscode.commands.executeCommand`)
3. Returning structured JSON responses
4. Providing a CLI that formats these responses for human or agent consumption

The key insight: **we do zero language analysis ourselves**. All semantic intelligence comes from the language servers already running in VSCode. vsq is a thin bridge.

## System architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                           Terminal / Agent                          │
│                                                                     │
│   vsq find "UserService"                                            │
│   vsq callers "UserService" "authenticate"                          │
│   vsq explain "UserService" "authenticate" --json                   │
│                                                                     │
│   ┌──────────────────────────────────────────────────────────────┐  │
│   │  CLI (cli/vsq.ts)                                            │  │
│   │  - Parses args via commander.js                              │  │
│   │  - Sends HTTP POST to localhost:{port}                       │  │
│   │  - Formats JSON response → text or passes through --json     │  │
│   └──────────────────────┬───────────────────────────────────────┘  │
└──────────────────────────┼──────────────────────────────────────────┘
                           │ HTTP POST (JSON body)
                           ▼
┌──────────────────────────────────────────────────────────────────────┐
│                      VSCode Extension Host                           │
│                                                                      │
│   ┌───────────────────────────────────────────────────────────────┐  │
│   │  HTTP Server (src/server.ts)                                  │  │
│   │  - node:http, listens on 127.0.0.1:{port}                     │  │
│   │  - POST-only, JSON body, routes to handlers                   │  │
│   │  - Wraps responses: { ok: true, data } | { ok: false, error } │  │
│   └──────────────────────┬────────────────────────────────────────┘  │
│                          │                                           │
│   ┌──────────────────────▼────────────────────────────────────────┐  │
│   │  Handlers (src/handlers/*.ts)                                 │  │
│   │  25 endpoint handlers, each an async function                 │  │
│   │  - Receives parsed JSON body + query params                   │  │
│   │  - Calls VSCode API (executeCommand, diagnostics, etc.)       │  │
│   │  - Returns structured data or AmbiguousResult                 │  │
│   └──────────────────────┬────────────────────────────────────────┘  │
│                          │                                           │
│   ┌──────────────────────▼────────────────────────────────────────┐  │
│   │  VSCode Extension API                                         │  │
│   │  vscode.commands.executeCommand(...)                          │  │
│   └──────────────────────┬────────────────────────────────────────┘  │
│                          │ LSP                                       │
│   ┌──────────────────────▼────────────────────────────────────────┐  │
│   │  Language Server (Pylance, tsserver, jdtls, gopls, etc.)      │  │
│   │  - Runs as a child process managed by the language extension  │  │
│   │  - Provides symbols, references, diagnostics, call hierarchy  │  │
│   └───────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

## Project structure

```
vsc-api/
├── src/                      # Extension source (runs in VSCode)
│   ├── extension.ts          # Entry point: activate/deactivate, server startup
│   ├── server.ts             # HTTP server (node:http)
│   ├── types.ts              # Shared types (QueryParams, HandlerContext, applyFilters)
│   ├── handlers/             # One file per endpoint
│   │   ├── index.ts          # Route → handler mapping
│   │   ├── find.ts           # /find
│   │   ├── typeInfo.ts       # /type-info
│   │   ├── source.ts         # /source
│   │   ├── references.ts     # /references
│   │   ├── implementors.ts   # /implementors
│   │   ├── subtypes.ts       # /subtypes
│   │   ├── supertypes.ts     # /supertypes
│   │   ├── hierarchy.ts      # /hierarchy
│   │   ├── callers.ts        # /callers
│   │   ├── callees.ts        # /callees
│   │   ├── errors.ts         # /errors
│   │   ├── rename.ts         # /rename
│   │   ├── format.ts         # /format
│   │   ├── organizeImports.ts# /organize-imports
│   │   ├── explain.ts        # /explain
│   │   ├── overrides.ts      # /overrides
│   │   ├── deps.ts           # /deps
│   │   ├── tests.ts          # /tests
│   │   ├── status.ts         # /status
│   │   ├── batch.ts          # /batch
│   │   ├── map.ts            # /map
│   │   ├── impact.ts         # /impact
│   │   ├── diffScope.ts      # /diff-scope
│   │   ├── grep.ts           # /grep
│   │   └── docs.ts           # /docs
│   └── utils/                # Shared utilities
│       ├── resolve.ts        # FQN → URI + Position resolution
│       ├── symbols.ts        # DocumentSymbol helpers
│       ├── visibility.ts     # Visibility modifier detection
│       └── imports.ts        # Multi-language import extraction
├── cli/                      # CLI source (runs in terminal)
│   ├── vsq.ts                # Commander.js entry point, all commands
│   ├── client.ts             # HTTP client + server discovery
│   └── formatters.ts         # JSON → text formatters for each command
├── dist/                     # Build output (esbuild)
│   ├── extension.js          # Bundled extension
│   └── cli/
│       └── vsq.js            # Bundled CLI (with #!/usr/bin/env node shebang)
├── package.json              # Extension manifest + npm config
├── tsconfig.json             # TypeScript config (strict, ES2020, commonjs)
├── esbuild.js                # Build script (two entry points)
├── AGENTS.md                 # AI agent usage instructions
└── .vscodeignore             # Files excluded from .vsix package
```

## Extension lifecycle

### Activation

The extension activates on `onStartupFinished` (as early as possible, but after VSCode is ready).

**`activate()` does:**

1. **Clean stale server registrations** — removes `~/.vsq/servers/*.json` files whose PIDs are dead
2. **Start HTTP server** — tries the configured port (default 9742). If `EADDRINUSE`, retries with port `0` (OS-assigned free port)
3. **Write server info** — saves `{ port, pid, workspaceFolders, startedAt }` to `~/.vsq/servers/<hash>.json`
4. **Register CLI** — creates a shell wrapper script at `~/.local/bin/vsq` that delegates to `node <extensionPath>/dist/cli/vsq.js`
5. **Inject PATH** — uses `context.environmentVariableCollection.prepend('PATH', ...)` so all VSCode integrated terminals automatically have `vsq` in PATH without manual `export`

### Deactivation

`deactivate()` closes the HTTP server and removes the server info file from `~/.vsq/servers/`.

### Session identity

Each VSCode window gets a deterministic session ID computed as:
```
MD5(sorted workspace folder paths).slice(0, 12)
```

This ensures the same workspace always maps to the same server info file, regardless of window restarts.

## HTTP server

The server (`src/server.ts`) is built on `node:http` with no framework dependencies.

### Request flow

```
POST /{command}?compact=true&limit=10&scope=main
Content-Type: application/json

{ "fqn": "UserService", "member": "authenticate" }
```

1. **Method check** — only POST is accepted (405 otherwise)
2. **URL parsing** — extracts route and query parameters
3. **Body parsing** — reads and parses JSON body
4. **Route dispatch** — looks up handler in the `handlers` map
5. **Abort controller** — creates an `AbortController` per request, aborts on client disconnect (`req.on('close')`)
6. **Handler execution** — calls the async handler with `(body, queryParams, context)` where `context` carries the `AbortSignal`
7. **Response wrapping** — wraps result in `{ ok: true, data }` or error envelope. If the signal is aborted (client disconnected), no response is sent

### Request cancellation

The server creates an `AbortController` for each incoming request. When the client disconnects (e.g., agent times out), the controller aborts. Handlers check `checkAborted(signal)` periodically and throw if cancelled. Long-running handlers like `/map` also call `yieldToEventLoop()` between batches to avoid blocking the extension host event loop.

```typescript
interface HandlerContext {
  signal: AbortSignal;
}
```

### Response envelope

Success:
```json
{
  "ok": true,
  "data": { ... }
}
```

Error:
```json
{
  "ok": false,
  "error": "ambiguous",
  "message": "Multiple types match \"OrderService\"",
  "candidates": [
    { "fqn": "com.app.services.OrderService", "file": "src/services/OrderService.java", "line": 15 },
    { "fqn": "com.app.external.OrderService", "file": "src/external/OrderService.java", "line": 8 }
  ]
}
```

### Query parameters

| Parameter | Type | Effect |
|-----------|------|--------|
| `compact` | boolean | Hint to handlers to return minimal data |
| `limit` | number | Cap result arrays at N items |
| `scope` | `main` \| `test` | Filter results by test/main file paths |
| `context` | number | Include N lines of surrounding source code with each result |
| `filesOnly` | boolean | Return only unique file paths instead of detailed results |
| `agent` | boolean | LLM-optimized mode (implies compact, minimizes token usage) |

`compact`, `limit`, and `scope` are applied by the `applyFilters()` utility in `src/types.ts`. `context` and `filesOnly` are handled directly by the `references`, `callers`, `errors`, and `grep` handlers.

## Handler system

Each handler is an async function with the signature:

```typescript
type Handler = (body: any, query: QueryParams, context?: HandlerContext) => Promise<any>;
```

Handlers are registered in `src/handlers/index.ts` as a route map:

```typescript
export const handlers: Record<string, Handler> = {
  '/find': handleFind,
  '/type-info': handleTypeInfo,
  '/source': handleSource,
  // ... 26 total
};
```

### Handler categories

#### Symbol discovery
- **`/find`** — `executeWorkspaceSymbolProvider` with pattern matching and kind filtering
- **`/type-info`** — Resolves a type, reads its DocumentSymbol tree, extracts members with visibility, kind, line numbers, and optionally inherited members
- **`/source`** — Reads the source text of a resolved symbol's range from the document

#### Reference navigation
- **`/references`** — `executeReferenceProvider` on a resolved symbol position
- **`/implementors`** — Combines type hierarchy (`vscode.provideSubtypes`) with method matching to find all implementations of an interface method
- **`/callers`** — When method is provided: `vscode.prepareCallHierarchy` + `vscode.provideIncomingCalls`. When method is omitted: falls back to `executeReferenceProvider` to find all references to the type itself
- **`/callees`** — `vscode.prepareCallHierarchy` + `vscode.provideOutgoingCalls`

#### Type hierarchy
- **`/subtypes`** — Recursively walks `vscode.provideSubtypes` (depth limit: 10)
- **`/supertypes`** — Recursively walks `vscode.provideSupertypes`
- **`/hierarchy`** — Combines both directions into a single response with a tree structure

#### Analysis
- **`/explain`** — Two modes: (1) **method-level** — aggregates source code, parameter types, return type, callers, and callees; (2) **type-level** (no method) — aggregates structure, fields, methods, deps, tests, and reference count into a single response
- **`/errors`** — Reads `vscode.languages.getDiagnostics()`, optionally filtered by file, with warning inclusion toggle
- **`/tests`** — Searches for test files by naming convention (Test/Tests/IT/Spec suffixes) and cross-references with the `executeReferenceProvider`
- **`/deps`** — Extracts imports via API-first approach (DocumentSymbol + DefinitionProvider) with language-specific regex fallback, classifies as project or library
- **`/overrides`** — Compares class methods against supertype methods to find overrides. `--missing` shows unimplemented abstract methods

#### Refactoring
- **`/rename`** — `executeRenameProvider` to compute a WorkspaceEdit, then applies it
- **`/format`** — `executeFormatDocumentProvider` then saves
- **`/organize-imports`** — Executes the `SourceOrganizeImports` code action kind

#### Agent-optimized
- **`/batch`** — Runs multiple handlers on one or more FQNs in a single request. Single-FQN mode: `{ fqn, commands: ["type-info", "deps"] }` → results keyed by command. Multi-FQN mode: `{ fqns: ["A", "B"], commands: ["type-info"] }` → results keyed by FQN then command. Saves multiple HTTP round-trips.
- **`/map`** — Workspace overview: discovers all types, groups by directory at configurable depth, includes member counts. Supports `--module` filter.
- **`/impact`** — Pre-refactoring analysis: gathers references (files-only), callers, and tests for a symbol in parallel. Returns affected files, callers grouped by file, and a summary.
- **`/diff-scope`** — Accepts a list of changed files, finds all symbols defined in them, then traces references to find affected files and tests to run.
- **`/grep`** — Semantic grep: resolves a text pattern to a symbol via workspace symbol provider, then optionally gathers all references. Combines `find` + `references` in one call. Supports `--text` for plain text search (respects .gitignore) and `--include` for file glob filtering. Falls back to text search automatically when no symbols match.

#### Documentation
- **`/docs`** — Documentation + structure for any symbol, including dependency and SDK types. Multi-layer resolution: (1) project symbols via `resolve()`, (2) dependency symbols via workspace symbol provider + definition provider, (3) built-in types via usage-site hover. Supports multi-FQN mode, `--member` for specific member lookup, `--file` for disambiguation. Returns documentation (from hover/doc comments), members (fields, constructors, methods), supertypes, and relationships (reference count, caller count).

#### Diagnostics
- **`/status`** — Returns workspace folders, symbol provider health check, symbol count, and list of installed language extensions with activation state

## Symbol resolution

The `resolve()` function (`src/utils/resolve.ts`) is the foundation of most handlers. It converts a fully qualified name (FQN) string into a concrete file position.

### Resolution algorithm

```
Input: fqn = "com.app.OrderService", member = "createOrder"

1. Split FQN, extract short name: "OrderService"
2. executeWorkspaceSymbolProvider("OrderService")
3. Match results against full FQN (containerName.name === fqn)
4. If no FQN match → fallback to short name match
   - If multiple matches → return AmbiguousResult with candidates
   - If single match → use it
5. If member requested:
   - executeDocumentSymbolProvider(uri)
   - Find class symbol, then find member within children
   - Return member's position and range

Output: { uri, position, range, kind, name, containerName, detail }
```

### Ambiguity handling

When multiple symbols match an FQN, the handler returns an error with candidates instead of guessing:

```json
{
  "error": "ambiguous",
  "message": "Multiple types match \"OrderService\"",
  "candidates": [
    { "fqn": "com.app.services.OrderService", "file": "src/services/OrderService.java", "line": 15 },
    { "fqn": "com.app.external.OrderService", "file": "src/external/OrderService.java", "line": 8 }
  ]
}
```

The user/agent can then retry with the more specific FQN.

### ResolvedSymbol

```typescript
interface ResolvedSymbol {
  uri: vscode.Uri;         // File URI
  position: vscode.Position; // Cursor position for API calls
  range: vscode.Range;       // Full range (for source extraction)
  kind: vscode.SymbolKind;   // Class, Method, Field, etc.
  name: string;              // Short name
  containerName: string;     // Parent name / namespace
  detail?: string;           // LSP detail string (type info, modifiers)
}
```

## CLI

The CLI (`cli/vsq.ts`) is a thin client built with commander.js. It is bundled by esbuild into a single file (`dist/cli/vsq.js`) with a shebang header.

### Agent defaults

Setting `VSQ_AGENT=1` environment variable auto-enables `--agent`, `--compact`, and `--limit 50` for all commands. Individual flags can still override these defaults.

### Data flow

```
1. Parse args (commander.js)
2. Apply agent defaults if VSQ_AGENT=1
3. Build JSON body from positional args + flags
4. Send HTTP POST to localhost:{discovered_port}
5. Receive JSON response
6. If --json: print raw JSON
7. Else: run through the appropriate formatter
8. Exit 0 (success) or 1 (error)
```

### Dynamic timeouts

The CLI uses per-endpoint timeouts to handle heavy operations on large codebases:

| Endpoint | Timeout |
|----------|--------|
| `/map` | 5 min |
| `/batch`, `/impact`, `/diff-scope` | 2 min |
| `/explain`, `/grep` | 1 min |
| All others | 30 sec |

### Formatters

Each command has a dedicated formatter (`cli/formatters.ts`) that converts JSON data to aligned, readable text output. Features:

- **Column alignment** — `align()` helper pads columns for tabular output
- **Tree rendering** — `hierarchy` command renders a tree with `├──` and `└──` connectors
- **Compact mode** — strips alignment and extra whitespace for minimal output (useful for AI agents that want to save tokens)
- **Visibility symbols** — `+` public, `-` private, `#` protected, `~` package/default

### Server discovery

The CLI automatically finds the right server port (see [Multi-window support](#multi-window-support)). Priority:

1. `VSQ_PORT` environment variable (explicit override)
2. Match current working directory against workspace folders in `~/.vsq/servers/*.json`
3. Most recently started server (fallback)

## Multi-window support

Multiple VSCode windows can run simultaneously, each with its own workspace and language servers. vsq handles this with a server registry.

### Server registry

Location: `~/.vsq/servers/`

Each active VSCode window writes a JSON file:

```
~/.vsq/servers/a1b2c3d4e5f6.json
```

```json
{
  "port": 9742,
  "pid": 12345,
  "workspaceFolders": [
    { "name": "backend", "path": "/home/user/projects/backend" }
  ],
  "startedAt": "2026-03-12T10:00:00.000Z"
}
```

### Port allocation

1. Try the configured port (default: 9742)
2. If `EADDRINUSE` → call `server.listen(0)` to get an OS-assigned free port
3. Write the actual port to the registry

### CLI server matching

```
cwd = /home/user/projects/backend/src/services

Registry:
  :9742 → [backend: /home/user/projects/backend]      ← matches (cwd starts with path)
  :9743 → [frontend: /home/user/projects/frontend]

Selected: 9742
```

### Lifecycle cleanup

- **On activate**: scans `~/.vsq/servers/`, checks each PID with `kill(pid, 0)`, removes dead entries
- **On deactivate**: removes own entry
- **CLI reads**: also checks PIDs before trusting entries

## Language agnostic design

vsq does not contain language-specific analysis logic. All semantic intelligence comes from the language server running in VSCode. However, a few areas require language awareness as a fallback:

### Visibility detection (`src/utils/visibility.ts`)

**Strategy: detail-first, source-fallback**

1. Check `DocumentSymbol.detail` — many LSPs include modifiers here (e.g., `"public static void"`)
2. Fallback: scan the declaration line for keywords

Recognized keywords: `public (+)`, `private (-)`, `protected (#)`, `internal (~)`, `fileprivate (-)`, `open (+)`, `export (+)`

Word-boundary matching prevents false positives (e.g., "published" won't match "public").

### Import extraction (`src/utils/imports.ts`)

**Strategy: API-first with regex fallback**

1. **API approach** — Uses `executeDocumentSymbolProvider` to find import-like symbols, then `executeDefinitionProvider` to find where they resolve. Language-agnostic.
2. **Regex fallback** — `ImportExtractorRegistry` with patterns for 14 languages (Java, Kotlin, TypeScript, JavaScript, Python, Go, C#, Rust, Ruby, PHP, Scala, Swift, Dart). Each extractor is a simple regex-to-array function.
3. **Classification** — Each import is classified as `project` (workspace symbol exists) or `library` (no workspace match).

### Return type extraction (`src/handlers/explain.ts`)

1. Check `DocumentSymbol.detail` for type information
2. Fallback: scan source for `): ReturnType` (TS/Kotlin) or `) -> ReturnType` (Python/Rust/Swift) patterns

## VSCode APIs used

This is the complete list of VSCode APIs that vsq calls:

| API | Used by | Purpose |
|-----|---------|---------|
| `vscode.executeWorkspaceSymbolProvider` | find, resolve, docs | Search symbols by name across workspace |
| `vscode.executeDocumentSymbolProvider` | type-info, resolve, deps, imports, docs | Get symbol tree of a document |
| `vscode.executeReferenceProvider` | references, tests, callers, docs | Find all references to a symbol |
| `vscode.executeDefinitionProvider` | deps, imports, docs | Go to definition |
| `vscode.executeHoverProvider` | docs | Get hover documentation at a position |
| `vscode.executeTypeDefinitionProvider` | explain | Resolve type of a symbol |
| `vscode.prepareCallHierarchy` | callers, callees, explain | Prepare call hierarchy at a position |
| `vscode.provideIncomingCalls` | callers, explain | Get incoming calls |
| `vscode.provideOutgoingCalls` | callees, explain | Get outgoing calls |
| `vscode.prepareTypeHierarchy` | subtypes, supertypes, hierarchy, implementors, overrides | Prepare type hierarchy |
| `vscode.provideSubtypes` | subtypes, hierarchy, implementors | Get subtypes |
| `vscode.provideSupertypes` | supertypes, hierarchy, overrides, type-info | Get supertypes |
| `vscode.executeRenameProvider` | rename | Compute rename edit |
| `vscode.executeFormatDocumentProvider` | format | Format document |
| `vscode.executeCodeActionProvider` | organize-imports | Execute code actions |
| `vscode.languages.getDiagnostics` | errors | Get compilation diagnostics |
| `vscode.workspace.applyEdit` | rename | Apply workspace edits |
| `vscode.workspace.openTextDocument` | source, type-info, many | Open file for reading |
| `context.environmentVariableCollection` | extension | Inject PATH for CLI availability |

## Build system

**esbuild** bundles TypeScript into two outputs:

| Entry | Output | Notes |
|-------|--------|-------|
| `src/extension.ts` | `dist/extension.js` | `vscode` externalized, CommonJS |
| `cli/vsq.ts` | `dist/cli/vsq.js` | Standalone, `#!/usr/bin/env node` shebang |

Both target Node.js 18+ with source maps. The CLI bundle includes all dependencies (commander.js) — no `node_modules` needed at runtime.

```bash
npm run build     # One-shot build
npm run watch     # Watch mode (esbuild contexts)
npm run package   # Build + package as .vsix via vsce
```
