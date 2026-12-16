import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { scanModuleEdges } from "./studio-eager-graph-scan.mjs";
import { createModuleResolver } from "./studio-eager-graph-resolve.mjs";

const posix = (name) => name.split(path.sep).join("/");
const source = /\.[cm]?[jt]sx?$/u;

function inventory(root) {
  // Include new files in a developer checkout, but never generated/ignored build trees.
  if (existsSync(path.join(root, ".git"))) {
    const names = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "apps", "packages", "scripts"], {
      cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    });
    return [...new Set(names.split("\0").filter((name) => source.test(name) && existsSync(path.join(root, name))))].sort();
  }
  // --root also supports unversioned fixtures and exported source archives.
  const files = [];
  function visit(dir) {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (["node_modules", ".git", "dist"].includes(entry.name)) continue;
      const file = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile() && source.test(file)) files.push(file);
    }
  }
  visit("");
  return files.sort();
}

// preProcessFile returns the offset of the opening quote, not the statement.
// Fast-path ordinary declarations. Delegate computed imports, import types,
// ambiguous trivia and named type-only re-exports to the TypeScript parser.
const declaration = /\b(import|export)\s*((?:[\w$]+\s*,?\s*)?(?:\{[^{};]*\}|\*(?:\s+as\s+[\w$]+)?)?\s*from\s*)?$/u;
export function indexModule(text, file) {
  const precise = () => scanModuleEdges(text, file);
  if (/\bimport\s*\(|\bexport\s*(?:type\s*)?\*|\bexport\s*\{\s*type\b/u.test(text)) return precise();
  const runtime = new Set();
  const types = new Set();
  let start = 0;
  for (const { fileName, pos, end } of ts.preProcessFile(text, true, true).importedFiles) {
    const prefix = text.slice(start, pos);
    const match = declaration.exec(prefix);
    if (!match || prefix.slice(match.index).includes("/*") || prefix.slice(match.index).includes("//")) return precise();
    // `import { type A }` still executes the module under verbatimModuleSyntax.
    const erased = /^type(?:\s+|\{)(?!\s*from\b)/u.test(match[2] ?? "");
    (erased ? types : runtime).add(fileName);
    start = end + 2;
  }
  return { static: [...runtime], dynamic: [], typeOnly: [...types], opaqueDynamic: 0, hasWildcardBarrel: false };
}

/** One immutable snapshot per audit, never shared between separate --root runs. */
export function createRepoIndex(root) {
  const files = inventory(root);
  const buffers = new Map();
  const modules = new Map();
  const resolutions = new Map();
  let resolver;
  function buffer(file) {
    if (!buffers.has(file)) buffers.set(file, readFileSync(path.join(root, file)));
    return buffers.get(file);
  }
  function edges(file) {
    if (!modules.has(file)) modules.set(file, indexModule(buffer(file).toString("utf8"), file));
    return modules.get(file);
  }
  function resolve(specifier, file) {
    const key = `${path.posix.dirname(file)}\0${specifier}`;
    resolver ??= createModuleResolver({ root });
    if (!resolutions.has(key)) resolutions.set(key, resolver.resolve(specifier, file));
    return resolutions.get(key);
  }
  function under(dir, extensions) {
    const prefix = `${posix(path.relative(root, dir))}/`;
    return files.filter((name) => name.startsWith(prefix) && extensions.has(path.extname(name))).map((name) => path.join(root, name));
  }
  return { files, buffer, edges, resolve, under };
}
