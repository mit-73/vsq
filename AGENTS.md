# AGENTS.md

## VSQ
- Prefer `vsq` for code discovery and semantic navigation; do not use primitive bash pipelines or Python scripts when `vsq` can answer the question
- Start with `vsq status` if the workspace or VSQ server state is unclear
- Use `vsq map` to get a workspace overview before exploring individual files
- Use `vsq batch <fqn> --commands type-info,deps,tests` to gather multiple pieces of information in one call instead of making separate requests
- Use `vsq batch <fqn1> <fqn2> --commands type-info,deps` to query multiple symbols at once (multi-FQN mode)
- Use `vsq explain <Type>` (without method) for a full type overview: structure, deps, tests, and reference count in one call
- Use `vsq explain <Type> <method>` for full method context: source, callers, callees, parameter types
- Use `vsq docs <fqn>` for documentation + structure of any symbol, including dependency and SDK types (e.g. `vsq docs Intl`, `vsq docs String --member split`)
- Use `vsq docs <fqn1> <fqn2>` to get documentation for multiple symbols in one call
- Use `vsq docs <path/to/file.ClassName>` to disambiguate by file path or `vsq docs <Type> --file <path>` for explicit disambiguation
- Use `vsq impact <fqn> [member]` before refactoring to see what files, callers, and tests are affected
- Use `vsq grep <pattern> --semantic` instead of `rg` or `grep` — it finds the symbol and all references in one call
- Use `vsq grep <pattern> --text` for plain text search that respects .gitignore, or `--include "src/**/*.ts"` to scope to specific files
- Use `vsq diff-scope <file1> <file2>` after editing files to see what symbols changed and what tests to run
- Use `vsq find`, `source`, `references`, `callers`, `callees`, `type-info`, `hierarchy`, `subtypes`, `supertypes`, `implementors`, `overrides`, and `deps` for targeted queries
- Use `vsq callers <fqn>` (without method) to find all references to a type; `vsq callers <fqn> <method>` for call hierarchy of a specific method
- Use `vsq references --files-only` or `vsq references --context 3` to control output detail level
- Use `vsq errors` instead of manually scraping analyzer output when checking code issues
- Use `vsq rename` for semantic renames, `vsq format` for file formatting, and `vsq organize-imports` for import cleanup
- Use `vsq tests` to locate related tests before searching manually
- Prefer `--agent` flag for minimal token usage, `--files-only` when you only need file paths, `--context N` when you need surrounding code
- Set `VSQ_AGENT=1` environment variable to auto-enable `--agent`, `--compact`, and `--limit 50` for all commands
- Use shell commands only to run `vsq`, `make`, `fvm`, or other project tooling that `vsq` does not cover
- `vsq` can be combined with `grep`, `wc`, `head` via a pipe (`|`) for precise searching