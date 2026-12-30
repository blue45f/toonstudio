import ts from "typescript";

/** Avoid legacy transpilation for imports, strings and comments containing @.
 *  Parse only candidate files; AST decorators handle all valid TS spellings.
 *  No parent links or checker program are needed for this syntax predicate.
 */
export function hasApiLegacyDecorators(code, fileName = "candidate.ts") {
  if (!code.includes("@")) return false;
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  // Invalid syntax must not silently bypass the existing legacy transform.
  if (source.parseDiagnostics.length > 0) return true;
  function visit(node) {
    if (ts.isDecorator(node)) return true;
    return ts.forEachChild(node, visit);
  }
  return Boolean(visit(source));
}
