import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

interface CoreImportMap {
  readonly subpaths: Readonly<Record<string, string>>;
  readonly barrelSymbolRoutes: Readonly<Record<string, string>>;
}

interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MAP_PATH = path.join(REPO_ROOT, "scripts/codemods/core-import-map.json");
const CONTRACTS_SRC = path.join(REPO_ROOT, "packages/contracts/src");
const CORE_SRC = path.join(REPO_ROOT, "packages/core/src");
const TARGET_ROOTS = ["apps", "packages", "tests", "e2e", "deploy", "scripts"] as const;
const SOURCE_EXTS = new Set([".ts", ".tsx", ".mts", ".mjs", ".js", ".jsx"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".qa", "artifacts", "experiments", "codemods"]);
const SKIP_EXACT_FILES = new Set([
  "scripts/assert-no-core.mts",
  "scripts/verify-api-runtime-imports.test.mjs",
  "scripts/stage-api-workspace-runtime.test.mjs",
]);

function isExcludedPath(relPath: string): boolean {
  if (SKIP_EXACT_FILES.has(relPath)) return true;
  if (relPath.startsWith("packages/core/")) return true;
  if (relPath.startsWith("apps/web/public/")) return true;
  return false;
}

function collectSourceFiles(dir: string, relBase = ""): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (isExcludedPath(rel)) continue;
    if (entry.isDirectory()) results.push(...collectSourceFiles(abs, rel));
    else if (SOURCE_EXTS.has(path.extname(entry.name))) results.push(abs);
  }
  return results;
}
function toPosixRelative(fromFile: string, targetFile: string): string {
  const rel = path.relative(path.dirname(fromFile), targetFile).replaceAll(path.sep, "/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

function resolveRelativeCorePath(filePath: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const targetAbs = path.resolve(path.dirname(filePath), specifier);
  const relFromCore = path.relative(CORE_SRC, targetAbs).replaceAll(path.sep, "/");
  if (relFromCore.startsWith("..")) return null;
  const cleanSubpath = relFromCore.replace(/\.ts$/u, "");
  return `@toonstudio/core/${cleanSubpath}`;
}

function toTargetSpecifier(
  filePath: string,
  canonicalCore: string,
  rawSpecifier: string,
  map: CoreImportMap,
): string | null {
  if (canonicalCore === "@toonstudio/core/__tests__/search-fixture") {
    return toPosixRelative(filePath, path.join(CONTRACTS_SRC, "__tests__/search-fixture"));
  }
  const contractsTarget = map.subpaths[canonicalCore];
  if (!contractsTarget) return null;
  if (filePath.startsWith(`${CONTRACTS_SRC}/`)) {
    const sub = contractsTarget.slice("@toonstudio/contracts/".length);
    return toPosixRelative(filePath, path.join(CONTRACTS_SRC, sub));
  }
  if (filePath.endsWith(".mjs") && rawSpecifier.endsWith(".ts")) {
    const sub = contractsTarget.slice("@toonstudio/contracts/".length);
    return toPosixRelative(filePath, path.join(CONTRACTS_SRC, `${sub}.ts`));
  }
  return contractsTarget;
}
function formatGroupedImports(
  grouped: ReadonlyMap<string, { typeOnly: string[]; value: string[] }>,
): string {
  const lines: string[] = [];
  for (const [target, { typeOnly, value }] of grouped) {
    if (value.length > 0) lines.push(`import { ${value.join(", ")} } from "${target}";`);
    if (typeOnly.length > 0) lines.push(`import type { ${typeOnly.join(", ")} } from "${target}";`);
  }
  return lines.join("\n");
}

function buildSplitBarrelImport(
  decl: ts.ImportDeclaration,
  sf: ts.SourceFile,
  map: CoreImportMap,
): string | null {
  const bindings = decl.importClause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return null;
  const isDeclTypeOnly = Boolean(decl.importClause?.isTypeOnly);
  const grouped = new Map<string, { typeOnly: string[]; value: string[] }>();
  for (const el of bindings.elements) {
    const target = map.barrelSymbolRoutes[(el.propertyName ?? el.name).text];
    if (!target) return null;
    const entry = grouped.get(target) ?? { typeOnly: [], value: [] };
    const text = el.getText(sf);
    if (isDeclTypeOnly || el.isTypeOnly) entry.typeOnly.push(text.replace(/^type\s+/u, ""));
    else entry.value.push(text);
    grouped.set(target, entry);
  }
  return formatGroupedImports(grouped);
}
function isRewriteCallTarget(call: ts.CallExpression, sf: ts.SourceFile): boolean {
  if (call.expression.kind === ts.SyntaxKind.ImportKeyword) return true;
  const callee = call.expression.getText(sf);
  return callee === "require" || callee === "vi.mock" || callee === "vi.doMock"
    || callee === "vi.importActual" || callee === "vi.unmock";
}

function addSpecifierEdit(
  edits: TextEdit[],
  filePath: string,
  literal: ts.StringLiteral,
  sf: ts.SourceFile,
  map: CoreImportMap,
): void {
  const raw = literal.text;
  const canonical = raw.startsWith("@toonstudio/core") ? raw : resolveRelativeCorePath(filePath, raw);
  if (!canonical) return;
  const target = toTargetSpecifier(filePath, canonical, raw, map);
  if (!target || target === raw) return;
  const quote = literal.getText(sf)[0] === "'" ? "'" : '"';
  edits.push({ start: literal.getStart(sf), end: literal.getEnd(), text: `${quote}${target}${quote}` });
}

function collectAstEdits(filePath: string, sf: ts.SourceFile, map: CoreImportMap): TextEdit[] {
  const edits: TextEdit[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (node.moduleSpecifier.text === "@toonstudio/core") {
        const replacement = buildSplitBarrelImport(node, sf, map);
        if (replacement) edits.push({ start: node.getStart(sf), end: node.getEnd(), text: replacement });
        return;
      }
      addSpecifierEdit(edits, filePath, node.moduleSpecifier, sf, map);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      addSpecifierEdit(edits, filePath, node.moduleSpecifier, sf, map);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      addSpecifierEdit(edits, filePath, node.argument.literal, sf, map);
    } else if (ts.isCallExpression(node) && isRewriteCallTarget(node, sf) && ts.isStringLiteral(node.arguments[0])) {
      addSpecifierEdit(edits, filePath, node.arguments[0], sf, map);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return edits;
}
function applyEdits(source: string, edits: readonly TextEdit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let next = source;
  for (const edit of sorted) {
    next = `${next.slice(0, edit.start)}${edit.text}${next.slice(edit.end)}`;
  }
  return next;
}

function runCodemod(checkOnly: boolean): number {
  const map = JSON.parse(fs.readFileSync(MAP_PATH, "utf8")) as CoreImportMap;
  const files = TARGET_ROOTS.flatMap((dir) => collectSourceFiles(path.join(REPO_ROOT, dir), dir));
  const changed: string[] = [];
  for (const filePath of files) {
    const source = fs.readFileSync(filePath, "utf8");
    if (!source.includes("@toonstudio/core") && !source.includes("packages/core/")) continue;
    const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true);
    const edits = collectAstEdits(filePath, sf, map);
    if (edits.length === 0) continue;
    const rel = path.relative(REPO_ROOT, filePath).replaceAll(path.sep, "/");
    changed.push(rel);
    if (!checkOnly) fs.writeFileSync(filePath, applyEdits(source, edits), "utf8");
  }
  if (checkOnly && changed.length > 0) {
    console.error(`Uncodemoded core imports (${changed.length}):\n${changed.join("\n")}`);
    return 1;
  }
  console.log(`${checkOnly ? "CHECK_OK" : "REWRITTEN"} (${changed.length} files)`);
  return 0;
}

const isCheck = process.argv.includes("--check");
process.exitCode = runCodemod(isCheck);
