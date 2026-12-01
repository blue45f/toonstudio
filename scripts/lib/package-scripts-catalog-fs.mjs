/**
 * config/ 및 scripts/ 카탈로그 무결성 검증용 안전한 파일시스템·정규화·글롭·감사 모듈.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { findDuplicateJsonKeys, parsePnpmInvocation, splitCommandSegments } from "./package-scripts-catalog-parser.mjs";

const VALID_DIRECTORY_STATUSES = new Set(["active", "historical"]);

export const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function isInsideRealRoot(absPath, realRoot) {
  try {
    const resolved = realpathSync(absPath);
    return resolved === realRoot || resolved.startsWith(`${realRoot}${path.sep}`);
  } catch {
    return false;
  }
}

export function canonicalizeRepoPath(raw, requiredPrefix = null) {
  if (typeof raw !== "string") return { ok: false, error: `문자열 경로가 아닙니다(${typeof raw})` };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "경로가 비어 있습니다" };
  if (trimmed.includes("\\")) return { ok: false, error: `역슬래시(\\) 경로는 허용되지 않습니다 -> ${raw}` };
  if (trimmed.startsWith("/")) return { ok: false, error: `절대 경로는 허용되지 않습니다 -> ${raw}` };
  const withoutTrailing = trimmed.replace(/\/+$/u, "");
  const normalized = path.posix.normalize(withoutTrailing);
  if (normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    return { ok: false, error: `저장소 루트 밖으로 탈출하는 경로 -> ${raw}` };
  }
  if (normalized !== withoutTrailing) {
    return { ok: false, error: `비정규 경로 표기(., //, .. 포함) -> ${raw} (정규형: ${normalized})` };
  }
  if (requiredPrefix) {
    const barePrefix = requiredPrefix.replace(/\/+$/u, "");
    if (normalized !== barePrefix && !normalized.startsWith(`${barePrefix}/`)) {
      return { ok: false, error: `${barePrefix}/ 하위 경로여야 합니다 -> ${raw}` };
    }
  }
  return { ok: true, canonical: normalized };
}

export function walkFilesSafe(rootDir, realRoot, relDir, out = [], violations = []) {
  const absDir = path.join(rootDir, relDir);
  if (!existsSync(absDir)) return out;
  if (!isInsideRealRoot(absDir, realRoot)) {
    violations.push(`저장소 루트 밖 디렉터리 참조 금지: ${relDir}`);
    return out;
  }
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "__pycache__") continue;
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      violations.push(`심볼릭 링크 금지: ${rel}`);
      continue;
    }
    if (entry.isDirectory()) walkFilesSafe(rootDir, realRoot, rel, out, violations);
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

export function readJsonChecked(absPath, relPath, realRoot, missingMessage, violations) {
  if (!existsSync(absPath)) {
    if (missingMessage) violations.push(missingMessage);
    return { ok: false, value: null };
  }
  try {
    if (lstatSync(absPath).isSymbolicLink()) {
      violations.push(`심볼릭 링크 JSON 금지: ${relPath}`);
      return { ok: false, value: null };
    }
  } catch {
    // existsSync 통과 후 lstat 실패 시 아래 readFileSync 오류로 처리
  }
  if (!isInsideRealRoot(absPath, realRoot)) {
    violations.push(`저장소 루트 밖 JSON 파일 금지: ${relPath}`);
    return { ok: false, value: null };
  }
  let raw;
  try {
    raw = readFileSync(absPath, "utf8");
  } catch (error) {
    violations.push(`${relPath} 읽기 실패: ${error.message}`);
    return { ok: false, value: null };
  }
  for (const dupPath of findDuplicateJsonKeys(raw)) {
    violations.push(`${relPath}: 중복 JSON 키 감지 -> ${dupPath}`);
  }
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch (error) {
    violations.push(`${relPath} JSON 파싱 실패: ${error.message}`);
    return { ok: false, value: null };
  }
}

export function compileSafeGlob(pattern, groupDir, catalogRel, violations) {
  if (typeof pattern !== "string" || !pattern.trim()) {
    violations.push(`${catalogRel}: directoryPatterns 항목은 비어 있지 않은 문자열이어야 합니다.`);
    return null;
  }
  if (pattern.includes("\\")) {
    violations.push(`${catalogRel}: directoryPatterns에 역슬래시(\\)를 쓸 수 없습니다 -> ${pattern}`);
    return null;
  }
  if (pattern.includes("**")) {
    violations.push(`${catalogRel}: 광역 와일드카드(**) 패턴은 금지됩니다 -> ${pattern}`);
    return null;
  }
  if (pattern.includes("..")) {
    violations.push(`${catalogRel}: directoryPatterns에 상위 경로(..)를 쓸 수 없습니다 -> ${pattern}`);
    return null;
  }
  const requiredPrefix = groupDir === "config" ? "config/" : `${groupDir}/`;
  if (!pattern.startsWith(requiredPrefix)) {
    violations.push(`${catalogRel}: 패턴 ${pattern}은(는) 소속 디렉터리(${requiredPrefix}) 아래에 있어야 합니다.`);
    return null;
  }
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/gu, "\\$&").replace(/\*/gu, "[^/]*");
  return { raw: pattern, regex: new RegExp(`^${escaped}$`, "u") };
}

export function auditConfigCatalog(root, realRoot) {
  const violations = [];
  const allConfigFiles = walkFilesSafe(root, realRoot, "config", [], violations).sort();
  const jsonFiles = allConfigFiles.filter((rel) => rel.endsWith(".json"));
  for (const rel of jsonFiles) {
    readJsonChecked(path.join(root, rel), rel, realRoot, `파일 누락: ${rel}`, violations);
  }

  const catalogRel = "config/config-catalog.json";
  const loaded = readJsonChecked(path.join(root, catalogRel), catalogRel, realRoot, `설정 카탈로그 누락: ${catalogRel}`, violations);
  if (!loaded.ok) return { totalJsonFiles: jsonFiles.length, catalogedEntries: 0, violations };
  const catalog = loaded.value;
  if (!isPlainObject(catalog)) {
    violations.push(`${catalogRel}: 최상위 JSON 값이 객체가 아닙니다.`);
    return { totalJsonFiles: jsonFiles.length, catalogedEntries: 0, violations };
  }

  const groupsById = new Map();
  const subdirGroups = [];
  const compiledPatterns = [];
  if (!Array.isArray(catalog.groups) || catalog.groups.length === 0) {
    violations.push(`${catalogRel}: groups 배열이 비어 있거나 배열이 아닙니다.`);
  } else {
    for (const group of catalog.groups) {
      if (!isPlainObject(group) || typeof group.id !== "string" || !group.id.trim() || typeof group.title !== "string" || !group.title.trim()) {
        violations.push(`${catalogRel}: id 또는 title이 올바른 문자열이 아닌 그룹이 있습니다.`);
        continue;
      }
      if (groupsById.has(group.id)) {
        violations.push(`${catalogRel}: 중복 그룹 id -> ${group.id}`);
        continue;
      }
      const dirCheck = canonicalizeRepoPath(group.directory ?? "config", "config");
      if (!dirCheck.ok) {
        violations.push(`${catalogRel}: 그룹(${group.id}) directory 오류 -> ${dirCheck.error}`);
        continue;
      }
      if (group.requireExplicitEntries !== undefined && typeof group.requireExplicitEntries !== "boolean") {
        violations.push(`${catalogRel}: 그룹(${group.id}) requireExplicitEntries는 불리언이어야 합니다.`);
      }
      const groupRecord = {
        id: group.id,
        directory: dirCheck.canonical,
        requireExplicitEntries: group.requireExplicitEntries === true,
      };
      groupsById.set(group.id, groupRecord);
      if (dirCheck.canonical !== "config") subdirGroups.push(groupRecord);

      if (group.directoryPatterns !== undefined) {
        if (!Array.isArray(group.directoryPatterns)) {
          violations.push(`${catalogRel}: 그룹(${group.id}) directoryPatterns는 배열이어야 합니다.`);
        } else {
          for (const pattern of group.directoryPatterns) {
            const compiled = compileSafeGlob(pattern, dirCheck.canonical, catalogRel, violations);
            if (compiled) compiledPatterns.push({ ...compiled, requireExplicitEntries: groupRecord.requireExplicitEntries });
          }
        }
      }
    }
  }

  for (const pat of compiledPatterns) {
    if (!allConfigFiles.some((rel) => pat.regex.test(rel))) {
      violations.push(`${catalogRel}: 매칭되는 파일이 없는 죽은 패턴(dead pattern) -> ${pat.raw}`);
    }
  }

  const entryPaths = new Set();
  if (!Array.isArray(catalog.entries)) {
    violations.push(`${catalogRel}: entries가 배열이 아닙니다.`);
  } else {
    for (const entry of catalog.entries) {
      if (!isPlainObject(entry)) {
        violations.push(`${catalogRel}: entries 항목이 객체가 아닙니다.`);
        continue;
      }
      const pathCheck = canonicalizeRepoPath(entry.path, "config");
      if (!pathCheck.ok) {
        violations.push(`${catalogRel}: 항목 path 오류 -> ${pathCheck.error}`);
        continue;
      }
      const rel = pathCheck.canonical;
      if (entryPaths.has(rel)) violations.push(`${catalogRel}: 중복 등록 경로 -> ${rel}`);
      entryPaths.add(rel);

      if (typeof entry.group !== "string" || !groupsById.has(entry.group)) {
        violations.push(`${catalogRel}: 선언되지 않은 그룹(${String(entry.group)}) 참조 -> ${rel}`);
      } else {
        const grp = groupsById.get(entry.group);
        const inExpectedDir = grp.directory === "config"
          ? rel.split("/").length === 2
          : rel.startsWith(`${grp.directory}/`);
        if (!inExpectedDir) {
          violations.push(`${catalogRel}: ${rel}은(는) 그룹 ${grp.id}(${grp.directory}/) 경로 소속과 불일치합니다.`);
        }
      }

      const abs = path.join(root, rel);
      if (!existsSync(abs) || !isInsideRealRoot(abs, realRoot) || !statSync(abs).isFile()) {
        violations.push(`${catalogRel}: 존재하지 않거나 루트 밖 파일이 등록되어 있습니다 -> ${rel}`);
      }

      if (entry.consumers !== undefined) {
        if (!Array.isArray(entry.consumers)) {
          violations.push(`${catalogRel}: ${rel}의 consumers는 배열이어야 합니다.`);
        } else {
          for (const consumer of entry.consumers) {
            const cCheck = canonicalizeRepoPath(consumer);
            if (!cCheck.ok) {
              violations.push(`${catalogRel}: ${rel} consumer 경로 오류 -> ${cCheck.error}`);
              continue;
            }
            const cAbs = path.join(root, cCheck.canonical);
            if (!existsSync(cAbs) || !isInsideRealRoot(cAbs, realRoot)) {
              violations.push(`${catalogRel}: ${rel}의 consumer 경로가 존재하지 않습니다 -> ${consumer}`);
            }
          }
        }
      }
    }
  }

  for (const rel of jsonFiles) {
    if (rel.split("/").length === 2) {
      if (!entryPaths.has(rel)) violations.push(`${catalogRel}: 루트 config JSON이 카탈로그에 미등록 -> ${rel}`);
      continue;
    }
    const owningGroup = subdirGroups.find((g) => rel.startsWith(`${g.directory}/`));
    if (owningGroup?.requireExplicitEntries) {
      if (!entryPaths.has(rel)) {
        violations.push(`${catalogRel}: 명시 등록 필수 그룹(${owningGroup.id})의 JSON이 entries에 미등록 -> ${rel}`);
      }
      continue;
    }
    const coveredByPattern = compiledPatterns.some((pat) => !pat.requireExplicitEntries && pat.regex.test(rel));
    if (!entryPaths.has(rel) && !coveredByPattern) {
      violations.push(`${catalogRel}: 하위 config JSON이 항목 또는 directoryPatterns에 미등록 -> ${rel}`);
    }
  }

  return { totalJsonFiles: jsonFiles.length, catalogedEntries: entryPaths.size, violations };
}

export function auditScriptCatalog(root, realRoot, rootScripts = {}) {
  const violations = [];
  const catalogRel = "scripts/script-catalog.json";
  const loaded = readJsonChecked(path.join(root, catalogRel), catalogRel, realRoot, `스크립트 카탈로그 누락: ${catalogRel}`, violations);
  if (!loaded.ok) return { categories: 0, directories: 0, entrypoints: 0, violations };
  const catalog = loaded.value;
  if (!isPlainObject(catalog)) {
    violations.push(`${catalogRel}: 최상위 JSON 값이 객체가 아닙니다.`);
    return { categories: 0, directories: 0, entrypoints: 0, violations };
  }

  const categoryIds = new Set();
  const seenEntrypoints = new Set();
  let entrypointCount = 0;

  if (!Array.isArray(catalog.categories) || catalog.categories.length === 0) {
    violations.push(`${catalogRel}: categories 배열이 비어 있거나 배열이 아닙니다.`);
  } else {
    for (const category of catalog.categories) {
      if (!isPlainObject(category) || typeof category.id !== "string" || !category.id.trim() || typeof category.title !== "string" || !category.title.trim()) {
        violations.push(`${catalogRel}: id 또는 title이 올바른 문자열이 아닌 카테고리가 있습니다.`);
        continue;
      }
      if (categoryIds.has(category.id)) violations.push(`${catalogRel}: 중복 카테고리 id -> ${category.id}`);
      categoryIds.add(category.id);

      if (!Array.isArray(category.entrypoints)) {
        violations.push(`${catalogRel}: 카테고리(${category.id}) entrypoints는 배열이어야 합니다.`);
      } else {
        for (const rawEntry of category.entrypoints) {
          const check = canonicalizeRepoPath(rawEntry, "scripts");
          if (!check.ok) {
            violations.push(`${catalogRel}: 진입점 경로 오류 -> ${check.error}`);
            continue;
          }
          entrypointCount += 1;
          if (seenEntrypoints.has(check.canonical)) {
            violations.push(`${catalogRel}: 카테고리 간 중복 진입점 스크립트 -> ${check.canonical}`);
          }
          seenEntrypoints.add(check.canonical);
          const abs = path.join(root, check.canonical);
          if (!existsSync(abs) || !isInsideRealRoot(abs, realRoot) || !statSync(abs).isFile()) {
            violations.push(`${catalogRel}: 존재하지 않는 진입점 스크립트 -> ${check.canonical}`);
          }
        }
      }

      if (category.recommendedCommands !== undefined) {
        if (!Array.isArray(category.recommendedCommands)) {
          violations.push(`${catalogRel}: 카테고리(${category.id}) recommendedCommands는 배열이어야 합니다.`);
        } else {
          for (const rawCommand of category.recommendedCommands) {
            if (typeof rawCommand !== "string" || !rawCommand.trim()) {
              violations.push(`${catalogRel}: 카테고리(${category.id}) 추천 명령은 비어 있지 않은 문자열이어야 합니다.`);
              continue;
            }
            for (const seg of splitCommandSegments(rawCommand, ".")) {
              const pnpmInfo = parsePnpmInvocation(seg.tokens);
              if (!pnpmInfo || (pnpmInfo.kind !== "run" && pnpmInfo.kind !== "bare") || pnpmInfo.filters.length > 0 || pnpmInfo.recursive) continue;
              const target = pnpmInfo.target;
              if (target && Object.keys(rootScripts).length > 0 && !Object.hasOwn(rootScripts, target)) {
                violations.push(`${catalogRel}: 존재하지 않는 추천 명령 스크립트 -> ${target}`);
              }
            }
          }
        }
      }
    }
  }

  const seenDirs = new Set();
  if (!Array.isArray(catalog.directories)) {
    violations.push(`${catalogRel}: directories가 배열이 아닙니다.`);
  } else {
    for (const dirEntry of catalog.directories) {
      if (!isPlainObject(dirEntry)) {
        violations.push(`${catalogRel}: directories 항목이 객체가 아닙니다.`);
        continue;
      }
      const check = canonicalizeRepoPath(dirEntry.path, "scripts");
      if (!check.ok) {
        violations.push(`${catalogRel}: directories path 오류 -> ${check.error}`);
        continue;
      }
      if (seenDirs.has(check.canonical)) violations.push(`${catalogRel}: 중복 디렉터리 등록 -> ${check.canonical}`);
      seenDirs.add(check.canonical);
      if (typeof dirEntry.category !== "string" || !categoryIds.has(dirEntry.category)) {
        violations.push(`${catalogRel}: 디렉터리 ${check.canonical}가 미선언 카테고리(${String(dirEntry.category)})를 참조합니다.`);
      }
      if (typeof dirEntry.status !== "string" || !VALID_DIRECTORY_STATUSES.has(dirEntry.status)) {
        violations.push(`${catalogRel}: 디렉터리 ${check.canonical}의 status는 active 또는 historical이어야 합니다(현재 ${String(dirEntry.status)}).`);
      }
      const abs = path.join(root, check.canonical);
      if (!existsSync(abs) || !isInsideRealRoot(abs, realRoot) || !statSync(abs).isDirectory()) {
        violations.push(`${catalogRel}: 존재하지 않는 디렉터리 -> ${check.canonical}`);
      }
    }
  }

  const scriptsAbs = path.join(root, "scripts");
  if (existsSync(scriptsAbs) && isInsideRealRoot(scriptsAbs, realRoot)) {
    for (const entry of readdirSync(scriptsAbs, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "__pycache__") continue;
      const rel = `scripts/${entry.name}`;
      if (entry.isSymbolicLink()) violations.push(`심볼릭 링크 금지: ${rel}`);
      else if (entry.isDirectory() && !seenDirs.has(rel)) {
        violations.push(`${catalogRel}: 실제 하위 디렉터리가 directories에 미등록 -> ${rel}/`);
      }
    }
  }

  return { categories: categoryIds.size, directories: seenDirs.size, entrypoints: entrypointCount, violations };
}
