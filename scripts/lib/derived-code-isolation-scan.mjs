/**
 * 바이너리 유래 코드 격리 래칫 — 제품 코드 수집과 판정(순수 계산 + git ls-files).
 *
 * 대상 파일: git 이 아는(추적 + 무시되지 않은 신규) apps/<앱>/src · packages/<패키지>/src 의 제품 코드.
 * 판정은 TypeScript 파서로 한다. 주석·문자열·JSX 텍스트를 구분해야 오탐이 없기 때문이다.
 *
 * 금지 export 가져오기 추적:
 * - 지정자는 상대 경로, tsconfig `paths`(예: `@/`), 워크스페이스 패키지 이름(package.json `exports`)으로 직접 푼다.
 *   node_modules 를 거치지 않으므로 체크아웃 방식(심볼릭 링크·worktree)과 상관없이 같은 결과가 나온다.
 * - `export * from` · `export { a } from` 로 금지 이름을 다시 내보내는 파일은 "경유 모듈"이 된다. 경유 모듈을
 *   가져오는 파일은 실제로 금지 이름을 가져올 때만 센다(이름 단위). 모듈 전체 금지는 어떤 가져오기든 센다.
 * - 동적 `import()` · `import x = require()` · `import("x").T` 는 쓰는 이름을 알 수 없어 보수적으로 센다.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

import {
  ANALYSIS_MARKER_PATTERN, BINARY_TOKEN_PATTERN, BRAND_TEXT_PATTERN, DERIVED_MODULES, MARKER_FILE_HINT, MARKER_RULES,
  VENDOR_PATTERN, isCleanRoomPolicyNote, isProductSourceFile,
} from "./derived-code-isolation-policy.mjs";

const CODE_EXTENSIONS = Object.freeze([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const JS_TO_TS = new Map([[".js", [".ts", ".tsx"]], [".jsx", [".tsx"]], [".mjs", [".mts"]], [".cjs", [".cts"]]]);
const MAX_TRACE_ROUNDS = 16;

export const compareText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

function git(root, args) {
  const result = spawnSync("git", ["-c", "core.quotepath=false", ...args], {
    cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} 실패(저장소 루트가 맞는지 확인하세요): ${result.stderr.trim()}`);
  return result.stdout.split("\0").filter(Boolean);
}

/** apps/ · packages/ 아래에서 git 이 아는 파일(작업 트리에서 지운 파일·sparse 제외 파일 제외). */
export function listWorkspaceFiles(root) {
  const present = new Set();
  const excluded = new Set();
  for (const entry of git(root, ["ls-files", "-z", "-t", "-c", "-d", "-o", "--exclude-standard", "--", "apps", "packages"])) {
    const tag = entry[0];
    const file = entry.slice(2);
    if (tag === "R" || tag === "S") excluded.add(file);
    else present.add(file);
  }
  for (const file of excluded) present.delete(file);
  return [...present].sort(compareText);
}

function scriptKindFor(file) {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/u.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

export function parseSource(file, text) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, scriptKindFor(file));
}

/* ------------------------------------------------------------------------------------------------ */
/* 주석 · 문자열 · JSX 텍스트 단위와 표기 규칙                                                          */
/* ------------------------------------------------------------------------------------------------ */

const isJsDocNode = (node) => node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;

/**
 * 파일의 주석 덩어리(연달아 붙은 줄 주석·블록 주석은 하나)와 문자열·템플릿 조각·JSX 텍스트 범위.
 * 주석은 모든 토큰의 앞 공백 구간에서만 찾는다. 그래서 문자열·정규식·JSX 텍스트 안의 `//` 는 주석이 아니다.
 */
export function collectTextUnits(sourceFile) {
  const text = sourceFile.text;
  const literals = [];
  const commentEnds = new Map();
  const scanTrivia = (pos) => {
    for (const range of ts.getLeadingCommentRanges(text, pos) ?? []) commentEnds.set(range.pos, range.end);
  };
  const visit = (node) => {
    if (isJsDocNode(node)) return;
    if (node.kind === ts.SyntaxKind.JsxText) {
      literals.push({ kind: "jsx-text", start: node.pos, end: node.end });
      return;
    }
    if (
      node.kind === ts.SyntaxKind.StringLiteral || node.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral
      || node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle
      || node.kind === ts.SyntaxKind.TemplateTail
    ) {
      literals.push({ kind: "string", start: node.getStart(sourceFile), end: node.end });
    }
    scanTrivia(node.pos);
    for (const child of node.getChildren(sourceFile)) visit(child);
  };
  visit(sourceFile);

  const comments = [];
  for (const [start, end] of [...commentEnds.entries()].sort((left, right) => left[0] - right[0])) {
    const previous = comments.at(-1);
    const gap = previous ? text.slice(previous.end, start) : null;
    if (previous && /^[ \t]*\r?\n?[ \t]*$/u.test(gap)) previous.end = Math.max(previous.end, end);
    else comments.push({ kind: "comment", start, end });
  }
  const withText = (unit) => ({ ...unit, text: text.slice(unit.start, unit.end) });
  return { comments: comments.map(withText), literals: literals.map(withText) };
}

function createLineLookup(text) {
  const starts = [0];
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) starts.push(index + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
}

/**
 * 한 파일의 표기 규칙 판정.
 * @returns {{ counts: Record<string, number>, lines: Record<string, number[]> }}
 */
export function scanMarkers(file, text) {
  const counts = Object.fromEntries(MARKER_RULES.map((rule) => [rule, 0]));
  const lines = Object.fromEntries(MARKER_RULES.map((rule) => [rule, []]));
  if (!MARKER_FILE_HINT.test(text)) return { counts, lines };
  const { comments, literals } = collectTextUnits(parseSource(file, text));
  const lineOf = createLineLookup(text);
  const add = (rule, offset) => {
    counts[rule] += 1;
    lines[rule].push(lineOf(offset));
  };
  const policyNotes = comments.filter((unit) => isCleanRoomPolicyNote(unit.text));
  const insidePolicyNote = (offset) => policyNotes.some((unit) => offset >= unit.start && offset < unit.end);

  for (const match of text.matchAll(BINARY_TOKEN_PATTERN)) {
    if (!insidePolicyNote(match.index)) add("binary-token", match.index);
  }
  for (const unit of [...comments, ...literals]) {
    if (unit.kind === "comment" && isCleanRoomPolicyNote(unit.text)) continue;
    if (VENDOR_PATTERN.test(unit.text)) {
      for (const match of unit.text.matchAll(ANALYSIS_MARKER_PATTERN)) add("analysis-marker", unit.start + match.index);
    }
    if (unit.kind !== "comment") {
      for (const match of unit.text.matchAll(BRAND_TEXT_PATTERN)) add("brand-text", unit.start + match.index);
    }
  }
  for (const rule of MARKER_RULES) lines[rule].sort((left, right) => left - right);
  return { counts, lines };
}

/* ------------------------------------------------------------------------------------------------ */
/* 지정자 해석                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

function readPathAliases(root) {
  const configPath = path.join(root, "tsconfig.json");
  if (!fs.existsSync(configPath)) return [];
  const loaded = ts.readConfigFile(configPath, ts.sys.readFile);
  if (loaded.error) {
    throw new Error(`tsconfig.json 을 읽을 수 없습니다: ${ts.flattenDiagnosticMessageText(loaded.error.messageText, "\n")}`);
  }
  const parsed = ts.parseJsonConfigFileContent({ ...loaded.config, include: [], files: [] }, ts.sys, root, undefined, configPath);
  const base = parsed.options.baseUrl ?? parsed.options.pathsBasePath ?? root;
  return Object.entries(parsed.options.paths ?? {}).map(([pattern, targets]) => {
    const star = pattern.indexOf("*");
    return {
      prefix: star >= 0 ? pattern.slice(0, star) : pattern,
      suffix: star >= 0 ? pattern.slice(star + 1) : "",
      wildcard: star >= 0,
      targets: targets.filter((target) => !/\.d\.[cm]?ts$/u.test(target))
        .map((target) => path.relative(root, path.resolve(base, target)).split(path.sep).join("/")),
    };
  }).sort((left, right) => right.prefix.length - left.prefix.length);
}

function exportTarget(entry) {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") {
    for (const condition of ["import", "default", "browser", "types", "node", "require"]) {
      const target = exportTarget(entry[condition]);
      if (target) return target;
    }
  }
  return null;
}

function readWorkspacePackages(root, files) {
  const packages = new Map();
  for (const file of files) {
    const match = /^((?:apps|packages)\/[^/]+)\/package\.json$/u.exec(file);
    if (!match) continue;
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
    } catch {
      continue; // 깨진 package.json 은 카탈로그 게이트가 잡는다.
    }
    if (typeof manifest.name !== "string") continue;
    const exportsField = manifest.exports;
    const conditional = exportsField && typeof exportsField === "object" && Object.keys(exportsField).some((key) => key.startsWith("."));
    packages.set(manifest.name, {
      dir: match[1],
      entries: conditional ? exportsField : exportsField === undefined ? null : { ".": exportsField },
      main: manifest.module ?? manifest.main ?? manifest.types ?? "index",
    });
  }
  return packages;
}

/**
 * 저장소 파일 목록만으로 지정자를 푸는 해석기.
 * @returns {{ resolve: (specifier: string, fromFile: string) => string | null, packageSpecifiers: Map<string, Set<string>> }}
 */
export function createWorkspaceResolver(root, files) {
  const fileSet = new Set(files);
  const aliases = readPathAliases(root);
  const packages = readWorkspacePackages(root, files);

  const probe = (relativeBase) => {
    const base = path.posix.normalize(relativeBase);
    if (base.startsWith("../") || base === "..") return null;
    const extension = path.posix.extname(base);
    if (CODE_EXTENSIONS.includes(extension) && fileSet.has(base)) return base;
    for (const alternative of JS_TO_TS.get(extension) ?? []) {
      const candidate = `${base.slice(0, -extension.length)}${alternative}`;
      if (fileSet.has(candidate)) return candidate;
    }
    for (const suffix of CODE_EXTENSIONS) if (fileSet.has(`${base}${suffix}`)) return `${base}${suffix}`;
    for (const suffix of CODE_EXTENSIONS) if (fileSet.has(`${base}/index${suffix}`)) return `${base}/index${suffix}`;
    return null;
  };

  const resolvePackage = (specifier) => {
    const parts = specifier.split("/");
    const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
    const manifest = packages.get(name);
    if (!manifest) return null;
    const subpath = `.${specifier.slice(name.length)}`;
    if (!manifest.entries) return probe(`${manifest.dir}/${subpath === "." ? manifest.main : subpath.slice(2)}`);
    const direct = manifest.entries[subpath];
    if (direct !== undefined) {
      const target = exportTarget(direct);
      return target ? probe(`${manifest.dir}/${target}`) : null;
    }
    for (const [key, value] of Object.entries(manifest.entries)) {
      const star = key.indexOf("*");
      if (star < 0) continue;
      const prefix = key.slice(0, star);
      const suffix = key.slice(star + 1);
      if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix) || subpath.length < prefix.length + suffix.length) continue;
      const target = exportTarget(value);
      if (target) {
        const matchedPath = subpath.slice(prefix.length, subpath.length - suffix.length);
        // Node export patterns substitute every wildcard with the same literal path.
        return probe(`${manifest.dir}/${target.split("*").join(matchedPath)}`);
      }
    }
    return null;
  };

  const nonRelativeCache = new Map();
  const resolve = (rawSpecifier, fromFile) => {
    const specifier = rawSpecifier.split("?", 1)[0];
    if (specifier.startsWith("./") || specifier.startsWith("../") || specifier === "." || specifier === "..") {
      return probe(path.posix.join(path.posix.dirname(fromFile), specifier));
    }
    if (nonRelativeCache.has(specifier)) return nonRelativeCache.get(specifier);
    let resolved = null;
    for (const alias of aliases) {
      const matches = alias.wildcard
        ? specifier.startsWith(alias.prefix) && specifier.endsWith(alias.suffix) && specifier.length >= alias.prefix.length + alias.suffix.length
        : specifier === alias.prefix;
      if (!matches) continue;
      const captured = alias.wildcard ? specifier.slice(alias.prefix.length, specifier.length - alias.suffix.length) : "";
      for (const target of alias.targets) {
        // Alias wildcards substitute every "*" with the same captured path segment.
        const candidate = probe(alias.wildcard ? target.split("*").join(captured) : target);
        if (candidate) { resolved = candidate; break; }
      }
      if (resolved) break;
    }
    if (!resolved) resolved = resolvePackage(specifier);
    nonRelativeCache.set(specifier, resolved);
    return resolved;
  };

  const packageSpecifiers = new Map();
  for (const [name, manifest] of packages) {
    for (const key of Object.keys(manifest.entries ?? { ".": null })) {
      if (key.includes("*")) continue;
      const specifier = key === "." ? name : `${name}${key.slice(1)}`;
      const target = resolve(specifier, `${manifest.dir}/package.json`);
      if (!target) continue;
      if (!packageSpecifiers.has(target)) packageSpecifiers.set(target, new Set());
      packageSpecifiers.get(target).add(specifier);
    }
  }
  return { resolve, packageSpecifiers };
}

/* ------------------------------------------------------------------------------------------------ */
/* 가져오기 · 다시 내보내기                                                                          */
/* ------------------------------------------------------------------------------------------------ */

const literalText = (node) => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null);
const isExported = (statement) => (ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [])
  .some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
const isDefault = (statement) => (ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [])
  .some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);

function addBindingNames(name, out) {
  if (ts.isIdentifier(name)) out.add(name.text);
  else for (const element of name.elements) if (!ts.isOmittedExpression(element)) addBindingNames(element.name, out);
}

/** 파일이 가져오거나 다시 내보내는 모듈 참조 목록. */
export function collectModuleReferences(sourceFile) {
  const references = [];
  const add = (node, reference) => {
    const specifier = literalText(node);
    if (specifier !== null) references.push({ specifier, ...reference });
  };
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const names = new Set();
      let namespace = null;
      if (clause?.name) names.add("default");
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) namespace = bindings.name.text;
      else if (bindings) for (const element of bindings.elements) names.add((element.propertyName ?? element.name).text);
      add(statement.moduleSpecifier, { kind: "import", names, namespace, sideEffect: !clause });
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      const clause = statement.exportClause;
      if (!clause) add(statement.moduleSpecifier, { kind: "reexport", all: true });
      else if (ts.isNamespaceExport(clause)) add(statement.moduleSpecifier, { kind: "reexport", namespaceExport: clause.name.text });
      else {
        const mapping = new Map(clause.elements.map((element) => [(element.propertyName ?? element.name).text, element.name.text]));
        add(statement.moduleSpecifier, { kind: "reexport", mapping });
      }
    } else if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)) {
      add(statement.moduleReference.expression, { kind: "opaque" });
    }
  }
  if (/\bimport\s*\(/u.test(sourceFile.text)) {
    const visit = (node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0], { kind: "opaque" });
      else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal, { kind: "opaque" });
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return references;
}

/** 모듈이 내보내는 이름(`export * from` 은 따라가서 펼친다). */
export function collectExportedNames(sourceFile, resolveStar) {
  const names = new Set();
  for (const statement of sourceFile.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (!statement.moduleSpecifier && clause && ts.isNamedExports(clause)) {
        for (const element of clause.elements) names.add(element.name.text);
      } else if (statement.moduleSpecifier && !clause) {
        for (const name of resolveStar(literalText(statement.moduleSpecifier))) if (name !== "default") names.add(name);
      } else if (clause && ts.isNamespaceExport(clause)) names.add(clause.name.text);
      else if (clause) for (const element of clause.elements) names.add(element.name.text);
    } else if (ts.isExportAssignment(statement)) {
      names.add("default");
    } else if (isExported(statement)) {
      if (isDefault(statement)) names.add("default");
      else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) addBindingNames(declaration.name, names);
      } else if (statement.name && ts.isIdentifier(statement.name)) names.add(statement.name.text);
    }
  }
  return names;
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** 참조 하나가 실제로 쓰는 금지 이름과, 다시 내보내면 그 파일이 내보내게 되는 이름. */
function useOfReference(reference, available, text) {
  const used = new Set();
  const forwarded = new Set();
  if (reference.kind === "opaque") {
    for (const name of available) used.add(name);
  } else if (reference.kind === "import") {
    for (const name of reference.names) if (available.has(name)) used.add(name);
    if (reference.namespace) {
      for (const name of available) {
        if (new RegExp(`\\b${escapeRegExp(reference.namespace)}\\s*\\.\\s*${escapeRegExp(name)}\\b`, "u").test(text)) used.add(name);
      }
    }
  } else if (reference.all) {
    for (const name of available) if (name !== "default") { used.add(name); forwarded.add(name); }
  } else if (reference.namespaceExport) {
    for (const name of available) used.add(name);
    if (used.size > 0) forwarded.add(reference.namespaceExport);
  } else {
    for (const [original, exported] of reference.mapping) if (available.has(original)) { used.add(original); forwarded.add(exported); }
  }
  return { used, forwarded };
}

function hintsFor(file, packageSpecifiers) {
  const hints = new Set(packageSpecifiers.get(file) ?? []);
  const parts = file.split("/");
  const stem = parts.at(-1).replace(/\.[^.]+$/u, "");
  if (stem !== "index") hints.add(stem);
  else if (parts.at(-2) && parts.at(-2) !== "src") hints.add(parts.at(-2));
  else if (parts.length >= 3) hints.add(parts.at(-3));
  return hints;
}

/**
 * 금지 export 를 가져오는 제품 파일을 찾는다.
 * @returns {{ imports: Map<string, Map<string, { names: Set<string>, via: Set<string> }>>, notices: string[] }}
 */
export function traceDerivedImports({
  productFiles, readText, resolver, modules = DERIVED_MODULES, fileExists, preseededHints = null, preseededCandidates = null,
}) {
  const parsed = new Map();
  const sourceOf = (file) => {
    if (!parsed.has(file)) parsed.set(file, parseSource(file, readText(file)));
    return parsed.get(file);
  };
  const exportedCache = new Map();
  const exportedNamesOf = (file, trail = new Set()) => {
    if (exportedCache.has(file)) return exportedCache.get(file);
    if (trail.has(file)) return new Set();
    trail.add(file);
    const names = collectExportedNames(sourceOf(file), (specifier) => {
      const target = specifier === null ? null : resolver.resolve(specifier, file);
      return target ? exportedNamesOf(target, trail) : [];
    });
    exportedCache.set(file, names);
    return names;
  };

  const notices = [];
  const whole = new Set();
  /** @type {Map<string, Map<string, Set<string>>>} target -> banned module -> 금지 이름(target 이 내보내는 이름 기준) */
  const reach = new Map();
  for (const entry of modules) {
    const present = fileExists(entry.path);
    if (!present) {
      if (entry.state === "live") notices.push(`금지 목록의 모듈이 없습니다(정리했다면 state 를 "deleted" 로 바꾸세요): ${entry.path}`);
      continue;
    }
    if (entry.state === "deleted") notices.push(`지운 바이너리 유래 모듈이 같은 경로에 다시 생겼습니다: ${entry.path}`);
    const exported = exportedNamesOf(entry.path);
    let banned = exported;
    if (entry.exports) {
      const missing = entry.exports.filter((name) => !exported.has(name));
      if (missing.length > 0) notices.push(`금지 export 가운데 모듈에 없는 이름 ${missing.length}개(${entry.path}): ${missing.join(", ")}`);
      banned = new Set(entry.exports.filter((name) => exported.has(name)));
    } else {
      whole.add(entry.path);
    }
    reach.set(entry.path, new Map([[entry.path, new Set(banned)]]));
  }

  const imports = new Map();
  const record = (module, importer, target, used) => {
    if (!imports.has(module)) imports.set(module, new Map());
    const row = imports.get(module).get(importer) ?? { names: new Set(), via: new Set() };
    for (const name of used) row.names.add(name);
    if (target !== module) row.via.add(target);
    imports.get(module).set(importer, row);
  };

  const candidates = preseededCandidates ? new Map(preseededCandidates) : new Map();
  const scannedHints = preseededHints ? new Set(preseededHints) : new Set();
  const referenceCache = new Map();
  for (let round = 0; round < MAX_TRACE_ROUNDS; round += 1) {
    const freshHints = new Set();
    for (const target of reach.keys()) {
      for (const hint of hintsFor(target, resolver.packageSpecifiers)) if (!scannedHints.has(hint)) freshHints.add(hint);
    }
    if (freshHints.size > 0) {
      for (const file of productFiles) {
        if (candidates.has(file)) continue;
        const text = readText(file);
        for (const hint of freshHints) if (text.includes(hint)) { candidates.set(file, text); break; }
      }
      for (const hint of freshHints) scannedHints.add(hint);
    }
    let grew = false;
    for (const [file, text] of candidates) {
      if (!referenceCache.has(file)) referenceCache.set(file, collectModuleReferences(sourceOf(file)));
      for (const reference of referenceCache.get(file)) {
        const target = resolver.resolve(reference.specifier, file);
        if (!target || target === file || !reach.has(target)) continue;
        for (const [module, available] of reach.get(target)) {
          const { used, forwarded } = useOfReference(reference, available, text);
          if (used.size > 0 || (target === module && whole.has(module))) record(module, file, target, used);
          if (forwarded.size === 0) continue;
          if (!reach.has(file)) reach.set(file, new Map());
          const carried = reach.get(file).get(module) ?? new Set();
          const before = carried.size;
          for (const name of forwarded) carried.add(name);
          reach.get(file).set(module, carried);
          if (carried.size > before) grew = true;
        }
      }
    }
    if (!grew) break;
    if (round === MAX_TRACE_ROUNDS - 1) notices.push(`다시 내보내기 추적이 ${MAX_TRACE_ROUNDS}회 안에 끝나지 않았습니다. 순환 재수출을 확인하세요.`);
  }
  return { imports, notices };
}

/* ------------------------------------------------------------------------------------------------ */
/* 저장소 전체 판정                                                                                  */
/* ------------------------------------------------------------------------------------------------ */

/**
 * @returns {{
 *   productFileCount: number,
 *   derivedImports: Map<string, Map<string, { names: Set<string>, via: Set<string> }>>,
 *   markers: Record<string, Map<string, { count: number, lines: number[] }>>,
 *   notices: string[],
 * }}
 */
export function scanRepository({ root, modules = DERIVED_MODULES }) {
  const files = listWorkspaceFiles(root);
  const fileSet = new Set(files);
  const productFiles = files.filter(isProductSourceFile);
  const resolver = createWorkspaceResolver(root, files);
  const liveTargets = new Set(
    modules.filter((entry) => entry.state === "live" && fileSet.has(entry.path)).map((entry) => entry.path),
  );
  const initialHints = new Set();
  for (const target of liveTargets) {
    for (const hint of hintsFor(target, resolver.packageSpecifiers)) initialHints.add(hint);
  }
  const initialHintList = [...initialHints];
  const cachedTexts = new Map();
  const preseededCandidates = new Map();
  const moduleCandidateFiles = [];

  const markers = Object.fromEntries(MARKER_RULES.map((rule) => [rule, new Map()]));
  for (const file of productFiles) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    const { counts, lines } = scanMarkers(file, text);
    for (const rule of MARKER_RULES) if (counts[rule] > 0) markers[rule].set(file, { count: counts[rule], lines: lines[rule] });
    if (liveTargets.has(file)) cachedTexts.set(file, text);
    const hasImportOrExportFrom = text.includes("import") || (text.includes("export") && text.includes("from"));
    if (!hasImportOrExportFrom) continue;
    moduleCandidateFiles.push(file);
    for (let i = 0; i < initialHintList.length; i += 1) {
      if (text.includes(initialHintList[i])) {
        preseededCandidates.set(file, text);
        cachedTexts.set(file, text);
        break;
      }
    }
  }
  const readText = (file) => cachedTexts.get(file) ?? fs.readFileSync(path.join(root, file), "utf8");
  // 가져오는 쪽과 경유 모듈 후보는 제품 파일만이다(시험 파일은 대상이 아니다).
  const { imports, notices } = traceDerivedImports({
    productFiles: moduleCandidateFiles,
    readText,
    resolver,
    modules,
    fileExists: (file) => fileSet.has(file),
    preseededHints: initialHints,
    preseededCandidates,
  });
  return { productFileCount: productFiles.length, derivedImports: imports, markers, notices };
}
