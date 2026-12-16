import fs from "node:fs";
import path from "node:path";

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const FALLBACK_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const SKIP_DIRECTORIES = new Set(["node_modules", "dist", ".git", "__tests__", "generated"]);
const DECLARATION_PATTERN = /\.d\.(?:ts|mts|cts)$/u;
const TEST_FILE_PATTERN = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;
const CODE_TS_PREFIX = /(?:^|[^A-Za-z0-9_$])(?:import|export)(?![A-Za-z0-9_$])/u;

export function compareLex(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function toPosix(value) {
  return value.split(path.sep).join("/");
}

function walkDirectory(root, dir, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((left, right) => compareLex(left.name, right.name));
  for (const entry of entries) {
    if (SKIP_DIRECTORIES.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDirectory(root, fullPath, out);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name);
    if (!SOURCE_EXTENSIONS.has(ext)) continue;
    if (DECLARATION_PATTERN.test(entry.name) || TEST_FILE_PATTERN.test(entry.name)) continue;
    out.push(toPosix(path.relative(root, fullPath)));
  }
}

export function listProductionSourceFiles(root) {
  const searchDirs = [
    path.join(root, "apps/web/src"),
    path.join(root, "apps/api/src"),
    path.join(root, "apps/admin-web/src"),
  ];
  const packagesDir = path.join(root, "packages");
  if (fs.existsSync(packagesDir) && fs.statSync(packagesDir).isDirectory()) {
    const pkgEntries = fs.readdirSync(packagesDir, { withFileTypes: true });
    pkgEntries.sort((left, right) => compareLex(left.name, right.name));
    for (const entry of pkgEntries) {
      if (entry.isDirectory()) {
        searchDirs.push(path.join(packagesDir, entry.name, "src"));
      }
    }
  }
  const files = [];
  for (const dir of searchDirs) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      walkDirectory(root, dir, files);
    }
  }
  files.sort(compareLex);
  return files;
}

function isPrefixPunctCode(ch) {
  return ch === 40 || ch === 91 || ch === 123 || ch === 44 || ch === 59 || ch === 58
    || ch === 61 || ch === 63 || ch === 33 || ch === 38 || ch === 124 || ch === 94
    || ch === 126 || ch === 43 || ch === 45 || ch === 42 || ch === 37;
}

const REGEX_KEYWORDS = new Set([
  "return", "case", "throw", "delete", "void", "typeof", "in", "instanceof", "new", "of", "await", "yield", "else", "default", "export",
]);

function isRegexKeywordCandidate(ch, len) {
  if (len < 2 || len > 10) return false;
  return ch === 114 || ch === 99 || ch === 116 || ch === 100 || ch === 118
    || ch === 105 || ch === 110 || ch === 111 || ch === 97 || ch === 121 || ch === 101;
}

function isIdentStart(ch) {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 95 || ch === 36 || ch >= 128;
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= 48 && ch <= 57);
}

function skipString(source, start, quote) {
  let i = start + 1;
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 92) {
      i += 2;
      continue;
    }
    if (ch === quote) return { end: i + 1, value: source.slice(start + 1, i) };
    i += 1;
  }
  return { end: source.length, value: source.slice(start + 1) };
}

function skipRegex(source, start) {
  let i = start + 1;
  let inClass = false;
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 92) {
      i += 2;
      continue;
    }
    if (ch === 91) inClass = true;
    else if (ch === 93) inClass = false;
    else if (ch === 47 && !inClass) {
      i += 1;
      while (i < source.length && isIdentPart(source.charCodeAt(i))) i += 1;
      return i;
    } else if (ch === 10 || ch === 13) {
      return start + 1;
    }
    i += 1;
  }
  return source.length;
}

function skipTemplateLiteral(source, start, braceStack) {
  let i = start + 1;
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 92) {
      i += 2;
      continue;
    }
    if (ch === 96) return i + 1;
    if (ch === 36 && source.charCodeAt(i + 1) === 123) {
      braceStack.push("template");
      return i + 2;
    }
    i += 1;
  }
  return source.length;
}

function skipTrivia(source, start) {
  let i = start;
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 0xfeff) {
      i += 1;
      continue;
    }
    if (ch === 47 && source.charCodeAt(i + 1) === 47) {
      i += 2;
      while (i < source.length && source.charCodeAt(i) !== 10 && source.charCodeAt(i) !== 13) i += 1;
      continue;
    }
    if (ch === 47 && source.charCodeAt(i + 1) === 42) {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    break;
  }
  return i;
}

function readWord(source, start) {
  let i = start + 1;
  while (i < source.length && isIdentPart(source.charCodeAt(i))) i += 1;
  return { end: i, value: source.slice(start, i) };
}

function namedBlockIsAllTypeOnly(items) {
  if (items.length === 0) return false;
  for (const parts of items) {
    if (parts.length < 2 || parts[0] !== "type" || parts[1] === "as") return false;
  }
  return true;
}

function parseNamedBlock(source, startBrace) {
  let i = skipTrivia(source, startBrace + 1);
  const items = [];
  let current = [];
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 125) {
      if (current.length > 0) items.push(current);
      return { end: i + 1, allTypeOnly: namedBlockIsAllTypeOnly(items) };
    }
    if (ch === 44) {
      if (current.length > 0) items.push(current);
      current = [];
      i = skipTrivia(source, i + 1);
      continue;
    }
    if (ch === 34 || ch === 39) {
      const str = skipString(source, i, ch);
      current.push(JSON.stringify(str.value));
      i = skipTrivia(source, str.end);
      continue;
    }
    if (isIdentStart(ch)) {
      const word = readWord(source, i);
      current.push(word.value);
      i = skipTrivia(source, word.end);
      continue;
    }
    i = skipTrivia(source, i + 1);
  }
  return null;
}

function readStringSpecifier(source, start) {
  const i = skipTrivia(source, start);
  const ch = source.charCodeAt(i);
  if (ch !== 34 && ch !== 39) return null;
  return skipString(source, i, ch);
}

function tryReadImport(source, afterImport) {
  let i = skipTrivia(source, afterImport);
  const firstCh = source.charCodeAt(i);
  if (firstCh === 40 || firstCh === 46) return null;
  if (firstCh === 34 || firstCh === 39) {
    const str = skipString(source, i, firstCh);
    return { end: str.end, specifier: str.value, isTypeOnly: false, isWildcardBarrel: false };
  }
  let typeOnly = false;
  let allNamedTypeOnly = false;
  let hasDefault = false;
  let hasNamespace = false;
  let sawNamedBlock = false;
  if (isIdentStart(firstCh)) {
    const w = readWord(source, i);
    const nextPos = skipTrivia(source, w.end);
    const nextCh = source.charCodeAt(nextPos);
    if (w.value === "type" && nextCh !== 44 && !(isIdentStart(nextCh) && readWord(source, nextPos).value === "from")) {
      typeOnly = true;
      i = nextPos;
    } else if (w.value === "from" && (nextCh === 34 || nextCh === 39)) {
      return null;
    } else {
      hasDefault = true;
      i = nextPos;
    }
  }
  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 123) {
      const block = parseNamedBlock(source, i);
      if (!block) return null;
      sawNamedBlock = true;
      allNamedTypeOnly = block.allTypeOnly;
      i = skipTrivia(source, block.end);
      continue;
    }
    if (ch === 42) {
      hasNamespace = true;
      i = skipTrivia(source, i + 1);
      if (isIdentStart(source.charCodeAt(i))) i = skipTrivia(source, readWord(source, i).end);
      if (isIdentStart(source.charCodeAt(i))) i = skipTrivia(source, readWord(source, i).end);
      continue;
    }
    if (ch === 44) {
      i = skipTrivia(source, i + 1);
      continue;
    }
    if (isIdentStart(ch)) {
      const w = readWord(source, i);
      if (w.value === "from") {
        const str = readStringSpecifier(source, w.end);
        if (!str) return null;
        const isType = typeOnly || (!hasDefault && !hasNamespace && sawNamedBlock && allNamedTypeOnly);
        return { end: str.end, specifier: str.value, isTypeOnly: isType, isWildcardBarrel: false };
      }
      if (!hasDefault && !sawNamedBlock && !hasNamespace) hasDefault = true;
      i = skipTrivia(source, w.end);
      continue;
    }
    return null;
  }
  return null;
}

function tryReadExport(source, afterExport) {
  let i = skipTrivia(source, afterExport);
  let typeOnly = false;
  if (isIdentStart(source.charCodeAt(i))) {
    const w = readWord(source, i);
    if (w.value !== "type") return null;
    typeOnly = true;
    i = skipTrivia(source, w.end);
  }
  const ch = source.charCodeAt(i);
  if (ch === 42) {
    i = skipTrivia(source, i + 1);
    let wildcard = true;
    if (isIdentStart(source.charCodeAt(i))) {
      const w = readWord(source, i);
      if (w.value === "as") {
        wildcard = false;
        const nsPos = skipTrivia(source, w.end);
        if (!isIdentStart(source.charCodeAt(nsPos))) return null;
        i = skipTrivia(source, readWord(source, nsPos).end);
      }
    }
    if (!isIdentStart(source.charCodeAt(i))) return null;
    const fromWord = readWord(source, i);
    if (fromWord.value !== "from") return null;
    const str = readStringSpecifier(source, fromWord.end);
    if (!str) return null;
    return {
      end: str.end,
      specifier: str.value,
      isTypeOnly: typeOnly,
      isWildcardBarrel: wildcard && !typeOnly,
    };
  }
  if (ch === 123) {
    const block = parseNamedBlock(source, i);
    if (!block) return null;
    const afterBlock = skipTrivia(source, block.end);
    if (!isIdentStart(source.charCodeAt(afterBlock))) return null;
    const fromWord = readWord(source, afterBlock);
    if (fromWord.value !== "from") return null;
    const str = readStringSpecifier(source, fromWord.end);
    if (!str) return null;
    return {
      end: str.end,
      specifier: str.value,
      isTypeOnly: typeOnly || block.allTypeOnly,
      isWildcardBarrel: false,
    };
  }
  return null;
}

export function scanModuleReferences(source) {
  const runtimeSpecifiers = [];
  let hasWildcardBarrel = false;
  if (!CODE_TS_PREFIX.test(source)) {
    return { runtimeSpecifiers, hasWildcardBarrel };
  }
  const braceStack = [];
  let parenDepth = 0;
  let prevSigKind = "prefix";
  let prevSigCode = 0;
  let i = 0;

  while (i < source.length) {
    const ch = source.charCodeAt(i);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 0xfeff) {
      i += 1;
      continue;
    }
    if (ch === 47) {
      const next = source.charCodeAt(i + 1);
      if (next === 47) {
        i += 2;
        while (i < source.length && source.charCodeAt(i) !== 10 && source.charCodeAt(i) !== 13) i += 1;
        continue;
      }
      if (next === 42) {
        const end = source.indexOf("*/", i + 2);
        i = end < 0 ? source.length : end + 2;
        continue;
      }
      if (prevSigKind === "prefix") {
        i = skipRegex(source, i);
        prevSigKind = "exprEnd";
        prevSigCode = 47;
        continue;
      }
      prevSigKind = "prefix";
      prevSigCode = 47;
      i += 1;
      continue;
    }
    if (ch === 34 || ch === 39) {
      i = skipString(source, i, ch).end;
      prevSigKind = "exprEnd";
      prevSigCode = ch;
      continue;
    }
    if (ch === 96) {
      i = skipTemplateLiteral(source, i, braceStack);
      prevSigKind = braceStack.at(-1) === "template" ? "prefix" : "exprEnd";
      prevSigCode = 96;
      continue;
    }
    if (ch === 123) {
      braceStack.push("code");
      prevSigKind = "prefix";
      prevSigCode = 123;
      i += 1;
      continue;
    }
    if (ch === 125) {
      const kind = braceStack.pop();
      if (kind === "template") {
        i = skipTemplateLiteral(source, i, braceStack);
        prevSigKind = braceStack.at(-1) === "template" ? "prefix" : "exprEnd";
        prevSigCode = 96;
      } else {
        prevSigKind = "exprEnd";
        prevSigCode = 125;
        i += 1;
      }
      continue;
    }
    if (ch === 40) {
      parenDepth += 1;
      prevSigKind = "prefix";
      prevSigCode = 40;
      i += 1;
      continue;
    }
    if (ch === 41) {
      if (parenDepth > 0) parenDepth -= 1;
      prevSigKind = "exprEnd";
      prevSigCode = 41;
      i += 1;
      continue;
    }
    if (ch === 93) {
      prevSigKind = "exprEnd";
      prevSigCode = 93;
      i += 1;
      continue;
    }
    if (ch === 60) {
      prevSigKind = "lt";
      prevSigCode = 60;
      i += 1;
      continue;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < source.length && isIdentPart(source.charCodeAt(end))) end += 1;
      const len = end - i;
      const canStartTopDecl =
        len === 6
        && (ch === 105 || ch === 101)
        && braceStack.length === 0
        && parenDepth === 0
        && prevSigCode !== 46
        && prevSigCode !== 58
        && prevSigCode !== 61
        && prevSigCode !== 44
        && prevSigCode !== 40
        && prevSigCode !== 91;
      if (canStartTopDecl) {
        const wordValue = source.slice(i, end);
        if (wordValue === "import" || wordValue === "export") {
          const parsed = wordValue === "import"
            ? tryReadImport(source, end)
            : tryReadExport(source, end);
          if (parsed) {
            if (parsed.isWildcardBarrel) hasWildcardBarrel = true;
            if (!parsed.isTypeOnly) runtimeSpecifiers.push(parsed.specifier);
            i = parsed.end;
            prevSigKind = "exprEnd";
            prevSigCode = 59;
            continue;
          }
        }
      }
      prevSigKind = isRegexKeywordCandidate(ch, len) && REGEX_KEYWORDS.has(source.slice(i, end))
        ? "prefix"
        : "ident";
      prevSigCode = 65;
      i = end;
      continue;
    }
    if (ch >= 48 && ch <= 57) {
      while (i < source.length && (isIdentPart(source.charCodeAt(i)) || source.charCodeAt(i) === 46)) i += 1;
      prevSigKind = "exprEnd";
      prevSigCode = 48;
      continue;
    }
    prevSigKind = isPrefixPunctCode(ch) ? "prefix" : "exprEnd";
    prevSigCode = ch;
    i += 1;
  }
  return { runtimeSpecifiers, hasWildcardBarrel };
}

function stripJsoncComments(raw) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && raw[i + 1] === "/") {
      while (i + 1 < raw.length && raw[i + 1] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && raw[i + 1] === "*") {
      const end = raw.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    out += ch;
  }
  return out.replace(/,(\s*[}\]])/gu, "$1");
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(stripJsoncComments(fs.readFileSync(filePath, "utf8")));
  } catch {
    return null;
  }
}

function collectPackageMappings(root, exactAliases, prefixAliases) {
  const packagesDir = path.join(root, "packages");
  if (!fs.existsSync(packagesDir) || !fs.statSync(packagesDir).isDirectory()) return;
  const dirs = fs.readdirSync(packagesDir, { withFileTypes: true }).sort((a, b) => compareLex(a.name, b.name));
  for (const dirEntry of dirs) {
    if (!dirEntry.isDirectory()) continue;
    const pkgDir = path.join(packagesDir, dirEntry.name);
    const pkg = readJsonSafe(path.join(pkgDir, "package.json"));
    if (!pkg || typeof pkg.name !== "string") continue;
    const mapTarget = (target) => {
      if (typeof target !== "string") return null;
      const abs = path.resolve(pkgDir, target);
      return toPosix(path.relative(root, abs));
    };
    const resolveExportEntry = (entry) => {
      if (typeof entry === "string") return mapTarget(entry);
      if (entry && typeof entry === "object") {
        return mapTarget(entry.import ?? entry.default ?? entry.node ?? entry.browser ?? entry.types);
      }
      return null;
    };
    if (pkg.exports && typeof pkg.exports === "object") {
      for (const [subpath, target] of Object.entries(pkg.exports)) {
        const mapped = resolveExportEntry(target);
        if (!mapped) continue;
        if (subpath === ".") {
          if (!exactAliases.has(pkg.name)) exactAliases.set(pkg.name, []);
          exactAliases.get(pkg.name).push(mapped);
        } else if (subpath.startsWith("./")) {
          const specifier = `${pkg.name}/${subpath.slice(2)}`;
          if (specifier.includes("*")) {
            prefixAliases.push({ prefix: specifier.split("*")[0], targetPrefix: mapped.split("*")[0] });
          } else {
            if (!exactAliases.has(specifier)) exactAliases.set(specifier, []);
            exactAliases.get(specifier).push(mapped);
          }
        }
      }
    }
    const mainTarget = mapTarget(pkg.module ?? pkg.main);
    if (mainTarget) {
      if (!exactAliases.has(pkg.name)) exactAliases.set(pkg.name, []);
      exactAliases.get(pkg.name).push(mainTarget);
    }
  }
}

export function buildModuleResolver(root, knownFiles) {
  const knownSet = new Set(knownFiles);
  const exactAliases = new Map();
  const prefixAliases = [];
  const tsConfigs = ["tsconfig.json", "apps/web/tsconfig.json", "apps/api/tsconfig.json", "apps/admin-web/tsconfig.json"];
  for (const relConfig of tsConfigs) {
    const absConfig = path.join(root, relConfig);
    const parsed = readJsonSafe(absConfig);
    const opts = parsed?.compilerOptions;
    if (!opts?.paths || typeof opts.paths !== "object") continue;
    const baseDir = opts.baseUrl ? path.resolve(path.dirname(absConfig), opts.baseUrl) : path.dirname(absConfig);
    for (const [pattern, targets] of Object.entries(opts.paths)) {
      if (!Array.isArray(targets)) continue;
      for (const target of targets) {
        if (typeof target !== "string") continue;
        const resolved = toPosix(path.relative(root, path.resolve(baseDir, target)));
        if (pattern.includes("*")) {
          prefixAliases.push({ prefix: pattern.split("*")[0], targetPrefix: resolved.split("*")[0] });
        } else {
          if (!exactAliases.has(pattern)) exactAliases.set(pattern, []);
          exactAliases.get(pattern).push(resolved);
        }
      }
    }
  }
  collectPackageMappings(root, exactAliases, prefixAliases);
  prefixAliases.sort((a, b) => b.prefix.length - a.prefix.length || compareLex(a.prefix, b.prefix));

  const tryMatchKnown = (candidatePosix) => {
    const clean = path.posix.normalize(candidatePosix);
    if (knownSet.has(clean)) return clean;
    if (clean.includes("/dist/")) {
      const srcCandidate = clean.replace("/dist/", "/src/");
      const fromSrc = tryMatchKnown(srcCandidate);
      if (fromSrc) return fromSrc;
    }
    const ext = path.posix.extname(clean);
    if (ext === ".js" || ext === ".jsx" || ext === ".mjs" || ext === ".cjs") {
      const stem = clean.slice(0, -ext.length);
      for (const fallback of FALLBACK_EXTENSIONS) {
        if (knownSet.has(stem + fallback)) return stem + fallback;
      }
    }
    for (const fallback of FALLBACK_EXTENSIONS) {
      if (knownSet.has(clean + fallback)) return clean + fallback;
    }
    for (const fallback of FALLBACK_EXTENSIONS) {
      if (knownSet.has(`${clean}/index${fallback}`)) return `${clean}/index${fallback}`;
    }
    return null;
  };

  const externalCache = new Map();
  const relativeCache = new Map();

  return (fromFile, rawSpecifier) => {
    const qIdx = rawSpecifier.indexOf("?");
    const hIdx = rawSpecifier.indexOf("#");
    const cut = qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : Math.max(qIdx, hIdx);
    const specifier = cut >= 0 ? rawSpecifier.slice(0, cut) : rawSpecifier;
    if (!specifier) return null;
    if (specifier.charCodeAt(0) === 46) {
      const fromDir = path.posix.dirname(fromFile);
      const cacheKey = `${fromDir}\0${specifier}`;
      if (relativeCache.has(cacheKey)) return relativeCache.get(cacheKey);
      const resolved = tryMatchKnown(path.posix.join(fromDir, specifier));
      relativeCache.set(cacheKey, resolved);
      return resolved;
    }
    if (externalCache.has(specifier)) return externalCache.get(specifier);
    let resolved = null;
    const exactTargets = exactAliases.get(specifier);
    if (exactTargets) {
      for (const target of exactTargets) {
        const matched = tryMatchKnown(target);
        if (matched) {
          resolved = matched;
          break;
        }
      }
    }
    if (!resolved) {
      for (const alias of prefixAliases) {
        if (!specifier.startsWith(alias.prefix)) continue;
        const matched = tryMatchKnown(alias.targetPrefix + specifier.slice(alias.prefix.length));
        if (matched) {
          resolved = matched;
          break;
        }
      }
    }
    externalCache.set(specifier, resolved);
    return resolved;
  };
}

export function findCircularSccs(files, adjacency) {
  const count = files.length;
  const indices = new Int32Array(count).fill(-1);
  const lowlink = new Int32Array(count).fill(-1);
  const onStack = new Uint8Array(count);
  const sccStack = [];
  const callStack = [];
  const sccs = [];
  let currentIndex = 0;

  for (let start = 0; start < count; start += 1) {
    if (indices[start] !== -1) continue;
    indices[start] = currentIndex;
    lowlink[start] = currentIndex;
    currentIndex += 1;
    sccStack.push(start);
    onStack[start] = 1;
    callStack.push({ node: start, edgePos: 0 });

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1];
      const edges = adjacency[frame.node];
      if (frame.edgePos < edges.length) {
        const next = edges[frame.edgePos];
        frame.edgePos += 1;
        if (indices[next] === -1) {
          indices[next] = currentIndex;
          lowlink[next] = currentIndex;
          currentIndex += 1;
          sccStack.push(next);
          onStack[next] = 1;
          callStack.push({ node: next, edgePos: 0 });
        } else if (onStack[next] === 1 && indices[next] < lowlink[frame.node]) {
          lowlink[frame.node] = indices[next];
        }
        continue;
      }

      if (lowlink[frame.node] === indices[frame.node]) {
        const members = [];
        for (;;) {
          const popped = sccStack.pop();
          onStack[popped] = 0;
          members.push(files[popped]);
          if (popped === frame.node) break;
        }
        if (members.length >= 2) {
          members.sort(compareLex);
          sccs.push(members.join(" -> "));
        }
      }
      callStack.pop();
      if (callStack.length > 0) {
        const parent = callStack[callStack.length - 1].node;
        if (lowlink[frame.node] < lowlink[parent]) {
          lowlink[parent] = lowlink[frame.node];
        }
      }
    }
  }

  sccs.sort(compareLex);
  return sccs;
}

export function analyzeDependencyGraph(root) {
  const files = listProductionSourceFiles(root);
  const fileIndex = new Map(files.map((file, index) => [file, index]));
  const resolveImport = buildModuleResolver(root, files);
  const adjacency = Array.from({ length: files.length }, () => []);
  const wildcardBarrelFiles = [];
  let runtimeEdgeCount = 0;

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const { runtimeSpecifiers, hasWildcardBarrel } = scanModuleReferences(source);
    if (hasWildcardBarrel) wildcardBarrelFiles.push(file);
    if (runtimeSpecifiers.length === 0) continue;
    const seenTargets = new Set();
    for (const specifier of runtimeSpecifiers) {
      const targetFile = resolveImport(file, specifier);
      if (!targetFile || targetFile === file) continue;
      const targetIdx = fileIndex.get(targetFile);
      if (targetIdx === undefined || seenTargets.has(targetIdx)) continue;
      seenTargets.add(targetIdx);
      adjacency[index].push(targetIdx);
      runtimeEdgeCount += 1;
    }
  }

  wildcardBarrelFiles.sort(compareLex);
  const circularSccs = findCircularSccs(files, adjacency);
  return {
    scannedFiles: files.length,
    runtimeEdgeCount,
    circularSccs,
    wildcardBarrelFiles,
  };
}
