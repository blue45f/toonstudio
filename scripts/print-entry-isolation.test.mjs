import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { writeTree } from "./lib/code-structure-gates-test-support.mjs";
import { buildEagerGraph, STUDIO_ADAPTER_ENTRY } from "./lib/studio-eager-graph.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const REPOSITORY_ROOT = fileURLToPath(new URL("../", import.meta.url));
const MANUSCRIPT = "apps/web/src/shared/components/manuscript/";
const WEB_SRC = "apps/web/src/";

/** 정적 import·export-from·부수효과 import 의 지정자(지연 import() 는 빼고). */
function staticSpecifiers(source) {
  const specifiers = [];
  const pattern = /^\s*(?:import|export)\s+(?:[^'"();]*?\s+from\s+)?["']([^"']+)["']/gmu;
  for (const match of source.matchAll(pattern)) specifiers.push(match[1]);
  return specifiers;
}

const isForbidden = (specifier) => specifier.includes("print-tokens.css") || specifier.includes("/manuscript/") || specifier.startsWith("manuscript/");

/** CSS 지정자를 저장소 경로로(상대 · `@/` 별칭만). 못 풀면 null. */
function resolveCss(root, fromFile, specifier) {
  if (!specifier.endsWith(".css")) return null;
  const relative = specifier.startsWith("@/") ? path.join(WEB_SRC, specifier.slice(2))
    : specifier.startsWith(".") ? path.join(path.dirname(fromFile), specifier) : null;
  return relative && existsSync(path.join(root, relative)) ? path.normalize(relative) : null;
}

/**
 * 앱 셸(index.html → main.tsx)과 Studio 어댑터 두 진입점의 정적 폐포에서 원고 재료 누수를 찾는다.
 * 그래프는 CSS 를 모듈로 세지 않으므로, 도달한 모듈의 소스와 그 모듈이 부르는 CSS(@import 따라)를 직접 읽는다.
 */
export function findPrintEntryLeaks(root, entries) {
  const graph = buildEagerGraph(entries ? { root, entries } : { root });
  const modules = [...graph.modules.keys()].filter((file) => file.startsWith(MANUSCRIPT)).map((file) => ({ file, path: graph.shortestPath(file) }));
  const imports = [];
  const seenCss = new Set();
  const visitCss = (cssFile, via) => {
    if (seenCss.has(cssFile)) return;
    seenCss.add(cssFile);
    const css = readFileSync(path.join(root, cssFile), "utf8");
    for (const match of css.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/gu)) {
      if (isForbidden(match[1])) imports.push({ file: cssFile, specifier: match[1], via });
      const next = resolveCss(root, cssFile, match[1]);
      if (next) visitCss(next, via);
    }
  };
  for (const file of graph.modules.keys()) {
    if (!/\.[cm]?[jt]sx?$/u.test(file)) continue;
    for (const specifier of staticSpecifiers(readFileSync(path.join(root, file), "utf8"))) {
      if (isForbidden(specifier)) imports.push({ file, specifier, via: file });
      const css = resolveCss(root, file, specifier);
      if (css) visitCss(css, file);
    }
  }
  return { entries: graph.entries, modules, imports };
}

test("앱 셸·Studio 어댑터 두 진입점은 원고 재료(manuscript/·print-tokens.css)에 정적으로 닿지 않는다", () => {
  const result = findPrintEntryLeaks(REPOSITORY_ROOT);
  assert.ok(result.entries.includes("apps/web/src/app/main.tsx"), `앱 셸 진입점이 목록에 없다: ${result.entries.join(", ")}`);
  assert.ok(result.entries.includes(STUDIO_ADAPTER_ENTRY));
  assert.deepEqual(result.modules, [], "진입 폐포에 manuscript 모듈이 있다 — 지연 경계(import()) 뒤로 옮길 것");
  assert.deepEqual(result.imports, [], "진입 폐포 소스에 manuscript/print-tokens 정적 import 가 있다");
});

test("고정 예: 셸이 원고 부품과 토큰 CSS 를 정적으로 부르면 이 시험이 잡는다(지연 import 는 통과)", () => {
  const root = mkdtempSync(path.join(tmpdir(), "print-entry-isolation-"));
  try {
    writeTree(root, {
      "tsconfig.json": JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler", jsx: "react-jsx", paths: { "@/*": ["./apps/web/src/*"] } } }),
      "package.json": JSON.stringify({ name: "fixture-root", private: true }),
      "apps/web/index.html": '<!doctype html><script type="module" src="/src/app/main.tsx"></script>\n',
      "apps/web/src/app/main.tsx": [
        'import "./shell.css";',
        'import { Sheet } from "@/shared/components/manuscript/core/PrintSheet";',
        'export const lazyArt = () => import("@/shared/components/manuscript/core/LazyOnly");',
        "export const main = Sheet;",
        "",
      ].join("\n"),
      "apps/web/src/app/shell.css": '@import "./styles/print-tokens.css";\nbody { margin: 0 }\n',
      "apps/web/src/app/styles/print-tokens.css": ":root { --print-ink: black; }\n",
      "apps/web/src/shared/components/manuscript/core/PrintSheet.tsx": "export const Sheet = 1;\n",
      "apps/web/src/shared/components/manuscript/core/LazyOnly.tsx": "export const lazy = 1;\n",
      [STUDIO_ADAPTER_ENTRY]: "export const adapter = 1;\n",
    });
    const result = findPrintEntryLeaks(root);
    assert.deepEqual(result.modules.map((leak) => leak.file), ["apps/web/src/shared/components/manuscript/core/PrintSheet.tsx"]);
    assert.deepEqual(result.imports.map((leak) => leak.specifier).sort(), ["./styles/print-tokens.css", "@/shared/components/manuscript/core/PrintSheet"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
