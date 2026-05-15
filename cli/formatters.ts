// Formatters: JSON data → human-readable text

function pad(str: string, len: number): string {
  return str + ' '.repeat(Math.max(0, len - str.length));
}

function align(rows: string[][], gap = 2): string[] {
  if (rows.length === 0) return [];
  const colCount = Math.max(...rows.map(r => r.length));
  const widths: number[] = [];
  for (let c = 0; c < colCount - 1; c++) {
    widths[c] = Math.max(...rows.map(r => (r[c] || '').length));
  }
  return rows.map(row =>
    row.map((cell, i) => (i < row.length - 1 ? pad(cell, widths[i] + gap) : cell)).join('')
  );
}

export function formatFind(data: any, compact: boolean): string {
  const items = data.symbols || [];
  if (items.length === 0) return 'No symbols found.';
  if (compact) {
    return items.map((s: any) => `${s.fqn} ${s.file}:${s.line} ${s.kind}`).join('\n');
  }
  const rows = items.map((s: any) => [s.fqn, `${s.file}:${s.line}`, s.kind]);
  return align(rows).join('\n');
}

export function formatTypeInfo(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const lines: string[] = [];

  const supers = data.supertypes || [];
  let header = `${data.kind} ${data.name}`;
  if (supers.length > 0) {
    const ext = supers.filter((_: any, i: number) => i === 0).map((s: string) => s);
    const impl = supers.slice(1);
    if (ext.length > 0) header += ` extends ${ext.join(', ')}`;
    if (impl.length > 0) header += ` implements ${impl.join(', ')}`;
  }
  lines.push(header);
  lines.push(`  ${data.file}:${data.startLine}-${data.endLine}`);
  lines.push('');

  const fields = (data.members || []).filter((m: any) => m.kind === 'field' || m.kind === 'property');
  const constructors = (data.members || []).filter((m: any) => m.kind === 'constructor');
  const methods = (data.members || []).filter(
    (m: any) => m.kind === 'method' || m.kind === 'function'
  );
  const other = (data.members || []).filter(
    (m: any) =>
      !['field', 'property', 'constructor', 'method', 'function'].includes(m.kind)
  );

  if (fields.length > 0) {
    lines.push('FIELDS');
    for (const f of fields) {
      const vis = f.visibility || '~';
      lines.push(`  ${vis} ${f.name}${f.detail ? ' : ' + f.detail : ''}  :${f.line}`);
    }
    lines.push('');
  }

  if (constructors.length > 0) {
    lines.push('CONSTRUCTORS');
    for (const c of constructors) {
      const vis = c.visibility || '~';
      lines.push(`  ${vis} ${c.name}${c.detail ? ' : ' + c.detail : ''}  :${c.line}`);
    }
    lines.push('');
  }

  if (methods.length > 0) {
    lines.push('METHODS');
    for (const m of methods) {
      const vis = m.visibility || '~';
      lines.push(`  ${vis} ${m.name}${m.detail ? ' : ' + m.detail : ''}  :${m.line}`);
    }
    lines.push('');
  }

  if (other.length > 0) {
    lines.push('OTHER');
    for (const o of other) {
      const vis = o.visibility || '~';
      lines.push(`  ${vis} ${o.name}${o.detail ? ' : ' + o.detail : ''}  :${o.line}`);
    }
    lines.push('');
  }

  if (data.inherited && data.inherited.length > 0) {
    lines.push('INHERITED');
    for (const m of data.inherited) {
      lines.push(`  ${m.visibility || '~'} ${m.name}  from ${m.inheritedFrom}  :${m.line}`);
    }
  }

  return lines.join('\n');
}

export function formatSource(data: any): string {
  if (data.error) return formatError(data);
  return `// ${data.file}:${data.startLine}-${data.endLine}\n${data.source}`;
}

export function formatReferences(data: any, compact: boolean): string {
  if (data.error) return formatError(data);

  // --files-only mode
  if (data.files) {
    const files = data.files || [];
    if (files.length === 0) return 'No references found.';
    return files.map((f: any) => f.file).join('\n');
  }

  const refs = data.references || [];
  if (refs.length === 0) return 'No references found.';
  if (compact) {
    return refs.map((r: any) => `${r.file}:${r.line}`).join('\n');
  }

  const lines: string[] = [];
  const rows = refs.filter((r: any) => !r.context).map((r: any) => [`${r.file}:${r.line}`, r.text]);
  const withCtx = refs.filter((r: any) => r.context);

  if (withCtx.length > 0) {
    for (const r of withCtx) {
      lines.push(`${r.file}:${r.line}`);
      for (const cl of r.context) {
        lines.push(`  ${cl}`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  return align(rows).join('\n');
}

export function formatImplementors(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const impls = data.implementations || [];
  if (impls.length === 0) return 'No implementations found.';
  if (compact) {
    return impls.map((i: any) => `${i.fqn} ${i.file}:${i.line}`).join('\n');
  }
  const rows = impls.map((i: any) => [i.fqn, `${i.file}:${i.line}`]);
  return align(rows).join('\n');
}

export function formatSubtypes(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const items = data.subtypes || [];
  if (items.length === 0) return 'No subtypes found.';
  if (compact) {
    return items.map((s: any) => `${s.name} ${s.file}:${s.line}`).join('\n');
  }
  const rows = items.map((s: any) => [s.name, `${s.file}:${s.line}`, s.kind]);
  return align(rows).join('\n');
}

export function formatSupertypes(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const items = data.supertypes || [];
  if (items.length === 0) return 'No supertypes found.';
  if (compact) {
    return items.map((s: any) => `${s.name} ${s.file}:${s.line}`).join('\n');
  }
  const rows = items.map((s: any) => [s.name, `${s.file}:${s.line}`, s.kind]);
  return align(rows).join('\n');
}

export function formatHierarchy(data: any): string {
  if (data.error) return formatError(data);
  const lines: string[] = [];

  const supertypes = data.supertypes || [];
  if (supertypes.length > 0) {
    lines.push('▲ SUPERTYPES');
    for (const s of supertypes) {
      lines.push(`  ${s.name}`);
    }
    lines.push('');
  }

  if (data.target) {
    lines.push(`● ${data.target.name}`);
    lines.push('');
  }

  const subtypes = data.subtypes || [];
  if (subtypes.length > 0) {
    lines.push('▼ SUBTYPES');
    formatTree(subtypes, lines, '  ');
  }

  return lines.join('\n');
}

function formatTree(nodes: any[], lines: string[], prefix: string) {
  for (let i = 0; i < nodes.length; i++) {
    const isLast = i === nodes.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    lines.push(`${prefix}${connector}${nodes[i].name}`);
    if (nodes[i].children && nodes[i].children.length > 0) {
      const childPrefix = prefix + (isLast ? '    ' : '│   ');
      formatTree(nodes[i].children, lines, childPrefix);
    }
  }
}

export function formatCallers(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const items = data.callers || [];
  if (items.length === 0) return 'No callers found.';
  if (compact) {
    return items.map((c: any) => `${c.name} ${c.file}:${c.line}`).join('\n');
  }

  const withCtx = items.filter((c: any) => c.context);
  if (withCtx.length > 0) {
    const lines: string[] = [];
    for (const c of items) {
      lines.push(`${c.name}  ${c.file}:${c.line}`);
      if (c.context) {
        for (const cl of c.context) {
          lines.push(`  ${cl}`);
        }
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  const rows = items.map((c: any) => [c.name, `${c.file}:${c.line}`]);
  return align(rows).join('\n');
}

export function formatCallees(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const items = data.callees || [];
  if (items.length === 0) return 'No callees found.';
  if (compact) {
    return items.map((c: any) => `${c.name} ${c.file}:${c.line}`).join('\n');
  }
  const rows = items.map((c: any) => [c.name, `${c.file}:${c.line}`]);
  return align(rows).join('\n');
}

export function formatErrors(data: any, compact: boolean): string {
  if (data.errors !== undefined && data.warnings !== undefined) {
    return `${data.errors} errors, ${data.warnings} warnings`;
  }
  const items = data.diagnostics || [];
  if (items.length === 0) return 'No errors.';
  if (compact) {
    return items.map((d: any) => `${d.file}:${d.line} ${d.message}`).join('\n');
  }

  const withCtx = items.filter((d: any) => d.context);
  if (withCtx.length > 0) {
    const lines: string[] = [];
    for (const d of items) {
      lines.push(`${d.severity} ${d.file}:${d.line} ${d.message}`);
      if (d.context) {
        for (const cl of d.context) {
          lines.push(`  ${cl}`);
        }
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  const rows = items.map((d: any) => [`${d.file}:${d.line}`, d.message]);
  return align(rows).join('\n');
}

export function formatRename(data: any): string {
  if (data.error) return formatError(data);
  const lines = [`Renamed: ${data.oldName} → ${data.newName}`];
  const files = data.changedFiles || [];
  if (files.length > 0) {
    lines.push(`Changed ${files.length} files:`);
    for (const f of files) {
      lines.push(`  ${f.file}`);
    }
  }
  return lines.join('\n');
}

export function formatFormat(data: any): string {
  if (data.error) return formatError(data);
  return `Formatted: ${data.file}`;
}

export function formatOrganizeImports(data: any): string {
  if (data.error) return formatError(data);
  return `Organized imports: ${data.file}`;
}

export function formatExplain(data: any): string {
  if (data.error) return formatError(data);

  // Type-level explain (no method)
  if (data.type) {
    const lines: string[] = [];
    lines.push(`${data.kind} ${data.type}`);
    lines.push(`  ${data.file}:${data.startLine}-${data.endLine}`);
    if (data.supertypes?.length > 0) {
      lines.push(`  extends ${data.supertypes.join(', ')}`);
    }
    lines.push('');

    if (data.fields?.length > 0) {
      lines.push('FIELDS');
      for (const f of data.fields) {
        lines.push(`  ${f.visibility} ${f.name}${f.detail ? ' : ' + f.detail : ''}`);
      }
      lines.push('');
    }

    if (data.methods?.length > 0) {
      lines.push('METHODS');
      for (const m of data.methods) {
        lines.push(`  ${m.visibility} ${m.name}${m.detail ? ' : ' + m.detail : ''}`);
      }
      lines.push('');
    }

    if (data.deps?.length > 0) {
      lines.push(`DEPS (${data.deps.length})`);
      for (const d of data.deps.slice(0, 10)) {
        lines.push(`  ${d.fqn} [${d.source}]`);
      }
      if (data.deps.length > 10) lines.push(`  ... and ${data.deps.length - 10} more`);
      lines.push('');
    }

    if (data.tests?.length > 0) {
      lines.push(`TESTS (${data.tests.length})`);
      for (const t of data.tests) {
        lines.push(`  ${t.fqn}  ${t.file}`);
      }
      lines.push('');
    }

    lines.push(`REFERENCED BY: ${data.refCount} files`);
    if (data.referencedBy?.length > 0) {
      for (const f of data.referencedBy.slice(0, 10)) {
        lines.push(`  ${f}`);
      }
      if (data.referencedBy.length > 10) lines.push(`  ... and ${data.referencedBy.length - 10} more`);
    }

    return lines.join('\n');
  }

  // Method-level explain (original)
  const lines: string[] = [];

  lines.push(`METHOD: ${data.method}`);
  lines.push(`  Location: ${data.file}:${data.startLine}-${data.endLine}`);
  lines.push('');

  lines.push('SOURCE:');
  for (const line of (data.source || '').split('\n')) {
    lines.push(`  ${line}`);
  }
  lines.push('');

  const callees = data.callees || [];
  if (callees.length > 0) {
    lines.push('CALLS OUT TO:');
    for (const c of callees) {
      lines.push(`  ${c.name}  ${c.file}:${c.line}`);
    }
    lines.push('');
  }

  const callers = data.callers || [];
  if (callers.length > 0) {
    lines.push('CALLED BY:');
    for (const c of callers) {
      lines.push(`  ${c.name}  ${c.file}:${c.line}`);
    }
    lines.push('');
  }

  const paramTypes = data.parameterTypes || [];
  if (paramTypes.length > 0) {
    lines.push('PARAMETER TYPES:');
    for (const p of paramTypes) {
      const loc = p.file ? ` → ${p.file}:${p.line}` : '';
      lines.push(`  ${p.name}${loc}`);
      if (p.members) lines.push(`    ${p.members}`);
    }
    lines.push('');
  }

  if (data.returnType) {
    lines.push('RETURN TYPE:');
    const r = data.returnType;
    const loc = r.file ? ` → ${r.file}:${r.line}` : '';
    lines.push(`  ${r.name}${loc}`);
    if (r.members) lines.push(`    ${r.members}`);
  }

  return lines.join('\n');
}

export function formatOverrides(data: any): string {
  if (data.error) return formatError(data);
  const lines: string[] = [];

  const overrides = data.overrides || [];
  if (overrides.length === 0 && !(data.missing && data.missing.length > 0)) {
    return 'No overrides found.';
  }

  for (const o of overrides) {
    lines.push(`${o.method}    overrides    ${o.overrides}`);
  }

  if (data.missing && data.missing.length > 0) {
    lines.push('');
    lines.push('MISSING IMPLEMENTATIONS:');
    for (const m of data.missing) {
      lines.push(`  ${m.method}    from    ${m.from}`);
    }
  }

  return lines.join('\n');
}

export function formatDeps(data: any, compact: boolean): string {
  if (data.error) return formatError(data);

  if (data.reverseDeps) {
    const items = data.reverseDeps || [];
    if (items.length === 0) return 'No reverse dependencies found.';
    return items.map((d: any) => d.file).join('\n');
  }

  const items = data.deps || [];
  if (items.length === 0) return 'No dependencies found.';
  if (data.note) return `${data.note}\n`;

  if (compact) {
    return items.map((d: any) => `${d.fqn} ${d.source}`).join('\n');
  }
  const rows = items.map((d: any) => [d.fqn, d.source, d.file || '']);
  return align(rows).join('\n');
}

export function formatTests(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const items = data.tests || [];
  if (items.length === 0) return 'No tests found.';
  if (compact) {
    return items.map((t: any) => `${t.fqn} ${t.file}${t.line ? ':' + t.line : ''}`).join('\n');
  }
  const rows = items.map((t: any) => [t.fqn, `${t.file}${t.line ? ':' + t.line : ''}`]);
  return align(rows).join('\n');
}

export function formatError(data: any): string {
  if (data.error === 'ambiguous') {
    const lines = [`AMBIGUOUS: ${data.message}`];
    const candidates = data.candidates || [];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      lines.push(`  [${i + 1}] ${c.fqn}  ${c.file}:${c.line}`);
    }
    lines.push('Use fully qualified name.');
    return lines.join('\n');
  }
  return `ERROR: ${data.message || data.error || 'Unknown error'}`;
}

export function formatBatch(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const results = data.results || {};
  const lines: string[] = [];
  for (const [cmd, result] of Object.entries(results) as [string, any][]) {
    lines.push(`── ${cmd} ──`);
    const formatter = formatters[cmd];
    if (result.error) {
      lines.push(formatError(result));
    } else if (formatter) {
      lines.push(formatter(result, compact));
    } else {
      lines.push(JSON.stringify(result, null, 2));
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function formatMap(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const lines: string[] = [];
  lines.push(`${data.totalTypes} types in ${data.totalModules} modules`);
  lines.push('');

  for (const mod of data.modules || []) {
    lines.push(`${mod.module}/ (${mod.typeCount})`);
    if (compact) {
      lines.push(`  ${mod.types.map((t: any) => t.name).join(', ')}`);
    } else {
      for (const t of mod.types) {
        const members = t.memberCount > 0 ? ` (${t.memberCount} members)` : '';
        lines.push(`  ${t.kind} ${t.name}${members}  ${t.file}:${t.line}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function formatImpact(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const lines: string[] = [];
  const s = data.summary;
  lines.push(`IMPACT: ${data.target}`);
  lines.push(`  ${s.totalFiles} files affected, ${s.totalCallers} callers, ${s.totalTests} tests`);
  lines.push('');

  if (compact) {
    if (data.affectedFiles?.length > 0) {
      lines.push('FILES:');
      for (const f of data.affectedFiles) lines.push(`  ${f}`);
    }
    return lines.join('\n');
  }

  if (data.callers?.length > 0) {
    lines.push('CALLERS:');
    for (const c of data.callers) {
      lines.push(`  ${c.name}  ${c.file}:${c.line}`);
    }
    lines.push('');
  }

  if (data.tests?.length > 0) {
    lines.push('TESTS:');
    for (const t of data.tests) {
      lines.push(`  ${t.fqn}  ${t.file}`);
    }
    lines.push('');
  }

  if (data.affectedFiles?.length > 0) {
    lines.push('ALL AFFECTED FILES:');
    for (const f of data.affectedFiles) lines.push(`  ${f}`);
  }

  return lines.join('\n');
}

export function formatDiffScope(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const lines: string[] = [];
  const s = data.summary;
  lines.push(`DIFF SCOPE: ${data.changedFiles.join(', ')}`);
  lines.push(`  ${s.symbolsChanged} symbols changed, ${s.filesAffected} files affected, ${s.testsToRun} tests to run`);
  lines.push('');

  if (!compact && data.definedSymbols?.length > 0) {
    lines.push('SYMBOLS CHANGED:');
    for (const sym of data.definedSymbols) {
      lines.push(`  ${sym.kind} ${sym.name}  ${sym.file}:${sym.line}`);
    }
    lines.push('');
  }

  if (data.affected?.length > 0) {
    lines.push('AFFECTED:');
    for (const a of data.affected) {
      const tag = a.isTest ? ' [test]' : '';
      lines.push(`  ${a.file}${tag}  uses: ${a.symbols.join(', ')}`);
    }
    lines.push('');
  }

  if (data.tests?.length > 0) {
    lines.push('RUN TESTS:');
    for (const t of data.tests) lines.push(`  ${t}`);
  }

  return lines.join('\n');
}

export function formatGrep(data: any, compact: boolean): string {
  if (data.error) return formatError(data);
  const lines: string[] = [];

  // Symbol info
  if (data.symbol) {
    lines.push(`${data.symbol.kind} ${data.symbol.fqn}  ${data.symbol.file}:${data.symbol.line}`);
    lines.push('');
  }

  // Files-only mode
  if (data.files) {
    for (const f of data.files) lines.push(f.file);
    return lines.join('\n');
  }

  // Symbol-only results (no --semantic)
  if (data.symbols) {
    return formatFind({ symbols: data.symbols }, compact);
  }

  // References
  const refs = data.references || [];
  if (refs.length === 0) {
    lines.push('No references found.');
    return lines.join('\n');
  }

  if (compact) {
    for (const r of refs) lines.push(`${r.file}:${r.line}`);
    return lines.join('\n');
  }

  for (const r of refs) {
    if (r.context) {
      lines.push(`${r.file}:${r.line}`);
      for (const cl of r.context) lines.push(`  ${cl}`);
      lines.push('');
    } else {
      lines.push(`${r.file}:${r.line}  ${r.text}`);
    }
  }

  return lines.join('\n');
}

export function formatDocs(data: any, compact: boolean): string {
  if (data.error) return formatError(data);

  // Multi-FQN mode
  if (data.multi) {
    const lines: string[] = [];
    for (const [fqn, result] of Object.entries(data.results) as [string, any][]) {
      lines.push(`── ${fqn} ──`);
      if (result.error) {
        lines.push(formatError(result));
      } else {
        lines.push(formatSingleDoc(result, compact));
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  return formatSingleDoc(data, compact);
}

function formatSingleDoc(data: any, compact: boolean): string {
  const lines: string[] = [];
  const external = data.external ? ' [external]' : '';
  lines.push(`${data.kind} ${data.fqn}${external}`);
  lines.push(`  ${data.file}:${data.line}`);

  if (data.supertypes?.length > 0) {
    lines.push(`  extends ${data.supertypes.join(', ')}`);
  }
  lines.push('');

  // Documentation
  if (data.documentation) {
    lines.push('DOCUMENTATION');
    // Clean up markdown code fences for terminal display
    const doc = data.documentation
      .replace(/```\w*\n?/g, '')
      .replace(/---\n?/g, '')
      .split('\n')
      .map((l: string) => `  ${l}`)
      .join('\n');
    lines.push(doc);
    lines.push('');
  } else {
    lines.push('DOCUMENTATION: none');
    lines.push('');
  }

  // Members
  if (data.members && data.members.length > 0) {
    const fields = data.members.filter((m: any) => m.kind === 'field' || m.kind === 'property');
    const constructors = data.members.filter((m: any) => m.kind === 'constructor');
    const methods = data.members.filter(
      (m: any) => m.kind === 'method' || m.kind === 'function'
    );
    const other = data.members.filter(
      (m: any) => !['field', 'property', 'constructor', 'method', 'function'].includes(m.kind)
    );

    if (compact) {
      if (fields.length > 0) {
        lines.push(`FIELDS (${fields.length})`);
        for (const f of fields) {
          lines.push(`  ${f.visibility} ${f.name}${f.detail ? ': ' + f.detail : ''}`);
        }
        lines.push('');
      }
      if (methods.length > 0) {
        lines.push(`METHODS (${methods.length})`);
        for (const m of methods) {
          lines.push(`  ${m.visibility} ${m.name}${m.detail ? ': ' + m.detail : ''}`);
        }
        lines.push('');
      }
    } else {
      if (fields.length > 0) {
        lines.push(`FIELDS (${fields.length})`);
        for (const f of fields) {
          lines.push(`  ${f.visibility} ${f.name}${f.detail ? ' : ' + f.detail : ''}  :${f.line}`);
        }
        lines.push('');
      }
      if (constructors.length > 0) {
        lines.push(`CONSTRUCTORS (${constructors.length})`);
        for (const c of constructors) {
          lines.push(`  ${c.visibility} ${c.name}${c.detail ? ' : ' + c.detail : ''}  :${c.line}`);
        }
        lines.push('');
      }
      if (methods.length > 0) {
        lines.push(`METHODS (${methods.length})`);
        for (const m of methods) {
          lines.push(`  ${m.visibility} ${m.name}${m.detail ? ' : ' + m.detail : ''}  :${m.line}`);
        }
        lines.push('');
      }
      if (other.length > 0) {
        lines.push(`OTHER (${other.length})`);
        for (const o of other) {
          lines.push(`  ${o.visibility} ${o.name}${o.detail ? ' : ' + o.detail : ''}  :${o.line}`);
        }
        lines.push('');
      }
    }
  }

  // Relationships
  if (data.relationships) {
    const r = data.relationships;
    const parts: string[] = [];
    if (r.refCount !== undefined) parts.push(`${r.refCount} refs`);
    if (r.referencedByFiles !== undefined) parts.push(`${r.referencedByFiles} files`);
    if (r.callerCount !== undefined) parts.push(`${r.callerCount} callers`);
    if (parts.length > 0) {
      lines.push(`USAGE: ${parts.join(', ')}`);
    }
  }

  return lines.join('\n');
}

export const formatters: Record<string, (data: any, compact: boolean) => string> = {
  find: formatFind,
  'type-info': formatTypeInfo,
  source: (d: any) => formatSource(d),
  references: formatReferences,
  implementors: formatImplementors,
  subtypes: formatSubtypes,
  supertypes: formatSupertypes,
  hierarchy: (d: any) => formatHierarchy(d),
  callers: formatCallers,
  callees: formatCallees,
  errors: formatErrors,
  rename: (d: any) => formatRename(d),
  format: (d: any) => formatFormat(d),
  'organize-imports': (d: any) => formatOrganizeImports(d),
  explain: (d: any) => formatExplain(d),
  overrides: (d: any) => formatOverrides(d),
  deps: formatDeps,
  tests: formatTests,
  batch: formatBatch,
  map: formatMap,
  impact: formatImpact,
  'diff-scope': formatDiffScope,
  grep: formatGrep,
  docs: formatDocs,
};
