#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

interface Violation {
  readonly file: string;
  readonly reason: string;
}

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCE_DIRS = ["apps", "packages", "deploy", "scripts", "e2e", "tests", "tools"];
const SKIP_DIRS = new Set([".git", "node_modules", ".vite", ".turbo", "coverage", "test-results", "scratch"]);
function collectFiles(relDir: string, predicate: (relPath: string) => boolean, out: string[] = []): string[] {
  const absDir = path.join(ROOT, relDir);
  if (!existsSync(absDir)) return out;
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectFiles(relPath, predicate, out);
    } else if (predicate(relPath)) {
      out.push(relPath);
    }
  }
  return out;
}

function checkPathsAbsent(violations: Violation[]): void {
  for (const target of ["packages/core", "node_modules/@toonstudio/core"]) {
    if (existsSync(path.join(ROOT, target))) {
      violations.push({ file: target, reason: "삭제된 core 디렉터리 또는 워크스페이스 링크가 남아 있습니다." });
    }
  }
}

function checkManifestsAndConfigs(violations: Violation[]): void {
  const pkgFiles = collectFiles("", (rel) => rel.endsWith("/package.json") || rel === "package.json");
  for (const rel of pkgFiles) {
    const text = readFileSync(path.join(ROOT, rel), "utf8");
    if (text.includes('"@toonstudio/core"')) {
      violations.push({ file: rel, reason: "package.json에 @toonstudio/core 의존성이 남아 있습니다." });
    }
  }
  const fixedConfigs = [
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "vitest.config.ts",
    "apps/web/vite.config.ts",
    "config/circular-imports-ratchet.json",
    "scripts/ci-required-vitest-targets.txt",
    "scripts/source-file-size-baseline.json",
    "scripts/studio-eager-graph-baseline.json",
  ];
  for (const rel of fixedConfigs) {
    if (!existsSync(path.join(ROOT, rel))) continue;
    const text = readFileSync(path.join(ROOT, rel), "utf8");
    if (text.includes("@toonstudio/core") || text.includes("packages/core")) {
      violations.push({ file: rel, reason: "설정에 packages/core 또는 @toonstudio/core 참조가 남아 있습니다." });
    }
  }
}

const TSCONFIG_RE = /(?:^|\/)tsconfig(?:\.[^/]+)?\.json$/u;
const CODE_RE = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const BUILT_JS_RE = /\.(?:[cm]?js)$/u;
const IMPORT_CORE_RE = /\b(?:from|import|require(?:\.resolve)?)\s*(?:\(\s*)?['"`](?:@toonstudio\/core|(?:[^'"`]*\/)?packages\/core|(?:\.\.\/)+core\/src)(?:\/|['"`])/u;

function checkWorkflowsAndTsconfigs(violations: Violation[]): void {
  const tsconfigs = collectFiles("", (rel) => TSCONFIG_RE.test(rel));
  const workflows = collectFiles(".github/workflows", (rel) => rel.endsWith(".yml") || rel.endsWith(".yaml"));
  const dockerfiles = collectFiles("deploy", (rel) => path.basename(rel).startsWith("Dockerfile"));
  for (const rel of [...tsconfigs, ...workflows, ...dockerfiles]) {
    const text = readFileSync(path.join(ROOT, rel), "utf8");
    if (text.includes("@toonstudio/core") || text.includes("packages/core")) {
      violations.push({ file: rel, reason: "tsconfig/워크플로/Dockerfile에 core 참조가 남아 있습니다." });
    }
  }
}

function checkSourceImports(violations: Violation[]): void {
  for (const dir of SOURCE_DIRS) {
    const files = collectFiles(dir, (rel) => CODE_RE.test(rel) && !rel.includes("/dist/"));
    for (const rel of files) {
      const text = readFileSync(path.join(ROOT, rel), "utf8");
      if (IMPORT_CORE_RE.test(text)) {
        violations.push({ file: rel, reason: "소스에 @toonstudio/core 또는 packages/core import/require가 남아 있습니다." });
      }
    }
  }
}

function checkBuildArtifacts(violations: Violation[]): void {
  for (const distDir of ["apps/api/dist", "dist", "apps/admin-web/dist"]) {
    const files = collectFiles(distDir, (rel) => BUILT_JS_RE.test(rel));
    for (const rel of files) {
      const text = readFileSync(path.join(ROOT, rel), "utf8");
      // 외부 프로젝트의 packages/core 문서 URL은 로컬 모듈 참조가 아니다.
      if (text.includes("@toonstudio/core") || IMPORT_CORE_RE.test(text)) {
        violations.push({ file: rel, reason: "빌드 산출물에 폐기된 core 모듈 참조가 남아 있습니다." });
      }
    }
  }
}

function main(): void {
  const violations: Violation[] = [];
  checkPathsAbsent(violations);
  checkManifestsAndConfigs(violations);
  checkWorkflowsAndTsconfigs(violations);
  checkSourceImports(violations);
  checkBuildArtifacts(violations);
  if (violations.length > 0) {
    for (const item of violations) {
      console.error(`ASSERT_NO_CORE_FAIL: ${item.file} — ${item.reason}`);
    }
    process.exit(1);
  }
  console.log("ASSERT_NO_CORE_OK: 폐기된 core 의존성·모듈 경로 없음");
}

main();
