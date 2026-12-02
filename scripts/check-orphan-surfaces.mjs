#!/usr/bin/env node
/**
 * UI 고아 서피스 감지기 — apps/web/src/domains 하위 *(Panel|Page|Workspace|Hub|Deck|Dialog).tsx 중
 * 비테스트(프로덕션) 코드 어디에서도 import되지 않는 고아 화면을 2초 안에 정적 탐지한다.
 *
 * 사용법:
 *   node scripts/check-orphan-surfaces.mjs
 *   node scripts/check-orphan-surfaces.mjs --json
 *   node scripts/check-orphan-surfaces.mjs --check [--baseline scripts/orphan-surfaces-baseline.json]
 *   node scripts/check-orphan-surfaces.mjs --write-baseline
 *   node scripts/check-orphan-surfaces.mjs --allowlist <path> --check
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_SRC = "apps/web/src";
export const DEFAULT_DOMAINS = "apps/web/src/domains";
export const DEFAULT_BASELINE = "scripts/orphan-surfaces-baseline.json";
export const BASELINE_SCHEMA = "toonstudio.orphan-surfaces-baseline/1";

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs"];
const SOURCE_EXTENSION_SET = new Set(SOURCE_EXTENSIONS);
const SURFACE_NAME_PATTERN = /(Panel|Page|Workspace|Hub|Deck|Dialog)\.tsx$/u;
const SURFACE_KINDS = ["Panel", "Page", "Workspace", "Hub", "Deck", "Dialog"];
const TEST_FILE_PATTERN =
  /(?:\.test|\.spec|[.-]test-fixtures?|\.test-support|\.test-utils)\.[cm]?[tj]sx?$|(?:^|\/)(?:__tests__|__fixtures__|fixtures)\//u;

class UsageError extends Error {}

function toPosix(filePath) {
  return filePath.split(sep).join("/").replace(/^\.\//u, "");
}

function isTestFile(repoRelativePosix) {
  return TEST_FILE_PATTERN.test(repoRelativePosix);
}

function walkSourceFiles(directory, out = []) {
  if (!existsSync(directory)) return out;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(fullPath, out);
    } else if (entry.isFile() && SOURCE_EXTENSION_SET.has(extname(entry.name))) {
      out.push(normalize(fullPath));
    }
  }
  return out;
}

/**
 * 주석(한 줄/블록) 안의 가짜 import 문구는 제외하고 실제 import/export/dynamic import 경로만 추출한다.
 */
export function stripCommentsPreservingStrings(sourceText) {
  let out = "";
  let i = 0;
  const len = sourceText.length;
  while (i < len) {
    const ch = sourceText[i];
    const next = sourceText[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const cur = sourceText[i];
        out += cur;
        if (cur === "\\" && i + 1 < len) {
          out += sourceText[i + 1];
          i += 2;
          continue;
        }
        i += 1;
        if (cur === quote) break;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && sourceText[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(sourceText[i] === "*" && sourceText[i + 1] === "/")) {
        if (sourceText[i] === "\n") out += "\n";
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function resolveImportTarget(fromFile, specifier, srcRoot, fileSet) {
  if (!specifier) return null;
  let base;
  if (specifier.startsWith("@/")) {
    base = resolve(srcRoot, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = resolve(dirname(fromFile), specifier);
  } else {
    return null;
  }

  const normalizedBase = normalize(base);
  if (fileSet.has(normalizedBase)) return normalizedBase;

  const strippedExt = normalizedBase.replace(/\.(?:[cm]?js|jsx)$/u, "");
  for (const ext of SOURCE_EXTENSIONS) {
    const candidate = `${normalizedBase}${ext}`;
    if (fileSet.has(candidate)) return candidate;
  }
  if (strippedExt !== normalizedBase) {
    for (const ext of [".ts", ".tsx", ".mts", ".cts"]) {
      const candidate = `${strippedExt}${ext}`;
      if (fileSet.has(candidate)) return candidate;
    }
  }
  for (const ext of SOURCE_EXTENSIONS) {
    const indexCandidate = normalize(join(normalizedBase, `index${ext}`));
    if (fileSet.has(indexCandidate)) return indexCandidate;
  }
  return null;
}

const FAST_IMPORT_SPECIFIER_PATTERN = /(?:(?:from|import)\s+|import\s*\(\s*)["']([.@][^"'\r\n]+)["']/gu;

/**
 * 매치 위치가 한 줄 주석(//) 또는 블록 주석(/* ... *\/) 내부인지 빠르게 판별한다.
 * 전체 파일을 문자 단위로 복사하지 않고 실제 타깃 서피스 매치에 대해서만 호출한다.
 */
function isOffsetInsideComment(sourceText, offset) {
  const lineStart = sourceText.lastIndexOf("\n", offset) + 1;
  const linePrefix = sourceText.slice(lineStart, offset);
  const slashSlash = linePrefix.indexOf("//");
  if (slashSlash >= 0) {
    // 문자열 리터럴 내부의 "//"가 아닌 실제 주석 시작인지 확인
    const strippedLine = stripCommentsPreservingStrings(linePrefix);
    if (strippedLine.length < linePrefix.length) return true;
  }
  const lastBlockOpen = sourceText.lastIndexOf("/*", offset);
  if (lastBlockOpen < 0) return false;
  const lastBlockClose = sourceText.lastIndexOf("*/", offset);
  return lastBlockOpen > lastBlockClose;
}

function collectSurfaceMatches(file, sourceText, srcRoot, fileSet, targetSet) {
  FAST_IMPORT_SPECIFIER_PATTERN.lastIndex = 0;
  let match;
  let hits = null;
  while ((match = FAST_IMPORT_SPECIFIER_PATTERN.exec(sourceText)) !== null) {
    const target = resolveImportTarget(file, match[1], srcRoot, fileSet);
    if (!target || target === file || !targetSet.has(target)) continue;
    if (isOffsetInsideComment(sourceText, match.index)) continue;
    if (!hits) hits = new Set();
    hits.add(target);
  }
  return hits;
}

const RG_IMPORT_PREFILTER = "(?:from|import)\\s*\\(?\\s*['\"][.@][^'\"\\r\\n]*(?:Panel|Page|Workspace|Hub|Deck|Dialog)";

function prefilterImportersWithRipgrep(srcRoot) {
  const result = spawnSync(
    "rg",
    [
      "-l",
      "--color",
      "never",
      "-g",
      "*.{ts,tsx,js,jsx,mjs,mts,cjs}",
      RG_IMPORT_PREFILTER,
      srcRoot,
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  if (result.error || (result.status !== 0 && result.status !== 1)) return null;
  const files = result.stdout
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((filePath) => normalize(resolve(srcRoot, filePath)));
  return new Set(files);
}

/**
 * apps/web/src 전체의 정적·동적 import를 스캔해 domains 하위 UI 서피스 중
 * 프로덕션(비테스트) import가 0건인 고아 서피스를 수집한다.
 */
export function scanOrphanSurfaces({
  root = DEFAULT_ROOT,
  src = DEFAULT_SRC,
  domains = DEFAULT_DOMAINS,
} = {}) {
  const startedAt = performance.now();
  const resolvedRoot = resolve(root);
  const srcRoot = resolve(resolvedRoot, src);
  const domainsRoot = resolve(resolvedRoot, domains);
  const allFiles = walkSourceFiles(srcRoot);
  const fileSet = new Set(allFiles);

  const domainsPrefix = `${normalize(domainsRoot)}${sep}`;
  const productFiles = [];
  const testFiles = [];
  const surfaceMetaByFile = new Map();

  for (const file of allFiles) {
    const repoRel = toPosix(relative(resolvedRoot, file));
    if (isTestFile(repoRel)) {
      testFiles.push({ file, repoRel });
      continue;
    }
    productFiles.push({ file, repoRel });
    if (file.startsWith(domainsPrefix)) {
      const match = SURFACE_NAME_PATTERN.exec(basename(file));
      if (match) surfaceMetaByFile.set(file, { repoRel, kind: match[1] });
    }
  }

  const surfaceSet = new Set(surfaceMetaByFile.keys());
  const usedSurfaces = new Set();
  const rgCandidates = allFiles.length >= 200 ? prefilterImportersWithRipgrep(srcRoot) : null;

  for (const { file } of productFiles) {
    if (rgCandidates && !rgCandidates.has(file)) continue;
    const text = readFileSync(file, "utf8");
    const hits = collectSurfaceMatches(file, text, srcRoot, fileSet, surfaceSet);
    if (hits) {
      for (const target of hits) usedSurfaces.add(target);
    }
  }

  const candidateOrphanSet = new Set();
  for (const surfaceFile of surfaceSet) {
    if (!usedSurfaces.has(surfaceFile)) candidateOrphanSet.add(surfaceFile);
  }

  const testImporterCounts = new Map();
  if (candidateOrphanSet.size > 0) {
    const candidateStems = [...candidateOrphanSet].map((surfaceFile) =>
      basename(surfaceFile, ".tsx"),
    );
    const stemNeedleRegex = new RegExp(
      candidateStems.map((stem) => stem.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|"),
      "u",
    );
    for (const { file } of testFiles) {
      if (rgCandidates && !rgCandidates.has(file)) continue;
      const text = readFileSync(file, "utf8");
      if (!stemNeedleRegex.test(text)) continue;
      const hits = collectSurfaceMatches(file, text, srcRoot, fileSet, candidateOrphanSet);
      if (hits) {
        for (const target of hits) {
          testImporterCounts.set(target, (testImporterCounts.get(target) ?? 0) + 1);
        }
      }
    }
  }

  const orphans = [];
  const byKind = Object.fromEntries(SURFACE_KINDS.map((kind) => [kind, 0]));
  for (const surfaceFile of candidateOrphanSet) {
    const meta = surfaceMetaByFile.get(surfaceFile);
    const testCount = testImporterCounts.get(surfaceFile) ?? 0;
    byKind[meta.kind] = (byKind[meta.kind] ?? 0) + 1;
    orphans.push({
      path: meta.repoRel,
      kind: meta.kind,
      status: testCount > 0 ? "test-only" : "unreferenced",
      testImporterCount: testCount,
    });
  }

  orphans.sort((left, right) => left.path.localeCompare(right.path, "en"));
  const elapsedMs = Math.round(performance.now() - startedAt);
  return {
    tool: "check-orphan-surfaces",
    elapsedMs,
    scannedSourceFiles: allFiles.length,
    scannedSurfaces: surfaceMetaByFile.size,
    orphanCount: orphans.length,
    byKind,
    orphans,
  };
}

export function readBaselineFile(root, baselinePath) {
  const abs = resolve(root, baselinePath);
  if (!existsSync(abs)) return { missing: true, entries: [], path: baselinePath };
  const parsed = JSON.parse(readFileSync(abs, "utf8"));
  const rawEntries = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.entries)
      ? parsed.entries
      : [];
  const entries = [...new Set(
    rawEntries
      .map((item) => (typeof item === "string" ? item : item?.path))
      .filter((item) => typeof item === "string" && item.trim().length > 0)
      .map((item) => toPosix(item.trim())),
  )].sort((a, b) => a.localeCompare(b, "en"));
  return { missing: false, entries, path: baselinePath };
}

export function evaluateOrphanSurfaces({ scan, baselineEntries = [] }) {
  const allowSet = new Set(baselineEntries.map((entry) => toPosix(entry)));
  const currentPaths = new Set(scan.orphans.map((item) => item.path));
  const newOrphans = scan.orphans.filter((item) => !allowSet.has(item.path));
  const resolvedBaselineEntries = [...allowSet]
    .filter((entry) => !currentPaths.has(entry))
    .sort((a, b) => a.localeCompare(b, "en"));
  return {
    ...scan,
    ok: newOrphans.length === 0,
    baselineCount: allowSet.size,
    newOrphanCount: newOrphans.length,
    resolvedBaselineCount: resolvedBaselineEntries.length,
    newOrphans,
    resolvedBaselineEntries,
  };
}

export function formatKoreanSummary(report) {
  const kindSummary = SURFACE_KINDS
    .map((kind) => `${kind} ${report.byKind[kind] ?? 0}`)
    .join(" · ");
  const lines = [
    `[orphan-surfaces] UI 서피스 정적 스캔 완료 (${report.elapsedMs}ms · 대상 ${report.scannedSurfaces.toLocaleString("ko-KR")}개 / 전체 소스 ${report.scannedSourceFiles.toLocaleString("ko-KR")}개)`,
    `- 비테스트 import 0건 고아 서피스: 총 ${report.orphanCount.toLocaleString("ko-KR")}개 (${kindSummary})`,
    `- 기준선/허용목록 대비 신규 고아: ${report.newOrphanCount.toLocaleString("ko-KR")}개 · 정리 완료 항목: ${report.resolvedBaselineCount.toLocaleString("ko-KR")}개`,
  ];
  if (report.newOrphans.length > 0) {
    lines.push("", "신규 고아 서피스 (실제 라우트·메뉴에 연결하거나 불필요하면 제거하세요):");
    for (const item of report.newOrphans.slice(0, 30)) {
      const badge = item.status === "test-only" ? `테스트 전용 참조 ${item.testImporterCount}건` : "참조 없음";
      lines.push(`  - [${item.kind}] ${item.path} (${badge})`);
    }
    if (report.newOrphans.length > 30) {
      lines.push(`  ... 외 ${report.newOrphans.length - 30}개 (--json 옵션으로 전체 확인)`);
    }
  } else if (report.orphanCount > 0 && report.baselineCount === 0) {
    lines.push("", "상위 고아 서피스 목록:");
    for (const item of report.orphans.slice(0, 15)) {
      const badge = item.status === "test-only" ? `테스트 전용 ${item.testImporterCount}건` : "참조 없음";
      lines.push(`  - [${item.kind}] ${item.path} (${badge})`);
    }
  }
  if (report.resolvedBaselineEntries.length > 0) {
    lines.push(
      "",
      `기준선에서 이미 해결된 항목 ${report.resolvedBaselineEntries.length}개: \`node scripts/check-orphan-surfaces.mjs --write-baseline\`으로 기준선을 줄일 수 있습니다.`,
    );
  }
  return lines.join("\n");
}

export function parseCliArgs(argv) {
  const options = {
    root: DEFAULT_ROOT,
    src: DEFAULT_SRC,
    domains: DEFAULT_DOMAINS,
    baseline: DEFAULT_BASELINE,
    check: false,
    writeBaseline: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const take = () => {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new UsageError(`${arg} 옵션에는 값이 필요합니다.`);
      return value;
    };
    if (arg === "--json") options.json = true;
    else if (arg === "--check") options.check = true;
    else if (arg === "--write-baseline") options.writeBaseline = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--root") options.root = resolve(take());
    else if (arg.startsWith("--root=")) options.root = resolve(arg.slice("--root=".length));
    else if (arg === "--src") options.src = take();
    else if (arg === "--domains") options.domains = take();
    else if (arg === "--baseline" || arg === "--allowlist") options.baseline = take();
    else if (arg.startsWith("--baseline=")) options.baseline = arg.slice("--baseline=".length);
    else if (arg.startsWith("--allowlist=")) options.baseline = arg.slice("--allowlist=".length);
    else throw new UsageError(`알 수 없는 옵션입니다: ${arg}`);
  }
  if (options.check && options.writeBaseline) {
    throw new UsageError("--check 와 --write-baseline 은 함께 사용할 수 없습니다.");
  }
  return options;
}

export function main(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (caught) {
    error(`[orphan-surfaces] ${caught instanceof Error ? caught.message : String(caught)}`);
    return 2;
  }
  if (options.help) {
    log("사용법: node scripts/check-orphan-surfaces.mjs [--json] [--check|--write-baseline] [--baseline <path>|--allowlist <path>] [--root <dir>]");
    return 0;
  }

  const scan = scanOrphanSurfaces({
    root: options.root,
    src: options.src,
    domains: options.domains,
  });

  if (options.writeBaseline) {
    const absBaseline = resolve(options.root, options.baseline);
    const payload = {
      schema: BASELINE_SCHEMA,
      note: "기존 UI 고아 서피스 기준선(래칫). 신규 고아 UI 파일은 절대 추가하지 않고 연결·정리 후 --write-baseline으로 줄입니다.",
      totalOrphans: scan.orphanCount,
      byKind: scan.byKind,
      entries: scan.orphans.map((item) => item.path),
    };
    mkdirSync(dirname(absBaseline), { recursive: true });
    writeFileSync(absBaseline, `${JSON.stringify(payload, null, 2)}\n`);
    log(`[orphan-surfaces] 기준선 저장 완료 (${scan.orphanCount}개) -> ${options.baseline}`);
    return 0;
  }

  const baseline = readBaselineFile(options.root, options.baseline);
  const report = evaluateOrphanSurfaces({ scan, baselineEntries: baseline.entries });
  if (options.json) {
    log(JSON.stringify(report, null, 2));
  } else {
    log(formatKoreanSummary(report));
  }

  if (options.check) {
    if (baseline.missing) {
      error(`[orphan-surfaces] 기준선 파일이 없습니다: ${options.baseline}. 먼저 --write-baseline으로 기준선을 생성하세요.`);
      return 1;
    }
    if (report.newOrphanCount > 0) {
      error(`[orphan-surfaces] 게이트 실패: 기준선 밖 신규 고아 UI 서피스 ${report.newOrphanCount}건이 감지되었습니다.`);
      return 1;
    }
    if (!options.json) {
      log("[orphan-surfaces] 게이트 통과: 신규 고아 UI 서피스 0건");
    }
  }
  return 0;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(process.argv[1]));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) {
  process.exitCode = main();
}
