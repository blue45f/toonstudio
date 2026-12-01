#!/usr/bin/env node
/**
 * package.json 스크립트 · config/ JSON 카탈로그 · scripts/ 카탈로그 무결성 게이트.
 *
 * 검증 항목:
 *   1) package.json scripts 로컬 파일 대상 존재 여부, 내부 하위/워크스페이스 스크립트 존재 여부
 *   2) 중복 스크립트 명령(표준 별칭 preview/start 제외) 및 퇴역 공급자(vercel/render 배포/supabase/neon) 유입 차단
 *   3) config/ 하위 모든 .json 구문 유효성 및 config/config-catalog.json 분류 등록·정합성
 *   4) scripts/script-catalog.json 진입점·디렉터리·추천 명령 정합성
 *
 * 사용법:
 *   node scripts/check-package-scripts-catalog.mjs
 *   node scripts/check-package-scripts-catalog.mjs --json
 *   node scripts/check-package-scripts-catalog.mjs --root <dir> [--json]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ALLOWED_DUPLICATE_SCRIPT_PAIRS = new Set(["preview::start"]);
const PNPM_BUILTINS = new Set([
  "exec", "dlx", "install", "add", "remove", "audit", "test", "build", "dev", "start", "-r", "--filter",
]);
const ACTIVE_ORIGIN_HEALTH_SCRIPTS = new Set(["verify:render-core-origin", "test:render-core-origin", "deploy:status:origin"]);

class UsageError extends Error {}

const normalizePosix = (value) => value.split(path.sep).join("/").replace(/^\.\//u, "");

function readJsonFile(absPath, missingMessage, parsePrefix) {
  if (!existsSync(absPath)) return { ok: false, error: missingMessage };
  try {
    return { ok: true, value: JSON.parse(readFileSync(absPath, "utf8")) };
  } catch (error) {
    return { ok: false, error: `${parsePrefix}: ${error.message}` };
  }
}

function walkFiles(rootDir, relDir, out = []) {
  const absDir = path.join(rootDir, relDir);
  if (!existsSync(absDir)) return out;
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walkFiles(rootDir, rel, out);
    else if (entry.isFile()) out.push(normalizePosix(rel));
  }
  return out;
}

function globToRegex(pattern) {
  const escaped = normalizePosix(pattern)
    .replace(/[.+^${}()|[\]\\]/gu, "\\$&")
    .replace(/\*\*/gu, "§§")
    .replace(/\*/gu, "[^/]*")
    .replace(/§§/gu, ".*");
  return new RegExp(`^${escaped}$`, "u");
}

function extractPathCandidates(command) {
  const tokens = command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/gu) ?? [];
  const paths = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const prev = tokens[i - 1];
    if (prev === "--output" || prev === "--out" || prev === ">") continue;
    let tok = tokens[i].replace(/^['"]|['"]$/gu, "");
    if (tok.startsWith("--config=")) tok = tok.slice("--config=".length);
    if (tok.startsWith("--tsconfig=")) tok = tok.slice("--tsconfig=".length);
    if (
      tok.startsWith("--") || tok.startsWith("http://") || tok.startsWith("https://")
      || tok.startsWith("/tmp/") || tok.startsWith("dist/") || tok.startsWith("node_modules/")
      || tok.startsWith(".tstrace") || tok.includes("*") || tok.includes("$")
    ) {
      continue;
    }
    const looksLikePath =
      /^(?:scripts|apps|packages|e2e|tests|tools|deploy|config|docs)\//u.test(tok)
      || /^(?:playwright|vitest|tsconfig|lighthouserc)\..*\.(?:ts|mts|mjs|js|cjs|json)$/u.test(tok);
    if (looksLikePath) paths.push(tok);
  }
  return paths;
}

function detectRetiredProvider(scriptName, command) {
  if (ACTIVE_ORIGIN_HEALTH_SCRIPTS.has(scriptName)) return null;
  if (/\bvercel\b|vercel\.app/iu.test(scriptName) || /(?:^|\s)(?:vercel|vc)(?:\s|$)|vercel\.app|vercel\.json/iu.test(command)) {
    return "퇴역 공급자(Vercel) 스크립트 유입 금지";
  }
  if (/\bsupabase\b|supabase\.co/iu.test(scriptName) || /\bsupabase(?:\s|$)|supabase\.co/iu.test(command)) {
    return "퇴역·미사용 공급자(Supabase) 스크립트 유입 금지";
  }
  if (/(?:^|[:_-])neon(?:$|[:_-])|neon\.tech/iu.test(scriptName) || /\bneonctl\b|neon\.tech/iu.test(command)) {
    return "퇴역 공급자(Neon) 스크립트 유입 금지";
  }
  if (
    /^(?:deploy|publish|release|cloud|infra):.*(?:^|[:_-])render(?:$|[:_-])/iu.test(scriptName)
    || /(?:^|[:_-])render-(?:deploy|service|blueprint|api|web)(?:$|[:_-])/iu.test(scriptName)
    || /api\.render\.com|onrender\.com|\brender\s+(?:deploy|trigger|deploys)\b/iu.test(command)
  ) {
    return "퇴역 공급자(Render) 배포 스크립트 유입 금지";
  }
  return null;
}

function collectWorkspacePackages(root) {
  const map = new Map();
  for (const base of ["apps", "packages", "tools", "services"]) {
    const absBase = path.join(root, base);
    if (!existsSync(absBase)) continue;
    for (const entry of readdirSync(absBase, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifestRel = `${base}/${entry.name}/package.json`;
      const manifestAbs = path.join(root, manifestRel);
      if (!existsSync(manifestAbs)) continue;
      try {
        const parsed = JSON.parse(readFileSync(manifestAbs, "utf8"));
        if (parsed?.name) map.set(parsed.name, { file: manifestRel, pkg: parsed });
      } catch {
        // 워크스페이스 package.json 파싱 오류는 별도 아키텍처 검증에서 보고한다.
      }
    }
  }
  return map;
}

function auditPackageScripts(root) {
  const violations = [];
  const loaded = readJsonFile(path.join(root, "package.json"), "package.json 파일이 없습니다.", "package.json JSON 파싱 실패");
  if (!loaded.ok) return { totalScripts: 0, checkedTargets: 0, violations: [loaded.error] };
  const scripts = loaded.value?.scripts;
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) {
    return { totalScripts: 0, checkedTargets: 0, violations: ["package.json의 scripts 객체가 비어 있거나 올바르지 않습니다."] };
  }

  const workspaceMap = collectWorkspacePackages(root);
  const byCommand = new Map();
  let checkedTargets = 0;

  for (const [name, rawCmd] of Object.entries(scripts)) {
    const cmd = String(rawCmd ?? "").trim();
    if (!cmd) {
      violations.push(`package.json [${name}]: 실행 명령이 비어 있습니다.`);
      continue;
    }
    const retiredReason = detectRetiredProvider(name, cmd);
    if (retiredReason) violations.push(`package.json [${name}]: ${retiredReason}`);

    const list = byCommand.get(cmd) ?? [];
    list.push(name);
    byCommand.set(cmd, list);

    for (const target of extractPathCandidates(cmd)) {
      checkedTargets += 1;
      if (!existsSync(path.join(root, target))) {
        violations.push(`package.json [${name}]: 대상 경로가 존재하지 않습니다 -> ${target}`);
      }
    }
    for (const match of cmd.matchAll(/pnpm\s+--filter\s+([@a-zA-Z0-9._/-]+)\s+(?:run\s+)?([a-zA-Z0-9:_-]+)/gu)) {
      const [, wsName, targetScript] = match;
      const ws = workspaceMap.get(wsName);
      if (!ws) violations.push(`package.json [${name}]: 존재하지 않는 워크스페이스 -> ${wsName}`);
      else if (!ws.pkg.scripts?.[targetScript]) {
        violations.push(`package.json [${name}]: 워크스페이스 ${wsName}(${ws.file})에 스크립트 없음 -> ${targetScript}`);
      }
    }
    for (const match of cmd.matchAll(/pnpm(?:\s+run)?\s+([a-zA-Z0-9:_-]+)/gu)) {
      const sub = match[1];
      if (PNPM_BUILTINS.has(sub)) continue;
      const before = cmd.slice(Math.max(0, match.index - 40), match.index);
      if (/--filter\s+\S+\s*$|^-r\b|\s-r\b/u.test(before)) continue;
      if (!scripts[sub]) violations.push(`package.json [${name}]: 존재하지 않는 하위 스크립트 참조 -> ${sub}`);
    }
  }

  for (const [, names] of byCommand.entries()) {
    if (names.length < 2) continue;
    const pairKey = [...names].sort().join("::");
    if (!ALLOWED_DUPLICATE_SCRIPT_PAIRS.has(pairKey)) {
      violations.push(`package.json 중복 스크립트 명령: ${names.sort().join(", ")}`);
    }
  }

  return { totalScripts: Object.keys(scripts).length, checkedTargets, scripts, violations };
}

function auditConfigCatalog(root) {
  const violations = [];
  const jsonFiles = walkFiles(root, "config").filter((rel) => rel.endsWith(".json")).sort();
  for (const rel of jsonFiles) {
    try {
      JSON.parse(readFileSync(path.join(root, rel), "utf8"));
    } catch (error) {
      violations.push(`config JSON 구문 오류: ${rel} (${error.message})`);
    }
  }

  const catalogRel = "config/config-catalog.json";
  const loaded = readJsonFile(path.join(root, catalogRel), `설정 카탈로그 누락: ${catalogRel}`, `${catalogRel} 파싱 실패`);
  if (!loaded.ok) {
    violations.push(loaded.error);
    return { totalJsonFiles: jsonFiles.length, catalogedEntries: 0, violations };
  }
  const catalog = loaded.value;

  const groupIds = new Set();
  const subdirPatterns = [];
  for (const group of Array.isArray(catalog.groups) ? catalog.groups : []) {
    if (!group?.id || !group?.title) {
      violations.push(`${catalogRel}: id 또는 title이 없는 그룹이 있습니다.`);
      continue;
    }
    if (groupIds.has(group.id)) violations.push(`${catalogRel}: 중복 그룹 id -> ${group.id}`);
    groupIds.add(group.id);
    for (const pattern of Array.isArray(group.directoryPatterns) ? group.directoryPatterns : []) {
      subdirPatterns.push(globToRegex(pattern));
    }
  }
  if (groupIds.size === 0) violations.push(`${catalogRel}: groups 배열이 비어 있습니다.`);

  const entryPaths = new Set();
  const entries = Array.isArray(catalog.entries) ? catalog.entries : [];
  for (const entry of entries) {
    const rel = typeof entry?.path === "string" ? normalizePosix(entry.path) : "";
    if (!rel) {
      violations.push(`${catalogRel}: path가 비어 있는 항목이 있습니다.`);
      continue;
    }
    if (entryPaths.has(rel)) violations.push(`${catalogRel}: 중복 등록 경로 -> ${rel}`);
    entryPaths.add(rel);
    if (!groupIds.has(entry.group)) {
      violations.push(`${catalogRel}: 선언되지 않은 그룹(${entry.group}) 참조 -> ${rel}`);
    }
    const abs = path.join(root, rel);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      violations.push(`${catalogRel}: 존재하지 않는 파일이 등록되어 있습니다 -> ${rel}`);
    }
  }

  for (const rel of jsonFiles) {
    const isRootConfig = rel.split("/").length === 2;
    if (isRootConfig) {
      if (!entryPaths.has(rel)) {
        violations.push(`${catalogRel}: 루트 config JSON이 카탈로그에 미등록 -> ${rel}`);
      }
    } else if (!entryPaths.has(rel) && !subdirPatterns.some((rx) => rx.test(rel))) {
      violations.push(`${catalogRel}: 하위 config JSON이 항목 또는 directoryPatterns에 미등록 -> ${rel}`);
    }
  }

  return { totalJsonFiles: jsonFiles.length, catalogedEntries: entryPaths.size, violations };
}

function auditScriptCatalog(root, scriptsMap = {}) {
  const violations = [];
  const catalogRel = "scripts/script-catalog.json";
  const loaded = readJsonFile(path.join(root, catalogRel), `스크립트 카탈로그 누락: ${catalogRel}`, `${catalogRel} 파싱 실패`);
  if (!loaded.ok) return { categories: 0, directories: 0, entrypoints: 0, violations: [loaded.error] };
  const catalog = loaded.value;

  const categoryIds = new Set();
  let entrypointCount = 0;
  for (const category of Array.isArray(catalog.categories) ? catalog.categories : []) {
    if (!category?.id || !category?.title) {
      violations.push(`${catalogRel}: id 또는 title이 없는 카테고리가 있습니다.`);
      continue;
    }
    if (categoryIds.has(category.id)) violations.push(`${catalogRel}: 중복 카테고리 id -> ${category.id}`);
    categoryIds.add(category.id);
    for (const rel of Array.isArray(category.entrypoints) ? category.entrypoints : []) {
      entrypointCount += 1;
      const abs = path.join(root, rel);
      if (!existsSync(abs) || !statSync(abs).isFile()) {
        violations.push(`${catalogRel}: 존재하지 않는 진입점 스크립트 -> ${rel}`);
      }
    }
    for (const command of Array.isArray(category.recommendedCommands) ? category.recommendedCommands : []) {
      const match = String(command).match(/^pnpm\s+run\s+([a-zA-Z0-9:_-]+)/u);
      if (match && Object.keys(scriptsMap).length > 0 && !scriptsMap[match[1]]) {
        violations.push(`${catalogRel}: 존재하지 않는 추천 명령 스크립트 -> ${match[1]}`);
      }
    }
  }
  if (categoryIds.size === 0) violations.push(`${catalogRel}: categories 배열이 비어 있습니다.`);

  const seenDirs = new Set();
  const directories = Array.isArray(catalog.directories) ? catalog.directories : [];
  for (const dirEntry of directories) {
    const rel = typeof dirEntry?.path === "string" ? normalizePosix(dirEntry.path) : "";
    if (!rel) {
      violations.push(`${catalogRel}: directories 항목의 path가 비어 있습니다.`);
      continue;
    }
    if (seenDirs.has(rel)) violations.push(`${catalogRel}: 중복 디렉터리 등록 -> ${rel}`);
    seenDirs.add(rel);
    if (!categoryIds.has(dirEntry.category)) {
      violations.push(`${catalogRel}: 디렉터리 ${rel}가 미선언 카테고리(${dirEntry.category})를 참조합니다.`);
    }
    const abs = path.join(root, rel);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) {
      violations.push(`${catalogRel}: 존재하지 않는 디렉터리 -> ${rel}`);
    }
  }

  return { categories: categoryIds.size, directories: seenDirs.size, entrypoints: entrypointCount, violations };
}

export function checkPackageScriptsCatalog({ root = DEFAULT_ROOT } = {}) {
  const startedAt = performance.now();
  const pkgResult = auditPackageScripts(root);
  const configResult = auditConfigCatalog(root);
  const scriptResult = auditScriptCatalog(root, pkgResult.scripts ?? {});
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
      if (!value) throw new UsageError("--root 옵션에는 디렉터리 경로가 필요합니다.");
      options.root = path.resolve(value);
    } else if (arg.startsWith("--root=")) {
      options.root = path.resolve(arg.slice("--root=".length));
    } else {
      throw new UsageError(`알 수 없는 옵션입니다: ${arg}`);
    }
  }
  return options;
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

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
