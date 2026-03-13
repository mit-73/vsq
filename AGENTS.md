# AGENTS.md

## VSQ
- Prefer `vsq` for code discovery and semantic navigation; do not use primitive bash pipelines or Python scripts when `vsq` can answer the question
- Start with `vsq status` if the workspace or VSQ server state is unclear
- Use `vsq map` to get a workspace overview before exploring individual files
- Use `vsq batch <fqn> --commands type-info,deps,tests` to gather multiple pieces of information in one call instead of making separate requests
- Use `vsq explain <Type>` (without method) for a full type overview: structure, deps, tests, and reference count in one call
- Use `vsq explain <Type> <method>` for full method context: source, callers, callees, parameter types
- Use `vsq impact <fqn> [member]` before refactoring to see what files, callers, and tests are affected
- Use `vsq grep <pattern> --semantic` instead of `rg` or `grep` — it finds the symbol and all references in one call
- Use `vsq diff-scope <file1> <file2>` after editing files to see what symbols changed and what tests to run
- Use `vsq find`, `source`, `references`, `callers`, `callees`, `type-info`, `hierarchy`, `subtypes`, `supertypes`, `implementors`, `overrides`, and `deps` for targeted queries
- Use `vsq references --files-only` or `vsq references --context 3` to control output detail level
- Use `vsq errors` instead of manually scraping analyzer output when checking code issues
- Use `vsq rename` for semantic renames, `vsq format` for file formatting, and `vsq organize-imports` for import cleanup
- Use `vsq tests` to locate related tests before searching manually
- Prefer `--agent` flag for minimal token usage, `--files-only` when you only need file paths, `--context N` when you need surrounding code
- Use shell commands only to run `vsq`, `make`, `fvm`, or other project tooling that `vsq` does not cover
- `vsq` can be combined with `grep`, `wc`, `head` via a pipe (`|`) for precise searching