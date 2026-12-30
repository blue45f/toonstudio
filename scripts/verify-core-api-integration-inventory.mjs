#!/usr/bin/env node
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const defaultRoot = fileURLToPath(new URL("../crates/toonstudio-core-api/tests/integration/", import.meta.url));

function rustFiles(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".rs"))
    .map((entry) => join(entry.parentPath, entry.name)).sort();
}

function fileNamespace(root, file) {
  const parts = relative(root, file).split(sep);
  const name = parts.pop().replace(/\.rs$/u, "");
  if (name !== "main" && name !== "mod") parts.push(name);
  return parts.join("::");
}

/**
 * Conservative source check, not a Rust parser: literal #[test] / #[tokio::test]
 * declarations in the integration tree, with file-based modules and literal
 * include! paths. Indented declarations may be inline modules; use a
 * namespace-constrained, duplicate-aware match for those. Compiler-generated
 * tests may be additional. Explicit cfg/ignore annotations are reported;
 * conditional missing tests are not required on every platform.
 */
export function verifyIntegrationInventory(root, listing) {
  const files = rustFiles(root);
  const sources = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));
  const includeOwners = new Map();
  const conditionalModules = new Set(), conditionalInlineFiles = new Set();
  for (const [file, source] of sources) {
    for (const match of source.matchAll(/((?:^[ \t]*#\[[^\]]*\][ \t]*\r?\n)+)[ \t]*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*([;{])/gmu)) {
      if (!/#\[cfg(?:_attr)?\b/u.test(match[1])) continue;
      if (match[3] === "{") conditionalInlineFiles.add(file);
      else {
        const stem = fileNamespace(root, file).split("::").filter(Boolean);
        conditionalModules.add([...stem, match[2]].join("::"));
      }
    }
    for (const [, path] of source.matchAll(/\binclude!\s*\(\s*"([^"]+\.rs)"\s*\)/gu)) {
      const included = resolve(dirname(file), path);
      if (!sources.has(included)) continue;
      const owners = includeOwners.get(included) ?? [];
      owners.push(file);
      includeOwners.set(included, owners);
    }
  }
  const namespaces = (file, seen = new Set()) => {
    if (seen.has(file)) throw new Error("Cyclic Rust integration include!");
    const owners = includeOwners.get(file);
    if (!owners) return [fileNamespace(root, file)];
    return owners.flatMap((owner) => namespaces(owner, new Set([...seen, file])));
  };
  const compiled = listing.split(/\r?\n/u)
    .map((line) => /^(.+): test$/u.exec(line.trim())?.[1]).filter(Boolean);
  if (!compiled.length) throw new Error("No compiled Core API integration tests listed.");
  if (new Set(compiled).size !== compiled.length) throw new Error("Duplicate compiled qualified integration test name.");

  const expected = [];
  for (const [file, source] of sources) {
    const fileConditional = /^\s*#!\[cfg(?:_attr)?\b/mu.test(source);
    for (const match of source.matchAll(/((?:^[ \t]*#\[[^\]]*\][ \t]*\r?\n)+)([ \t]*)(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*\(/gmu)) {
      const [, attrs, indentation, leaf] = match;
      if (!/#\[(?:tokio::)?test(?:\s*\(|\s*\])/u.test(attrs)) continue;
      for (const namespace of namespaces(file)) {
        expected.push({
          leaf, namespace, inline: indentation.length > 0,
          conditional: fileConditional || /#\[cfg(?:_attr)?\b/u.test(attrs)
            || [...conditionalModules].some((prefix) => namespace === prefix || namespace.startsWith(prefix + "::"))
            || (indentation.length > 0 && conditionalInlineFiles.has(file)),
          ignored: /#\[ignore(?:\s*=|\s*\])/u.test(attrs),
          file: relative(root, file),
        });
      }
    }
  }
  if (!expected.length) throw new Error("No literal Core API integration test declarations found.");
  const remaining = new Set(compiled), missing = [], notes = [];
  // Exact names first, then namespace-constrained matching for inline modules.
  expected.sort((a, b) => Number(a.inline) - Number(b.inline) || Number(a.conditional) - Number(b.conditional));
  for (const test of expected) {
    const qualified = [test.namespace, test.leaf].filter(Boolean).join("::");
    const candidate = test.inline
      ? [...remaining].find((name) => (!test.namespace || name.startsWith(test.namespace + "::")) && name.split("::").at(-1) === test.leaf)
      : remaining.has(qualified) ? qualified : undefined;
    if (candidate) remaining.delete(candidate);
    if (test.conditional) notes.push(`conditional ${qualified}: ${candidate ? "listed" : "not listed on this platform"}`);
    if (test.ignored) notes.push(`explicitly ignored ${qualified}: ${candidate ? "listed" : "not listed"}`);
    if (!candidate && !test.conditional) missing.push(`${qualified} (${test.file})`);
  }
  if (missing.length) throw new Error(`Core API integration tests missing from compiled listing:\n${missing.join("\n")}`);
  return { sourceCount: expected.length, compiledCount: compiled.length, notes, extra: [...remaining] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error("Usage: verify-core-api-integration-inventory.mjs <compiled-list>");
  const result = verifyIntegrationInventory(defaultRoot, readFileSync(process.argv[2], "utf8"));
  console.log(`Core API integration inventory: ${result.sourceCount} literal source tests, ${result.compiledCount} compiled tests.`);
  for (const note of result.notes) console.log(note);
  for (const extra of result.extra) console.log(`additional compiled test: ${extra}`);
}
