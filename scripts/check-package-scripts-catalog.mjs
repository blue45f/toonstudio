#!/usr/bin/env node
/**
 * package.json 스크립트 · config/ JSON 카탈로그 · scripts/ 카탈로그 무결성 게이트.
 *
 * 검증 항목:
 *   1) 루트·워크스페이스 package.json 중복 키, 비문자열 명령, 로컬 파일 대상·하위/워크스페이스 스크립트 존재 여부
 *   2) 공백 정규화 기준 중복 명령(preview/start 제외) 및 퇴역 공급자(Vercel·Render 배포·Supabase·Neon) 차단
 *   3) config/ 하위 심볼릭 링크·중복 JSON 키·구문 오류 및 config/config-catalog.json 분류·소유·패턴 정합성
 *   4) scripts/script-catalog.json 카테고리·진입점·디렉터리(역방향 포함)·추천 명령 정합성
 *
 * 사용법:
 *   node scripts/check-package-scripts-catalog.mjs
 *   node scripts/check-package-scripts-catalog.mjs --json
 *   node scripts/check-package-scripts-catalog.mjs --root <dir> [--json]
 */
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  auditConfigCatalog,
  auditScriptCatalog,
  isInsideRealRoot,
  isPlainObject,
  readJsonChecked,
} from "./lib/package-scripts-catalog-fs.mjs";
import {
  detectRetiredProvider,
  extractPathCandidates,
  isWorkspaceSelectorPattern,
  KNOWN_LOCAL_BINS,
  parsePnpmInvocation,
  splitCommandSegments,
} from "./lib/package-scripts-catalog-parser.mjs";

export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ALLOWED_DUPLICATE_SCRIPT_PAIRS = new Set(["preview::start"]);

class UsageError extends Error {}

function collectWorkspacePackages(root, realRoot, violations) {
  const byName = new Map();
  const byDir = new Map();
  const dirByName = new Map();
  for (const base of ["apps", "packages", "tools", "services"]) {
    const absBase = path.join(root, base);
    if (!existsSync(absBase)) continue;
    for (const entry of readdirSync(absBase, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const wsDir = `${base}/${entry.name}`;
      const manifestRel = `${wsDir}/package.json`;
      const manifestAbs = path.join(root, manifestRel);
      if (!existsSync(manifestAbs)) continue;
      const loaded = readJsonChecked(manifestAbs, manifestRel, realRoot, "", violations);
      if (!loaded.ok || !isPlainObject(loaded.value)) continue;
      const record = { dir: wsDir, file: manifestRel, pkg: loaded.value };
      byDir.set(wsDir, record);
      if (typeof loaded.value.name === "string" && loaded.value.name) {
        byName.set(loaded.value.name, record);
        dirByName.set(loaded.value.name, wsDir);
      }
    }
  }
  return { byName, byDir, dirByName };
}

function verifyExtractedPaths(root, realRoot, manifestLabel, scriptName, candidates, violations) {
  let checked = 0;
  for (const cand of candidates) {
    checked += 1;
    if (cand.escapedRoot) {
      violations.push(`${manifestLabel} [${scriptName}]: 저장소 루트 밖 경로 탈출 금지 -> ${cand.path}`);
      continue;
    }
    const abs = path.join(root, cand.path);
    if (!existsSync(abs)) {
      violations.push(`${manifestLabel} [${scriptName}]: 대상 경로가 존재하지 않습니다 -> ${cand.path}`);
      continue;
    }
    if (!isInsideRealRoot(abs, realRoot)) {
      violations.push(`${manifestLabel} [${scriptName}]: 심볼릭 링크로 루트 밖을 가리킵니다 -> ${cand.path}`);
      continue;
    }
    if (cand.expectFile && !statSync(abs).isFile()) {
      violations.push(`${manifestLabel} [${scriptName}]: 파일 대상이 디렉터리입니다 -> ${cand.path}`);
    }
  }
  return checked;
}

function validatePnpmSegment({
  root, realRoot, manifestLabel, scriptName, pnpmInfo, rootScripts, workspaceByName, workspaceByDir, violations,
}) {
  if (!pnpmInfo || pnpmInfo.kind === "empty" || pnpmInfo.kind === "builtin" || pnpmInfo.kind === "exec" || pnpmInfo.kind === "dlx") {
    return;
  }
  const target = pnpmInfo.target;
  if (pnpmInfo.kind === "run" && !target) {
    violations.push(`${manifestLabel} [${scriptName}]: pnpm run 뒤에 실행할 스크립트 이름이 없습니다.`);
    return;
  }

  if (pnpmInfo.dirArg) {
    const dirNorm = path.posix.normalize(pnpmInfo.dirArg.replace(/\\/gu, "/")).replace(/\/+$/u, "");
    if (dirNorm === ".." || dirNorm.startsWith("../") || path.posix.isAbsolute(dirNorm)) {
      violations.push(`${manifestLabel} [${scriptName}]: pnpm -C 경로가 저장소 루트 밖을 가리킵니다 -> ${pnpmInfo.dirArg}`);
      return;
    }
    let ws = workspaceByDir.get(dirNorm);
    if (!ws) {
      const manifestRel = dirNorm === "." ? "package.json" : `${dirNorm}/package.json`;
      const manifestAbs = path.join(root, manifestRel);
      const loaded = readJsonChecked(
        manifestAbs, manifestRel, realRoot, `${manifestLabel} [${scriptName}]: pnpm -C 대상 package.json 없음 -> ${manifestRel}`, violations,
      );
      if (loaded.ok && isPlainObject(loaded.value)) ws = { dir: dirNorm, file: manifestRel, pkg: loaded.value };
    }
    if (ws && (!isPlainObject(ws.pkg.scripts) || !Object.hasOwn(ws.pkg.scripts, target))) {
      violations.push(`${manifestLabel} [${scriptName}]: ${ws.file}에 스크립트 없음 -> ${target}`);
    }
    return;
  }

  if (pnpmInfo.filters.length > 0) {
    for (const selector of pnpmInfo.filters) {
      if (isWorkspaceSelectorPattern(selector)) continue;
      const ws = workspaceByName.get(selector);
      if (!ws) {
        violations.push(`${manifestLabel} [${scriptName}]: 존재하지 않는 워크스페이스 -> ${selector}`);
      } else if (!isPlainObject(ws.pkg.scripts) || !Object.hasOwn(ws.pkg.scripts, target)) {
        violations.push(`${manifestLabel} [${scriptName}]: 워크스페이스 ${selector}(${ws.file})에 스크립트 없음 -> ${target}`);
      }
    }
    return;
  }

  if (pnpmInfo.recursive) return;

  if (pnpmInfo.kind === "run") {
    if (!Object.hasOwn(rootScripts, target)) {
      violations.push(`${manifestLabel} [${scriptName}]: 존재하지 않는 하위 스크립트 참조 -> ${target}`);
    }
    return;
  }

  if (pnpmInfo.kind === "bare" && !Object.hasOwn(rootScripts, target)) {
    const isLocalBin = KNOWN_LOCAL_BINS.has(target) || existsSync(path.join(root, "node_modules/.bin", target));
    if (!isLocalBin) {
      violations.push(`${manifestLabel} [${scriptName}]: 존재하지 않는 하위 스크립트 참조 -> ${target}`);
    }
  }
}

function auditPackageScripts(root, realRoot) {
  const violations = [];
  const loaded = readJsonChecked(
    path.join(root, "package.json"), "package.json", realRoot, "package.json 파일이 없습니다.", violations,
  );
  if (!loaded.ok) return { totalScripts: 0, checkedTargets: 0, scripts: {}, violations };
  const scripts = loaded.value?.scripts;
  if (!isPlainObject(scripts) || Object.keys(scripts).length === 0) {
    violations.push("package.json의 scripts 객체가 비어 있거나 올바르지 않습니다.");
    return { totalScripts: 0, checkedTargets: 0, scripts: {}, violations };
  }

  const { byName: workspaceByName, byDir: workspaceByDir, dirByName } = collectWorkspacePackages(root, realRoot, violations);
  const byNormalizedCmd = new Map();
  let checkedTargets = 0;

  for (const [name, rawCmd] of Object.entries(scripts)) {
    if (typeof rawCmd !== "string") {
      violations.push(`package.json [${name}]: 실행 명령은 문자열이어야 합니다(현재 ${typeof rawCmd}).`);
      continue;
    }
    const cmd = rawCmd.trim();
    if (!cmd) {
      violations.push(`package.json [${name}]: 실행 명령이 비어 있습니다.`);
      continue;
    }
    const normCmd = cmd.replace(/\s+/gu, " ");
    const dupList = byNormalizedCmd.get(normCmd) ?? [];
    dupList.push(name);
    byNormalizedCmd.set(normCmd, dupList);

    const segments = splitCommandSegments(cmd, ".");
    const retiredReason = detectRetiredProvider(name, cmd, segments);
    if (retiredReason) violations.push(`package.json [${name}]: ${retiredReason}`);

    checkedTargets += verifyExtractedPaths(root, realRoot, "package.json", name, extractPathCandidates(segments, dirByName), violations);

    for (const seg of segments) {
      validatePnpmSegment({
        root,
        realRoot,
        manifestLabel: "package.json",
        scriptName: name,
        pnpmInfo: parsePnpmInvocation(seg.tokens),
        rootScripts: scripts,
        workspaceByName,
        workspaceByDir,
        violations,
      });
    }
  }

  for (const [, names] of byNormalizedCmd.entries()) {
    if (names.length < 2) continue;
    const pairKey = [...names].sort().join("::");
    if (!ALLOWED_DUPLICATE_SCRIPT_PAIRS.has(pairKey)) {
      violations.push(`package.json 중복 스크립트 명령: ${names.sort().join(", ")}`);
    }
  }

  for (const ws of workspaceByDir.values()) {
    if (!isPlainObject(ws.pkg.scripts)) continue;
    for (const [wsScriptName, rawWsCmd] of Object.entries(ws.pkg.scripts)) {
      if (typeof rawWsCmd !== "string") {
        violations.push(`${ws.file} [${wsScriptName}]: 실행 명령은 문자열이어야 합니다.`);
        continue;
      }
      const wsCmd = rawWsCmd.trim();
      if (!wsCmd) continue;
      const wsSegments = splitCommandSegments(wsCmd, ws.dir);
      const retiredReason = detectRetiredProvider(wsScriptName, wsCmd, wsSegments);
      if (retiredReason) violations.push(`${ws.file} [${wsScriptName}]: ${retiredReason}`);
      checkedTargets += verifyExtractedPaths(root, realRoot, ws.file, wsScriptName, extractPathCandidates(wsSegments, dirByName), violations);
    }
  }

  return { totalScripts: Object.keys(scripts).length, checkedTargets, scripts, violations };
}

export function checkPackageScriptsCatalog({ root = DEFAULT_ROOT } = {}) {
  const startedAt = performance.now();
  const resolvedRoot = path.resolve(root);
  const realRoot = existsSync(resolvedRoot) ? realpathSync(resolvedRoot) : resolvedRoot;
  const pkgResult = auditPackageScripts(resolvedRoot, realRoot);
  const configResult = auditConfigCatalog(resolvedRoot, realRoot);
  const scriptResult = auditScriptCatalog(resolvedRoot, realRoot, pkgResult.scripts ?? {});
  const violations = [...pkgResult.violations, ...configResult.violations, ...scriptResult.violations];

  return {
    ok: violations.length === 0,
    durationMs: Math.round(performance.now() - startedAt),
    packageScripts: { totalScripts: pkgResult.totalScripts, checkedTargets: pkgResult.checkedTargets },
    configCatalog: { totalJsonFiles: configResult.totalJsonFiles, catalogedEntries: configResult.catalogedEntries },
    scriptCatalog: {
      categories: scriptResult.categories,
      directories: scriptResult.directories,
      entrypoints: scriptResult.entrypoints,
    },
    violations,
  };
}

export function formatReport(report) {
  const lines = [
    `[catalog-gate] package.json·config·scripts 카탈로그 무결성 검증 ${report.ok ? "통과" : "실패"} (${report.durationMs}ms)`,
    `- package.json 스크립트: ${report.packageScripts.totalScripts}개 (로컬 대상 경로 ${report.packageScripts.checkedTargets}건 확인)`,
    `- config/ JSON 원장: 총 ${report.configCatalog.totalJsonFiles}개 유효 JSON · 카탈로그 등록 ${report.configCatalog.catalogedEntries}건`,
    `- scripts/ 카탈로그: ${report.scriptCatalog.categories}개 기능 카테고리 · ${report.scriptCatalog.directories}개 디렉터리 · ${report.scriptCatalog.entrypoints}개 진입점`,
  ];
  if (report.violations.length > 0) {
    lines.push("", `위반 ${report.violations.length}건:`);
    for (const item of report.violations) lines.push(`  - ${item}`);
    lines.push("", "복구 안내: 깨진 경로·미등록 설정·퇴역 스크립트를 정리한 뒤 `pnpm run check:package-scripts-catalog`를 다시 실행하세요.");
  }
  return lines.join("\n");
}

export function parseCliArgs(argv) {
  const options = { root: DEFAULT_ROOT, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--root") {
      const value = argv[++i];
      if (!value || value.startsWith("-")) throw new UsageError("--root 옵션에는 '-'로 시작하지 않는 디렉터리 경로가 필요합니다.");
      options.root = path.resolve(value);
    } else if (arg.startsWith("--root=")) {
      const value = arg.slice("--root=".length);
      if (!value || value.startsWith("-")) throw new UsageError("--root 옵션에는 '-'로 시작하지 않는 디렉터리 경로가 필요합니다.");
      options.root = path.resolve(value);
    } else {
      throw new UsageError(`알 수 없는 옵션입니다: ${arg}`);
    }
  }
  return options;
}

function isMainEntrypoint() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]));
  } catch {
    return false;
  }
}

function main() {
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[catalog-gate] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    console.log("사용법: node scripts/check-package-scripts-catalog.mjs [--root <dir>] [--json]");
    return;
  }
  const report = checkPackageScriptsCatalog({ root: options.root });
  console.log(options.json ? JSON.stringify(report, null, 2) : formatReport(report));
  if (!report.ok) process.exitCode = 1;
}

if (isMainEntrypoint()) main();
