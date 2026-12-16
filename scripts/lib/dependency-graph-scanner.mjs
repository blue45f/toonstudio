import fs from "node:fs";
import path from "node:path";

import { createRepoIndex } from "./repo-index.mjs";

const FALLBACK_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const DECLARATION_PATTERN = /\.d\.(?:ts|mts|cts)$/u;
const TEST_FILE_PATTERN = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;
export function compareLex(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function toPosix(value) {
  return value.split(path.sep).join("/");
}

export function listProductionSourceFiles(root, index = createRepoIndex(root)) {
  return index.files.filter((file) => /^(?:apps\/(?:web|api|admin-web)|packages\/[^/]+)\/src\//u.test(file)
    && !/\/(?:__tests__|generated|dist|node_modules)\//u.test(file)
    && !DECLARATION_PATTERN.test(file) && !TEST_FILE_PATTERN.test(file));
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
  const repo = createRepoIndex(root);
  const files = listProductionSourceFiles(root, repo);
  const fileIndex = new Map(files.map((file, index) => [file, index]));
  const resolveImport = buildModuleResolver(root, files);
  const adjacency = Array.from({ length: files.length }, () => []);
  const wildcardBarrelFiles = [];
  let runtimeEdgeCount = 0;

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const { static: runtimeSpecifiers, hasWildcardBarrel } = repo.edges(file);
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
