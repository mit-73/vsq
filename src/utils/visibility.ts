import * as vscode from 'vscode';

// Visibility keywords recognized across C-family and JVM languages.
// The order matters: first match wins.
const VISIBILITY_KEYWORDS: Array<[string, string]> = [
  ['public', '+'],
  ['private', '-'],
  ['protected', '#'],
  ['internal', '~'],   // C#, Kotlin
  ['fileprivate', '-'], // Swift
  ['open', '+'],        // Kotlin
  ['export', '+'],      // TS/JS
];

/**
 * Determine visibility of a symbol.
 * Priority:
 *   1. DocumentSymbol.detail (many LSPs include modifiers there)
 *   2. Source line text fallback (scan for keywords)
 * Returns: + public, - private, # protected, ~ package/default
 */
export function getVisibility(
  doc: vscode.TextDocument,
  range: vscode.Range,
  detail?: string
): string {
  // 1. Check detail first (language-agnostic — LSP tells us)
  if (detail) {
    const vis = matchVisibility(detail);
    if (vis) return vis;
  }

  // 2. Fallback: scan the declaration line
  const line = doc.lineAt(range.start.line).text;
  return matchVisibility(line) || '~';
}

function matchVisibility(text: string): string | null {
  const lc = text.toLowerCase();
  for (const [keyword, symbol] of VISIBILITY_KEYWORDS) {
    // Word boundary check to avoid false positives (e.g. "published" matching "public")
    const idx = lc.indexOf(keyword);
    if (idx >= 0) {
      const before = idx > 0 ? lc[idx - 1] : ' ';
      const after = idx + keyword.length < lc.length ? lc[idx + keyword.length] : ' ';
      if (/\W/.test(before) && /\W/.test(after)) {
        return symbol;
      }
    }
  }
  return null;
}
