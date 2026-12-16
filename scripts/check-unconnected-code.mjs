#!/usr/bin/env node
/**
 * Unconnected-code gate.
 *
 * Why this exists (first-run audit F5.1): the save-status components
 * `StudioSaveStatusBar` / `StudioSaveSyncStatusCenter` / `StudioSaveStatusChromeMount`
 * were built, exported, and reviewed — but mounted nowhere, so the editor
 * silently shipped without any save feedback. Existing checks do not catch
 * that class of defect:
 *   - `verify-toonstudio-feature-reachability.mjs` only asserts that a
 *     hand-maintained list of studio modules stays reachable; a brand-new
 *     unmounted module is invisible to it.
 *   - `knip` (`quality:deadcode`) is not wired into `pnpm run ci`, and a
 *     component that is imported by a barrel/host but never rendered still
 *     counts as "used" there.
 *
 * This script scans `apps/web/src`, builds the static import graph, and
 * reports three categories of product code that never reaches a user:
 *   - orphan-module:        no other source file imports the module.
 *   - test-only-module:     only test files import the module.
 *   - unmounted-component:  a .tsx module is imported, but one of its exported
 *                           PascalCase components is never referenced outside
 *                           the import statement of any non-test file (the
 *                           exact F5.1 pattern: imported/registered, never
 *                           rendered).
 *
 * Modes:
 *   (default)          Print a human + JSON report. Exit 0. This is the
 *                      "report" half of the gate: current findings are
 *                      surfaced, never hidden.
 *   --check            Gate mode. Exit 1 only when a finding is NOT present
 *                      in scripts/unconnected-code-baseline.json, i.e. new
 *                      unconnected code flowed in. Baseline entries that no
 *                      longer reproduce are reported as resolved (wire the
 *                      module up or delete the code, then shrink the
 *                      baseline — same ratchet direction as lint:strict's
 *                      --max-warnings budget).
 *   --write-baseline   Snapshot the current findings into the baseline file.
 *                      Run once when this gate is first merged, and again
 *                      only together with a reviewed burn-down of findings.
 *
 * Options:
 *   --root <dir>       Repository root (default: cwd).
 *   --src <dir>        Source root, relative to --root
 *                      (default: apps/web/src).
 *   --baseline <path>  Baseline JSON, relative to --root
 *                      (default: scripts/unconnected-code-baseline.json).
 *   --report <path>    Also write the JSON report to this path
 *                      (relative to --root).
 *   --json             Print only the JSON report to stdout.
 *
 * Entry points that are mounted by convention rather than by an import are
 * never reported: the app entry (src/app/main.tsx), route modules under
 * src/app/routes/ (mounted by the router), web workers (*.worker.*), type
 * declarations (*.d.ts), and generated files (*.generated.*). Test files are
 * consumers, never subjects; modules reachable only from tests are reported
 * as test-only instead of being silently treated as shipped.
 */

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import fsp from "node:fs/promises";
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path";

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];
const SOURCE_EXTENSION_SET = new Set(SOURCE_EXTENSIONS);
const READ_CONCURRENCY = 8;
const TEST_FILE_PATTERN =
  /(?:\.test|\.spec|\.test\.helper|[.-]test-(?:doubles|fixtures?|helpers?|hosts?|kits?|support|utils)|\.fixture|-browser-fixture)\.[cm]?[tj]sx?$|(?:__tests__|__fixtures__|test-fixtures)\/|(?:^|\/)read-studio-[^/]+-source\.[cm]?[tj]sx?$/u;

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    src: "apps/web/src",
    baseline: "scripts/unconnected-code-baseline.json",
    report: null,
    check: false,
    writeBaseline: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") args.check = true;
    else if (arg === "--write-baseline") args.writeBaseline = true;
    else if (arg === "--json") args.json = true;
    else if (arg === "--root") args.root = resolve(argv[++i]);
    else if (arg === "--src") args.src = argv[++i];
    else if (arg === "--baseline") args.baseline = argv[++i];
    else if (arg === "--report") args.report = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node scripts/check-unconnected-code.mjs [--check|--write-baseline] [--root <dir>] [--src <dir>] [--baseline <path>] [--report <path>] [--json]");
      process.exit(0);
    } else {
      console.error(`check-unconnected-code: unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return args;
}

function walk(directory) {
  const files = [];
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return files;
    throw error;
  }
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(fullPath));
    } else if (entry.isFile()) {
      if (SOURCE_EXTENSION_SET.has(extname(entry.name))) files.push(normalize(fullPath));
    } else if (entry.isSymbolicLink()) {
      if (statSync(fullPath).isDirectory()) files.push(...walk(fullPath));
      else if (SOURCE_EXTENSION_SET.has(extname(entry.name))) files.push(normalize(fullPath));
    }
  }
  return files;
}

function isTestFile(repoRelativePath) {
  return TEST_FILE_PATTERN.test(repoRelativePath.split(sep).join("/"));
}

/** Files mounted by convention (router, HTML entry, worker loader), not by import. */
function isConventionEntry(srcRelativePath) {
  const posix = srcRelativePath.split(sep).join("/");
  return (
    posix === "app/main.tsx" ||
    posix === "app/main.ts" ||
    posix.startsWith("app/routes/") ||
    /(?:\.worker(?:-bootstrap)?|-worker(?:-entry)?)\.[cm]?[tj]sx?$/.test(posix) ||
    posix.endsWith(".d.ts") ||
    posix.includes(".generated.")
  );
}

function resolveModuleBase(base, sourceFiles) {
  if (sourceFiles.has(base)) return base;
  for (let i = 0; i < SOURCE_EXTENSIONS.length; i += 1) {
    const candidate = `${base}${SOURCE_EXTENSIONS[i]}`;
    if (sourceFiles.has(candidate)) return candidate;
  }
  const indexPrefix = `${base}${sep}index`;
  for (let i = 0; i < SOURCE_EXTENSIONS.length; i += 1) {
    const candidate = `${indexPrefix}${SOURCE_EXTENSIONS[i]}`;
    if (sourceFiles.has(candidate)) return candidate;
  }
  return null;
}

function resolveModule(fromFile, specifier, srcRoot, sourceFiles, aliasCache) {
  if (specifier.startsWith("@/")) {
    let cached = aliasCache?.get(specifier);
    if (cached !== undefined) return cached;
    cached = resolveModuleBase(normalize(resolve(srcRoot, specifier.slice(2))), sourceFiles);
    aliasCache?.set(specifier, cached);
    return cached;
  }
  if (specifier.startsWith(".")) {
    return resolveModuleBase(normalize(resolve(dirname(fromFile), specifier)), sourceFiles);
  }
  return null;
}

const BARE_IMPORT_RE = /(?:^|[\r\n;])\s*import\s+["']([^"']+)["']/gu;
const FROM_SPECIFIER_RE = /\sfrom\s+["']([^"']+)["']/gu;
const LINE_OR_SEMI_IMPORT_EXPORT_RE = /(?:^|[\r\n;])\s*(?:import|export)\s/;
const START_IMPORT_EXPORT_RE = /^\s*(?:import|export)\s/;
const DYNAMIC_IMPORT_RE = /import\(\s*["']([^"']+)["']\s*\)/gu;
const IMPORT_KEYWORD_WS_RE = /import\s/gu;
const IMPORT_FROM_ANCHOR_RE = /^import\s+(?:type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/u;
const BARE_IMPORT_STRIP_RE = /import\s+["'][^"']+["'];?/gu;
const EXPORT_BRACE_WS_RE = /export\s+(?:type\s+)?\{/gu;
const CLOSE_BRACE_FROM_RE = /\}\s+from\s+["']([^"']+)["']/gu;
const EXPORT_NAMED_FROM_ANCHOR_RE = /^export\s+(?:type\s+)?\{([\s\S]*?)\}\s+from\s+["']([^"']+)["']/u;
const EXPORT_STAR_STRIP_RE = /export\s+\*\s+(?:as\s+[A-Za-z_$][\w$]*\s+)?from\s+["'][^"']+["'];?/gu;
const EXPORT_STAR_RE = /export\s+\*\s+from\s+["']([^"']+)["']/gu;
const EXPORT_DEFAULT_FN_RE = /export\s+default\s+function\s+([A-Z][\w$]*)/u;
const EXPORT_DEFAULT_ID_RE = /export\s+default\s+([A-Z][\w$]*)\s*;/u;
const EXPORT_FN_RE = /export\s+(?:default\s+)?function\s+([A-Z][\w$]*)/gu;
const EXPORT_CONST_RE = /export\s+const\s+([A-Z][\w$]*)\s*(?::[^=;]+)?=/gu;
const EXPORT_CLASS_RE = /export\s+class\s+([A-Z][\w$]*)/gu;
const EXPORT_LIST_RE = /export\s*\{([^}]*)\}/gu;

function extractImportsAndDynamic(file, sourceText, srcRoot, sourceFiles, aliasCache) {
  const imports = new Set();
  const dynamicTargets = new Set();
  if (!sourceText.includes("import") && !sourceText.includes("export")) {
    return { imports, dynamicTargets };
  }
  BARE_IMPORT_RE.lastIndex = 0;
  let match;
  while ((match = BARE_IMPORT_RE.exec(sourceText)) !== null) {
    const resolved = resolveModule(file, match[1], srcRoot, sourceFiles, aliasCache);
    if (resolved) imports.add(resolved);
  }
  FROM_SPECIFIER_RE.lastIndex = 0;
  let minStart = 0;
  while ((match = FROM_SPECIFIER_RE.exec(sourceText)) !== null) {
    const idx = match.index;
    const semi = idx > 0 ? sourceText.lastIndexOf(";", idx - 1) : -1;
    const windowStart = Math.max(minStart, semi + 1);
    const slice = sourceText.slice(windowStart, idx);
    const hasPrefix =
      windowStart === 0 || (semi >= minStart && semi === windowStart - 1)
        ? START_IMPORT_EXPORT_RE.test(slice) || LINE_OR_SEMI_IMPORT_EXPORT_RE.test(slice)
        : LINE_OR_SEMI_IMPORT_EXPORT_RE.test(slice);
    if (hasPrefix) {
      const resolved = resolveModule(file, match[1], srcRoot, sourceFiles, aliasCache);
      if (resolved) imports.add(resolved);
    }
    minStart = idx + match[0].length;
  }
  DYNAMIC_IMPORT_RE.lastIndex = 0;
  while ((match = DYNAMIC_IMPORT_RE.exec(sourceText)) !== null) {
    const resolved = resolveModule(file, match[1], srcRoot, sourceFiles, aliasCache);
    if (resolved) {
      imports.add(resolved);
      dynamicTargets.add(resolved);
    }
  }
  return { imports, dynamicTargets };
}

/** True for PascalCase component names; excludes UPPER_SNAKE_CASE constants. */
function isPascalCaseComponentName(name) {
  return /^[A-Z][\w$]*$/u.test(name) && /[a-z]/u.test(name);
}

/** Exported PascalCase component names declared by a .tsx module. */
function exportedComponents(sourceText) {
  if (!sourceText.includes("export")) return [];
  const names = new Set();
  for (const pattern of [EXPORT_FN_RE, EXPORT_CONST_RE, EXPORT_CLASS_RE]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(sourceText)) !== null) {
      if (isPascalCaseComponentName(match[1])) names.add(match[1]);
    }
  }
  const defaultReference = sourceText.match(EXPORT_DEFAULT_ID_RE);
  if (defaultReference && isPascalCaseComponentName(defaultReference[1])) {
    names.add(defaultReference[1]);
  }
  EXPORT_LIST_RE.lastIndex = 0;
  let match;
  while ((match = EXPORT_LIST_RE.exec(sourceText)) !== null) {
    for (const part of match[1].split(",")) {
      const name = part.trim();
      if (!name || /^type\s+/u.test(name)) continue;
      const exported = name.match(/\bas\s+([A-Z][\w$]*)$/u);
      const plain = name.match(/^([A-Z][\w$]*)$/u);
      if (exported && isPascalCaseComponentName(exported[1])) names.add(exported[1]);
      else if (plain && isPascalCaseComponentName(plain[1])) names.add(plain[1]);
    }
  }
  return [...names];
}

function isSelfRenderedComponent(sourceText, component) {
  return (
    new RegExp(`<\\s*${component}(?=[\\s/>.])`, "u").test(sourceText) ||
    new RegExp(`\\bcreateElement\\(\\s*${component}\\b`, "u").test(sourceText)
  );
}

function parseImportClauseBindings(clause, bindings) {
  const namespace = clause.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/u);
  if (namespace) bindings.set(namespace[1], "*");
  const named = clause.match(/\{([\s\S]*?)\}/u);
  if (named) {
    for (const part of named[1].split(",")) {
      const name = part.trim().replace(/^type\s+/u, "");
      if (!name) continue;
      const alias = name.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/u);
      if (alias) bindings.set(alias[2], alias[1]);
      else if (/^[A-Za-z_$][\w$]*$/u.test(name)) bindings.set(name, name);
    }
  }
  const rest = clause.replace(/\{[\s\S]*?\}/u, "").replace(/\*\s+as\s+[A-Za-z_$][\w$]*/u, "");
  const defaultBinding = rest.match(/([A-Za-z_$][\w$]*)/u);
  if (defaultBinding) bindings.set(defaultBinding[1], "default");
}

function scanImportFromStatements(sourceText, file, srcRoot, sourceFiles, aliasCache) {
  const bindingsByTarget = new Map();
  const stripSpans = [];
  if (!sourceText.includes("import")) return { bindingsByTarget, stripSpans };
  let pos = 0;
  while (pos < sourceText.length) {
    IMPORT_KEYWORD_WS_RE.lastIndex = pos;
    const impMatch = IMPORT_KEYWORD_WS_RE.exec(sourceText);
    if (!impMatch) break;
    const impStart = impMatch.index;
    FROM_SPECIFIER_RE.lastIndex = impStart + impMatch[0].length;
    const fromMatch = FROM_SPECIFIER_RE.exec(sourceText);
    if (!fromMatch) break;
    const fromEnd = fromMatch.index + fromMatch[0].length;
    const parsed = IMPORT_FROM_ANCHOR_RE.exec(sourceText.slice(impStart, fromEnd));
    if (parsed) {
      const stripEnd = sourceText[fromEnd] === ";" ? fromEnd + 1 : fromEnd;
      stripSpans.push([impStart, stripEnd]);
      const target = resolveModule(file, parsed[2], srcRoot, sourceFiles, aliasCache);
      if (target) {
        let bindings = bindingsByTarget.get(target);
        if (!bindings) {
          bindings = new Map();
          bindingsByTarget.set(target, bindings);
        }
        parseImportClauseBindings(parsed[1].trim(), bindings);
      }
      pos = fromEnd;
    } else {
      pos = impStart + impMatch[0].length;
    }
  }
  return { bindingsByTarget, stripSpans };
}

function stripExportBraceFromStatements(sourceText) {
  if (!sourceText.includes("export")) return sourceText;
  let result = "";
  let cursor = 0;
  let pos = 0;
  while (pos < sourceText.length) {
    EXPORT_BRACE_WS_RE.lastIndex = pos;
    const openMatch = EXPORT_BRACE_WS_RE.exec(sourceText);
    if (!openMatch) break;
    const start = openMatch.index;
    CLOSE_BRACE_FROM_RE.lastIndex = start + openMatch[0].length;
    const closeMatch = CLOSE_BRACE_FROM_RE.exec(sourceText);
    if (!closeMatch) break;
    const end = closeMatch.index + closeMatch[0].length;
    if (EXPORT_NAMED_FROM_ANCHOR_RE.test(sourceText.slice(start, end))) {
      const stripEnd = sourceText[end] === ";" ? end + 1 : end;
      result += sourceText.slice(cursor, start);
      cursor = stripEnd;
      pos = end;
    } else {
      pos = start + openMatch[0].length;
    }
  }
  if (cursor === 0) return sourceText;
  return result + sourceText.slice(cursor);
}

function applyStripSpans(sourceText, spans) {
  if (spans.length === 0) return sourceText;
  let out = "";
  let cursor = 0;
  for (const [start, end] of spans) {
    out += sourceText.slice(cursor, start);
    cursor = end;
  }
  return out + sourceText.slice(cursor);
}

function withoutImportStatements(sourceText, importFromSpans) {
  let cleaned = applyStripSpans(sourceText, importFromSpans);
  if (cleaned.includes("import")) cleaned = cleaned.replace(BARE_IMPORT_STRIP_RE, "");
  if (cleaned.includes("export")) {
    cleaned = stripExportBraceFromStatements(cleaned);
    if (cleaned.includes("export")) cleaned = cleaned.replace(EXPORT_STAR_STRIP_RE, "");
  }
  return cleaned;
}

function isWordCharCode(code) {
  return (
    code === 95 ||
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  );
}

function hasWordInText(text, word) {
  const len = word.length;
  if (len === 0) return false;
  const leftIsWord = isWordCharCode(word.charCodeAt(0));
  const rightIsWord = isWordCharCode(word.charCodeAt(len - 1));
  let idx = text.indexOf(word);
  while (idx !== -1) {
    const prevIsWord = idx > 0 && isWordCharCode(text.charCodeAt(idx - 1));
    const rightPos = idx + len;
    const nextIsWord = rightPos < text.length && isWordCharCode(text.charCodeAt(rightPos));
    if (prevIsWord !== leftIsWord && nextIsWord !== rightIsWord) return true;
    idx = text.indexOf(word, idx + 1);
  }
  return false;
}

function collectNamespaceMembers(text, ns, out) {
  const prefix = `${ns}.`;
  const prefixLen = prefix.length;
  const leftIsWord = isWordCharCode(ns.charCodeAt(0));
  let idx = text.indexOf(prefix);
  while (idx !== -1) {
    const prevIsWord = idx > 0 && isWordCharCode(text.charCodeAt(idx - 1));
    if (prevIsWord !== leftIsWord) {
      let end = idx + prefixLen;
      while (end < text.length && isWordCharCode(text.charCodeAt(end))) end += 1;
      if (end > idx + prefixLen) {
        const base = text.slice(idx + prefixLen, end);
        if (base !== "default") out.add(base);
        let extEnd = end;
        while (extEnd < text.length && (isWordCharCode(text.charCodeAt(extEnd)) || text.charCodeAt(extEnd) === 36)) {
          extEnd += 1;
        }
        if (extEnd > end) {
          const extended = text.slice(idx + prefixLen, extEnd);
          if (isWordCharCode(extended.charCodeAt(extended.length - 1)) && extended !== "default") {
            out.add(extended);
          }
        }
      }
    }
    idx = text.indexOf(prefix, idx + 1);
  }
}

/**
 * Re-export edges of one file: Map<targetFile, Map<exportedName, originalName>>.
 * `export * from "./x"` is recorded as exportedName "*" -> originalName "*".
 */
function reexportsFor(file, sourceText, srcRoot, sourceFiles, aliasCache) {
  const edges = new Map();
  if (!sourceText.includes("export") || !sourceText.includes("from")) return edges;
  const add = (target, exportedName, originalName) => {
    let bucket = edges.get(target);
    if (!bucket) {
      bucket = new Map();
      edges.set(target, bucket);
    }
    bucket.set(exportedName, originalName);
  };
  let pos = 0;
  while (pos < sourceText.length) {
    EXPORT_BRACE_WS_RE.lastIndex = pos;
    const openMatch = EXPORT_BRACE_WS_RE.exec(sourceText);
    if (!openMatch) break;
    const start = openMatch.index;
    CLOSE_BRACE_FROM_RE.lastIndex = start + openMatch[0].length;
    const closeMatch = CLOSE_BRACE_FROM_RE.exec(sourceText);
    if (!closeMatch) break;
    const end = closeMatch.index + closeMatch[0].length;
    const parsed = EXPORT_NAMED_FROM_ANCHOR_RE.exec(sourceText.slice(start, end));
    if (parsed) {
      const target = resolveModule(file, parsed[2], srcRoot, sourceFiles, aliasCache);
      if (target) {
        for (const part of parsed[1].split(",")) {
          const name = part.trim();
          if (!name || /^type\s+/u.test(name)) continue;
          const alias = name.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/u);
          if (alias) add(target, alias[2], alias[1]);
          else if (/^[A-Za-z_$][\w$]*$/u.test(name)) add(target, name, name);
        }
      }
      pos = end;
    } else {
      pos = start + openMatch[0].length;
    }
  }
  EXPORT_STAR_RE.lastIndex = 0;
  let match;
  while ((match = EXPORT_STAR_RE.exec(sourceText)) !== null) {
    const target = resolveModule(file, match[1], srcRoot, sourceFiles, aliasCache);
    if (target) add(target, "*", "*");
  }
  return edges;
}

export async function analyze({ root, src }) {
  const srcRoot = resolve(root, src);
  const allFiles = walk(srcRoot);
  const sourceFiles = new Set(allFiles);
  const fileIndexByPath = new Map(allFiles.map((file, index) => [file, index]));
  const fileCount = allFiles.length;

  const hasProductImporter = new Uint8Array(fileCount);
  const hasTestImporter = new Uint8Array(fileCount);
  const hasDynamicImporter = new Uint8Array(fileCount);
  const isTestFlags = new Uint8Array(fileCount);
  const repoPaths = new Array(fileCount);
  const isConventionFlags = new Uint8Array(fileCount);

  for (let i = 0; i < fileCount; i += 1) {
    const file = allFiles[i];
    const repoPath = relative(root, file).split(sep).join("/");
    repoPaths[i] = repoPath;
    if (isTestFile(repoPath)) {
      isTestFlags[i] = 1;
    } else {
      const srcPath = relative(srcRoot, file).split(sep).join("/");
      if (isConventionEntry(srcPath)) isConventionFlags[i] = 1;
    }
  }

  const usedNamesByDependent = new Map();
  const dynamicUsageByTarget = new Map();
  const reexportsByFile = new Map();
  const dependentsByTarget = new Map();
  const defaultExportName = new Map();
  const tsxExportedComponents = new Map();
  const selfRenderedComponents = new Map();
  const aliasCache = new Map();

  const addDependent = (targetIdx, dependentIdx) => {
    let bucket = dependentsByTarget.get(targetIdx);
    if (!bucket) {
      bucket = new Set();
      dependentsByTarget.set(targetIdx, bucket);
    }
    bucket.add(dependentIdx);
  };

  function processFile(fileIdx, sourceText) {
    const file = allFiles[fileIdx];
    const isTest = isTestFlags[fileIdx] === 1;
    const { imports, dynamicTargets } = extractImportsAndDynamic(file, sourceText, srcRoot, sourceFiles, aliasCache);

    for (const dependency of imports) {
      const depIdx = fileIndexByPath.get(dependency);
      if (depIdx === undefined || depIdx === fileIdx) continue;
      if (isTest) hasTestImporter[depIdx] = 1;
      else hasProductImporter[depIdx] = 1;
    }
    if (isTest) return;

    const { bindingsByTarget, stripSpans } = scanImportFromStatements(sourceText, file, srcRoot, sourceFiles, aliasCache);
    const usageText = bindingsByTarget.size > 0 || dynamicTargets.size > 0
      ? withoutImportStatements(sourceText, stripSpans)
      : "";

    for (const target of dynamicTargets) {
      const targetIdx = fileIndexByPath.get(target);
      if (targetIdx === undefined || targetIdx === fileIdx) continue;
      hasDynamicImporter[targetIdx] = 1;
      const callers = dynamicUsageByTarget.get(targetIdx) ?? [];
      if (callers.length === 0) dynamicUsageByTarget.set(targetIdx, callers);
      callers.push(usageText);
    }

    if (bindingsByTarget.size > 0) {
      const usedByTargetIdx = new Map();
      for (const [target, bindings] of bindingsByTarget) {
        const targetIdx = fileIndexByPath.get(target);
        if (targetIdx === undefined) continue;
        if (targetIdx !== fileIdx) addDependent(targetIdx, fileIdx);
        const usedNames = new Set();
        for (const [localName, originalName] of bindings) {
          if (originalName === "*") {
            collectNamespaceMembers(usageText, localName, usedNames);
          } else if (hasWordInText(usageText, localName)) {
            usedNames.add(originalName);
          }
        }
        if (usedNames.size > 0) usedByTargetIdx.set(targetIdx, usedNames);
      }
      if (usedByTargetIdx.size > 0) usedNamesByDependent.set(fileIdx, usedByTargetIdx);
    }

    const reexports = reexportsFor(file, sourceText, srcRoot, sourceFiles, aliasCache);
    if (reexports.size > 0) {
      const reexportsByTargetIdx = new Map();
      for (const [target, mapping] of reexports) {
        const targetIdx = fileIndexByPath.get(target);
        if (targetIdx === undefined) continue;
        reexportsByTargetIdx.set(targetIdx, mapping);
        if (targetIdx !== fileIdx) addDependent(targetIdx, fileIdx);
      }
      if (reexportsByTargetIdx.size > 0) reexportsByFile.set(fileIdx, reexportsByTargetIdx);
    }

    if (sourceText.includes("export")) {
      const defMatch =
        sourceText.match(EXPORT_DEFAULT_FN_RE)?.[1] ??
        sourceText.match(EXPORT_DEFAULT_ID_RE)?.[1] ??
        null;
      if (defMatch) defaultExportName.set(fileIdx, defMatch);
      if (file.endsWith(".tsx") && isConventionFlags[fileIdx] === 0) {
        const components = exportedComponents(sourceText);
        if (components.length > 0) {
          tsxExportedComponents.set(fileIdx, components);
          const selfUsed = new Set(components.filter((name) => isSelfRenderedComponent(sourceText, name)));
          if (selfUsed.size > 0) selfRenderedComponents.set(fileIdx, selfUsed);
        }
      }
    }
  }

  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(READ_CONCURRENCY, fileCount) }, async () => {
      while (nextIndex < fileCount) {
        const idx = nextIndex;
        nextIndex += 1;
        const text = await fsp.readFile(allFiles[idx], "utf8");
        processFile(idx, text);
      }
    }),
  );

  function componentIsUsedExternally(moduleIdx, component) {
    const queue = [[moduleIdx, component]];
    const visited = new Set([`${moduleIdx}#${component}`]);
    for (let head = 0; head < queue.length; head += 1) {
      const [currentIdx, currentName] = queue[head];
      if (currentIdx !== moduleIdx && hasDynamicImporter[currentIdx] === 1) {
        const callers = dynamicUsageByTarget.get(currentIdx) ?? [];
        const isDefault = defaultExportName.get(currentIdx) === currentName;
        if (callers.some((text) => hasWordInText(text, currentName) || (isDefault && text.includes("import(")))) return true;
      }
      const dependents = dependentsByTarget.get(currentIdx);
      if (!dependents) continue;
      for (const dependentIdx of dependents) {
        const reexports = reexportsByFile.get(dependentIdx)?.get(currentIdx);
        if (reexports) {
          for (const [exportedName, originalName] of reexports) {
            const forwards = originalName === currentName ? exportedName : originalName === "*" && exportedName === "*" ? currentName : null;
            if (forwards === null) continue;
            const key = `${dependentIdx}#${forwards}`;
            if (!visited.has(key)) { visited.add(key); queue.push([dependentIdx, forwards]); }
          }
        }
        const usedNames = usedNamesByDependent.get(dependentIdx)?.get(currentIdx);
        if (usedNames && (usedNames.has(currentName) || (usedNames.has("default") && defaultExportName.get(currentIdx) === currentName))) return true;
      }
    }
    return false;
  }

  function hasOtherExternalRuntimeConsumer(moduleIdx, excludedComponent) {
    const components = tsxExportedComponents.get(moduleIdx) ?? [];
    if (components.some((other) => other !== excludedComponent && componentIsUsedExternally(moduleIdx, other))) return true;
    const componentSet = new Set(components);
    for (const dependentIdx of dependentsByTarget.get(moduleIdx) ?? []) {
      for (const name of usedNamesByDependent.get(dependentIdx)?.get(moduleIdx) ?? []) {
        if (name !== excludedComponent && !componentSet.has(name)) return true;
      }
    }
    return false;
  }

  function componentIsUsed(moduleIdx, component) {
    return componentIsUsedExternally(moduleIdx, component) ||
      Boolean(selfRenderedComponents.get(moduleIdx)?.has(component) && hasOtherExternalRuntimeConsumer(moduleIdx, component));
  }

  const findings = [];
  for (let i = 0; i < fileCount; i += 1) {
    if (isTestFlags[i] === 1 || isConventionFlags[i] === 1) continue;
    const repoPath = repoPaths[i];
    const hasProduct = hasProductImporter[i] === 1;
    const hasTest = hasTestImporter[i] === 1;

    if (!hasProduct && !hasTest) {
      findings.push({ category: "orphan-module", path: repoPath, name: null });
      continue;
    }
    if (!hasProduct) {
      findings.push({ category: "test-only-module", path: repoPath, name: null });
      continue;
    }
    if (hasDynamicImporter[i] === 1) continue;
    const components = tsxExportedComponents.get(i);
    if (!components) continue;
    for (const component of components) {
      if (!componentIsUsed(i, component)) {
        findings.push({ category: "unmounted-component", path: repoPath, name: component });
      }
    }
  }

  findings.sort((a, b) =>
    `${a.category}:${a.path}#${a.name ?? ""}`.localeCompare(`${b.category}:${b.path}#${b.name ?? ""}`),
  );
  return findings;
}

function findingKey(finding) {
  return `${finding.category}:${finding.path}${finding.name ? `#${finding.name}` : ""}`;
}

function readBaseline(root, baselinePath) {
  const absolute = resolve(root, baselinePath);
  if (!existsSync(absolute)) return { entries: [], missing: true };
  const parsed = JSON.parse(readFileSync(absolute, "utf8"));
  const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
  return { entries: entries.map((entry) => (typeof entry === "string" ? entry : findingKey(entry))), missing: false };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const findings = await analyze(args);
  const keys = findings.map(findingKey);
  const keySet = new Set(keys);

  if (args.writeBaseline) {
    const baseline = {
      $comment:
        "Known unconnected code at gate adoption. Shrink this list by wiring modules up or deleting them; --check fails on any finding not listed here.",
      entries: keys,
    };
    writeFileSync(resolve(args.root, args.baseline), `${JSON.stringify(baseline, null, 2)}\n`);
    console.log(`check-unconnected-code: baseline written (${keys.length} entries) -> ${args.baseline}`);
    return;
  }

  const { entries: baselineKeys, missing: baselineMissing } = readBaseline(args.root, args.baseline);
  const baselineSet = new Set(baselineKeys);
  const newFindings = findings.filter((finding) => !baselineSet.has(findingKey(finding)));
  const resolvedKeys = baselineKeys.filter((key) => !keySet.has(key));

  const report = {
    tool: "check-unconnected-code",
    src: args.src,
    totalFindings: findings.length,
    byCategory: findings.reduce((acc, finding) => {
      acc[finding.category] = (acc[finding.category] ?? 0) + 1;
      return acc;
    }, {}),
    findings,
    newFindings,
    resolvedBaselineEntries: resolvedKeys,
  };

  if (args.report) {
    writeFileSync(resolve(args.root, args.report), `${JSON.stringify(report, null, 2)}\n`);
  }

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `check-unconnected-code: ${findings.length} unconnected finding(s) ` +
        `(${report.byCategory["orphan-module"] ?? 0} orphan-module, ` +
        `${report.byCategory["test-only-module"] ?? 0} test-only-module, ` +
        `${report.byCategory["unmounted-component"] ?? 0} unmounted-component), ` +
        `${newFindings.length} new vs baseline, ${resolvedKeys.length} baseline entr(ies) resolved.`,
    );
    for (const finding of findings) {
      const marker = baselineSet.has(findingKey(finding)) ? "known" : "NEW";
      console.log(`- [${marker}] ${findingKey(finding)}`);
    }
    for (const key of resolvedKeys) {
      console.log(`- [resolved] ${key} (remove from baseline)`);
    }
  }

  if (args.check) {
    if (baselineMissing) {
      console.error(
        `check-unconnected-code: baseline not found at ${args.baseline}. ` +
          "Run `node scripts/check-unconnected-code.mjs --write-baseline` once and commit the result.",
      );
      process.exit(1);
    }
    if (newFindings.length > 0) {
      console.error(
        `check-unconnected-code: gate failed — ${newFindings.length} new unconnected finding(s) not in baseline. ` +
          "Mount the component/module, or (reviewed only) refresh the baseline with --write-baseline.",
      );
      process.exit(1);
    }
    console.log("check-unconnected-code: gate passed (no new unconnected code).");
  }
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (invokedDirectly) main();
