#!/usr/bin/env node
/**
 * WASM 묶음 실연결 감사 CLI (`scripts/audit-wasm64-live-wiring.mjs`).
 *
 * 실제 Vite 엔트리포인트(`apps/web/src/app/main.tsx`)에서 출발해 TypeScript 파서로 정적 import, 동적 import,
 * Worker 모듈(`new Worker(new URL("./x.worker.ts", import.meta.url))`)을 따라가고, `domains/creator/wasm64/` 아래 폴더(묶음)마다
 * 실제 도달 가능 등급을 분류한다. 묶음의 예전 이름은 `wasm64-wave<번호>-<이름>`이었다. JSON 필드와 옵션의 wave 는 그 이름을
 * 쓰던 때의 것을 그대로 둔 것이다.
 *
 * - Tier A: 허브(`runtime-loopback-extensions`)를 제외해도 실제 에디터·익스포트·브러시·프로덕션 경로에서 도달 가능
 * - Tier B: 허브 경유로만 도달 가능
 * - Tier C: 저장소에 존재하지만 `main.tsx` 기준 런타임 도달 호출자 0건
 *
 * 묶음이나 허브의 폴더를 찾지 못하면 실패한다. 묶음 폴더가 옮겨지면 0개로, 허브가 옮겨지면 모두 Tier A로 잘못 세기 때문이다.
 *
 * 사용법:
 *   node scripts/audit-wasm64-live-wiring.mjs [--json] [--min-tier-a <n>] [--verbose]
 *        [--root <dir>] [--entry <path>] [--hub-dir <path>] [--waves-dir <path>]
 *
 * 종료 코드: 0 통과 / 1 `--min-tier-a` 회귀 게이트 실패 / 2 인자·환경 오류.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_ENTRY = "apps/web/src/app/main.tsx";
const DEFAULT_HUB_DIR = "apps/web/src/domains/creator/runtime-loopback-extensions";
const DEFAULT_WAVES_DIR = "apps/web/src/domains/creator/wasm64";

const CODE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const CODE_EXTENSION_SET = new Set(CODE_EXTENSIONS);
const ASSET_EXTENSION_SET = new Set([
  ".css", ".scss", ".sass", ".less", ".styl", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp",
  ".avif", ".ico", ".bmp", ".glb", ".gltf", ".vrm", ".fbx", ".obj", ".wasm", ".onnx", ".ttf",
  ".otf", ".woff", ".woff2", ".mp3", ".ogg", ".wav", ".m4a", ".mp4", ".webm", ".bin", ".wgsl",
  ".glsl", ".hdr", ".exr", ".ktx2", ".basis", ".pdf", ".zip", ".json",
]);
const DECLARATION_PATTERN = /\.d\.[cm]?ts$/u;
const TEST_FILE_PATTERN = /(?:\.test|\.spec)\.[cm]?[jt]sx?$/u;

const USAGE = [
  "사용법: node scripts/audit-wasm64-live-wiring.mjs [--json] [--min-tier-a <n>] [--verbose]",
  "        [--root <dir>] [--entry <path>] [--hub-dir <path>] [--waves-dir <path>]",
].join("\n");

class UsageError extends Error {}

function toPosix(value) {
  return value.split(path.sep).join("/");
}

function compareText(left, right) {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function isUnderDir(filePosix, dirPosix) {
  const normalizedDir = dirPosix.replace(/\/+$/u, "");
  return filePosix === normalizedDir || filePosix.startsWith(`${normalizedDir}/`);
}

export function parseArguments(argv) {
  const options = {
    root: DEFAULT_ROOT,
    entry: DEFAULT_ENTRY,
    hubDir: DEFAULT_HUB_DIR,
    wavesDir: DEFAULT_WAVES_DIR,
    json: false,
    verbose: false,
    minTierA: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const takeValue = () => {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new UsageError(`${arg} 옵션에는 값이 필요해요.`);
      }
      i += 1;
      return value;
    };

    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--verbose") {
      options.verbose = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--min-tier-a") {
      const raw = takeValue();
      const parsed = Number.parseInt(raw, 10);
      if (!/^\d+$/u.test(raw) || !Number.isSafeInteger(parsed) || parsed < 0) {
        throw new UsageError(`--min-tier-a 값은 0 이상의 정수여야 해요 (입력값: ${raw}).`);
      }
      options.minTierA = parsed;
    } else if (arg === "--root") {
      options.root = path.resolve(takeValue());
    } else if (arg === "--entry") {
      options.entry = toPosix(takeValue()).replace(/^\.\//u, "");
    } else if (arg === "--hub-dir") {
      options.hubDir = toPosix(takeValue()).replace(/^\.\//u, "").replace(/\/+$/u, "");
    } else if (arg === "--waves-dir") {
      options.wavesDir = toPosix(takeValue()).replace(/^\.\//u, "").replace(/\/+$/u, "");
    } else {
      throw new UsageError(`알 수 없는 인자예요: ${arg}`);
    }
  }

  return options;
}

/**
 * `ts.preProcessFile`이 반환한 import 위치(`pos`) 직전 문맥으로
 * 런타임에 지워지는 순수 `import type` / `export type` 및 타입 위치 `import(...)`를 판별한다.
 */
function isTypeOnlyReferenceAt(sourceText, specifierPos) {
  const nearPrefix = sourceText.slice(Math.max(0, specifierPos - 64), specifierPos);
  if (/(?:\btypeof\s+|:\s*|\bas\s+|<\s*)import\s*\(\s*["'`]?$/u.test(nearPrefix)) {
    return true;
  }

  let cursor = Math.max(0, specifierPos - 1);
  while (cursor > 0) {
    const ch = sourceText[cursor];
    if (ch === ";" || ch === "\n") {
      const segment = sourceText.slice(cursor + 1, specifierPos).trimStart();
      if (/^(?:import|export)\b/u.test(segment)) {
        return /^(?:import|export)\s+type\b/u.test(segment);
      }
      if (ch === ";") {
        return false;
      }
    }
    cursor -= 1;
  }
  const head = sourceText.slice(0, specifierPos).trimStart();
  return /^(?:import|export)\s+type\b/u.test(head);
}

/**
 * Vite 가 따로 묶는 Worker 모듈의 지정자: `new Worker(new URL("./x.worker.ts", import.meta.url))`. import 문이 아니라서
 * `ts.preProcessFile`에 나오지 않는다.
 */
function extractModuleUrlSpecifiers(sourceText, fileName) {
  if (!sourceText.includes("import.meta.url") || !/\bnew\s+URL\b/u.test(sourceText)) return [];
  const source = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest);
  const specifiers = [];
  const visit = (node) => {
    if (ts.isNewExpression(node) && /^(?:(?:globalThis|window|self)\.)?(?:Worker|SharedWorker)$/u.test(node.expression.getText(source))) {
      const url = node.arguments?.[0];
      if (url && ts.isNewExpression(url) && url.expression.getText(source) === "URL" && url.arguments?.length === 2) {
        const [target, base] = url.arguments;
        if (ts.isStringLiteralLike(target) && base.getText(source) === "import.meta.url") specifiers.push(target.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return specifiers;
}

/**
 * 단일 모듈의 정적 import, 동적 import, Worker 모듈의 런타임 지정자를 추출한다.
 */
export function extractModuleImportSpecifiers(sourceText, fileName = "module.ts") {
  const preProcessed = ts.preProcessFile(sourceText, true, true);
  const runtimeSpecifiers = new Set();
  let typeOnlySkippedCount = 0;

  for (const entry of preProcessed.importedFiles) {
    const specifier = entry.fileName;
    if (!specifier) continue;
    if (isTypeOnlyReferenceAt(sourceText, entry.pos)) {
      typeOnlySkippedCount += 1;
      continue;
    }
    runtimeSpecifiers.add(specifier);
  }
  for (const specifier of extractModuleUrlSpecifiers(sourceText, fileName)) runtimeSpecifiers.add(specifier);

  return {
    specifiers: [...runtimeSpecifiers],
    typeOnlySkippedCount,
  };
}

function loadPathAliases(root) {
  const fallback = [{ prefix: "@/", targetDir: path.join(root, "apps/web/src") }];
  const tsconfigFile = path.join(root, "tsconfig.json");
  if (!fs.existsSync(tsconfigFile)) return fallback;

  const readResult = ts.readConfigFile(tsconfigFile, ts.sys.readFile);
  if (readResult.error || !readResult.config?.compilerOptions?.paths) return fallback;

  const aliases = [];
  const pathsMap = readResult.config.compilerOptions.paths;
  for (const [pattern, targets] of Object.entries(pathsMap)) {
    if (!Array.isArray(targets) || targets.length === 0) continue;
    const runtimeTargets = targets.filter((t) => typeof t === "string" && !DECLARATION_PATTERN.test(t));
    if (runtimeTargets.length === 0) continue;
    const firstTarget = runtimeTargets[0];
    if (pattern.endsWith("/*") && firstTarget.endsWith("/*")) {
      aliases.push({
        prefix: pattern.slice(0, -1),
        targetDir: path.resolve(root, firstTarget.slice(0, -2)),
      });
    } else if (!pattern.includes("*")) {
      aliases.push({
        exact: pattern,
        targetFile: path.resolve(root, firstTarget),
      });
    }
  }
  return aliases.length > 0 ? aliases : fallback;
}

function createFastModuleResolver(root) {
  const realRoot = fs.realpathSync(root);
  const aliases = loadPathAliases(realRoot);
  const statCache = new Map();

  const isFile = (absPath) => {
    const cached = statCache.get(absPath);
    if (cached !== undefined) return cached;
    let ok;
    try {
      ok = fs.statSync(absPath).isFile();
    } catch {
      ok = false;
    }
    statCache.set(absPath, ok);
    return ok;
  };

  const resolveCandidateBase = (absBase) => {
    if (isFile(absBase)) {
      return absBase;
    }
    const ext = path.extname(absBase).toLowerCase();
    // ESM `.js` -> `.ts`/`.tsx` 매핑 지원
    if (ext === ".js" || ext === ".mjs") {
      const stem = absBase.slice(0, -ext.length);
      for (const candidateExt of [".ts", ".tsx", ".mts", ".js", ".mjs"]) {
        const candidate = `${stem}${candidateExt}`;
        if (isFile(candidate)) return candidate;
      }
    }
    for (const candidateExt of CODE_EXTENSIONS) {
      const direct = `${absBase}${candidateExt}`;
      if (isFile(direct)) return direct;
    }
    for (const candidateExt of CODE_EXTENSIONS) {
      const indexFile = path.join(absBase, `index${candidateExt}`);
      if (isFile(indexFile)) return indexFile;
    }
    return null;
  };

  const resolveSpecifier = (specifier, fromFilePosix) => {
    const queryIdx = specifier.indexOf("?");
    const base = queryIdx >= 0 ? specifier.slice(0, queryIdx) : specifier;
    const query = queryIdx >= 0 ? specifier.slice(queryIdx + 1) : "";

    if (!base || base.startsWith("node:") || base.startsWith("virtual:") || base.startsWith("data:")) {
      return null;
    }
    if (/(?:^|&)(?:url|raw)(?:&|$)/u.test(query)) return null;
    const baseExt = path.extname(base).toLowerCase();
    if (ASSET_EXTENSION_SET.has(baseExt)) return null;

    let absBase = null;
    if (base.startsWith(".")) {
      absBase = path.resolve(path.dirname(path.join(realRoot, fromFilePosix)), base);
    } else {
      for (const alias of aliases) {
        if (alias.exact && base === alias.exact) {
          absBase = alias.targetFile;
          break;
        }
        if (alias.prefix && base.startsWith(alias.prefix)) {
          absBase = path.resolve(alias.targetDir, base.slice(alias.prefix.length));
          break;
        }
      }
    }

    if (absBase === null) return null;
    const resolvedAbs = resolveCandidateBase(absBase);
    if (resolvedAbs === null) return null;

    const rel = toPosix(path.relative(realRoot, resolvedAbs));
    if (rel.startsWith("../") || path.isAbsolute(rel)) return null;
    if (DECLARATION_PATTERN.test(rel)) return null;
    if (rel.split("/").includes("node_modules")) return null;
    if (!CODE_EXTENSION_SET.has(path.extname(rel).toLowerCase())) return null;
    return rel;
  };

  return { realRoot, resolveSpecifier };
}

function listWaveDirectories(realRoot, wavesDirPosix) {
  const absDir = path.join(realRoot, wavesDirPosix);
  const names = fs.existsSync(absDir)
    ? fs.readdirSync(absDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    : [];
  if (names.length === 0) {
    throw new Error(`묶음 폴더를 하나도 찾지 못했어요: ${wavesDirPosix} (폴더를 옮겼다면 DEFAULT_WAVES_DIR 나 --waves-dir 를 고치세요)`);
  }
  return names.sort(compareText);
}

function reconstructShortestPath(parentMap, targetFile) {
  if (!parentMap.has(targetFile)) return [];
  const chain = [];
  for (let current = targetFile; current !== null; current = parentMap.get(current) ?? null) {
    chain.push(current);
  }
  return chain.reverse();
}

/**
 * 실제 엔트리포인트로부터 전체 도달 그래프 및 Hub 제외 도달 그래프를 구축해
 * 모든 묶음 폴더를 Tier A / Tier B / Tier C로 분류한다.
 */
export function auditWaveLiveWiring(rawOptions = {}) {
  const startedMs = performance.now();
  const root = path.resolve(rawOptions.root ?? DEFAULT_ROOT);
  const entry = toPosix(rawOptions.entry ?? DEFAULT_ENTRY).replace(/^\.\//u, "");
  const hubDir = toPosix(rawOptions.hubDir ?? DEFAULT_HUB_DIR).replace(/^\.\//u, "").replace(/\/+$/u, "");
  const wavesDir = toPosix(rawOptions.wavesDir ?? DEFAULT_WAVES_DIR).replace(/^\.\//u, "").replace(/\/+$/u, "");

  const { realRoot, resolveSpecifier } = createFastModuleResolver(root);
  const absEntry = path.join(realRoot, entry);
  if (!fs.existsSync(absEntry)) {
    throw new Error(`엔트리포인트 파일을 찾을 수 없어요: ${entry} (--root 또는 --entry 경로를 확인하세요)`);
  }
  if (!fs.existsSync(path.join(realRoot, hubDir))) {
    throw new Error(`허브 폴더를 찾을 수 없어요: ${hubDir} (폴더를 옮겼다면 DEFAULT_HUB_DIR 나 --hub-dir 를 고치세요)`);
  }
  const waveDirs = listWaveDirectories(realRoot, wavesDir);

  const edgeCache = new Map();
  let totalTypeOnlySkipped = 0;

  const getModuleEdges = (filePosix) => {
    const cached = edgeCache.get(filePosix);
    if (cached !== undefined) return cached;
    const text = fs.readFileSync(path.join(realRoot, filePosix), "utf8");
    const { specifiers, typeOnlySkippedCount } = extractModuleImportSpecifiers(text, filePosix);
    totalTypeOnlySkipped += typeOnlySkippedCount;
    const resolved = [];
    const seen = new Set();
    for (const specifier of specifiers) {
      const target = resolveSpecifier(specifier, filePosix);
      if (target !== null && !seen.has(target)) {
        seen.add(target);
        resolved.push(target);
      }
    }
    resolved.sort(compareText);
    edgeCache.set(filePosix, resolved);
    return resolved;
  };

  const runBfs = (excludeHub) => {
    const parent = new Map([[entry, null]]);
    const queue = [entry];
    const importersOf = new Map();

    for (let i = 0; i < queue.length; i += 1) {
      const current = queue[i];
      if (excludeHub && isUnderDir(current, hubDir)) continue;
      const targets = getModuleEdges(current);
      for (const target of targets) {
        if (excludeHub && isUnderDir(target, hubDir)) continue;
        let list = importersOf.get(target);
        if (list === undefined) {
          list = [];
          importersOf.set(target, list);
        }
        list.push(current);
        if (!parent.has(target)) {
          parent.set(target, current);
          queue.push(target);
        }
      }
    }
    return { parent, visitedCount: queue.length, importersOf };
  };

  const fullGraph = runBfs(false);
  const nonHubGraph = runBfs(true);

  const wavesPrefix = `${wavesDir}/`;
  const waveResults = [];
  const tierAWaves = [];
  const tierBWaves = [];
  const tierCWaves = [];

  for (const waveDir of waveDirs) {
    const dirRel = `${wavesPrefix}${waveDir}`;
    const fullReachedFiles = [];
    const nonHubReachedFiles = [];

    for (const visitedFile of fullGraph.parent.keys()) {
      if (isUnderDir(visitedFile, dirRel) && !TEST_FILE_PATTERN.test(visitedFile)) {
        fullReachedFiles.push(visitedFile);
      }
    }
    for (const visitedFile of nonHubGraph.parent.keys()) {
      if (isUnderDir(visitedFile, dirRel) && !TEST_FILE_PATTERN.test(visitedFile)) {
        nonHubReachedFiles.push(visitedFile);
      }
    }

    fullReachedFiles.sort(compareText);
    nonHubReachedFiles.sort(compareText);

    let tier;
    let shortestPath = [];
    let directImporters = [];

    if (nonHubReachedFiles.length > 0) {
      tier = "A";
      tierAWaves.push(waveDir);
      const best = nonHubReachedFiles
        .map((f) => reconstructShortestPath(nonHubGraph.parent, f))
        .sort((a, b) => a.length - b.length || compareText(a.join(">"), b.join(">")))[0] ?? [];
      shortestPath = best;
      const importerSet = new Set();
      for (const file of nonHubReachedFiles) {
        for (const imp of nonHubGraph.importersOf.get(file) ?? []) {
          if (!isUnderDir(imp, dirRel)) importerSet.add(imp);
        }
      }
      directImporters = [...importerSet].sort(compareText);
    } else if (fullReachedFiles.length > 0) {
      tier = "B";
      tierBWaves.push(waveDir);
      const best = fullReachedFiles
        .map((f) => reconstructShortestPath(fullGraph.parent, f))
        .sort((a, b) => a.length - b.length || compareText(a.join(">"), b.join(">")))[0] ?? [];
      shortestPath = best;
      const importerSet = new Set();
      for (const file of fullReachedFiles) {
        for (const imp of fullGraph.importersOf.get(file) ?? []) {
          if (!isUnderDir(imp, dirRel)) importerSet.add(imp);
        }
      }
      directImporters = [...importerSet].sort(compareText);
    } else {
      tier = "C";
      tierCWaves.push(waveDir);
    }

    waveResults.push({
      waveDir,
      // 이전 JSON 소비자와의 호환성: 새 묶음 이름에는 번호가 없다.
      waveNumber: null,
      tier,
      reachedModuleCount: tier === "A" ? nonHubReachedFiles.length : fullReachedFiles.length,
      directImporters,
      shortestPath,
    });
  }

  const elapsedMs = Math.round(performance.now() - startedMs);

  return {
    schema: "toonstudio.wave-live-wiring-audit.v1",
    entry,
    hubDir,
    wavesDir,
    elapsedMs,
    graphStats: {
      fullReachableModules: fullGraph.visitedCount,
      nonHubReachableModules: nonHubGraph.visitedCount,
      typeOnlyImportsSkipped: totalTypeOnlySkipped,
    },
    summary: {
      totalWaves: waveDirs.length,
      tierA: tierAWaves.length,
      tierB: tierBWaves.length,
      tierC: tierCWaves.length,
    },
    tiers: {
      tierA: tierAWaves,
      tierB: tierBWaves,
      tierC: tierCWaves,
    },
    waves: waveResults,
  };
}

function formatHumanReport(report, options) {
  const { summary, graphStats } = report;
  const lines = [
    `WASM 묶음 실연결 감사 완료 (${String(report.elapsedMs)}ms)`,
    `  엔트리: ${report.entry} (전체 도달 ${String(graphStats.fullReachableModules)}모듈 · 허브 제외 ${String(graphStats.nonHubReachableModules)}모듈)`,
    `  분류 합계 (${String(summary.totalWaves)}개 묶음): Tier A(실전 직접 연결) ${String(summary.tierA)}개 · Tier B(허브 경유) ${String(summary.tierB)}개 · Tier C(미연결) ${String(summary.tierC)}개`,
  ];

  if (report.tiers.tierA.length > 0) {
    lines.push("", `Tier A 직접 실연결 (${String(report.tiers.tierA.length)}개):`);
    for (const item of report.waves.filter((w) => w.tier === "A")) {
      lines.push(`  - ${item.waveDir} (호출자: ${item.directImporters.slice(0, 3).join(", ")})`);
    }
  }

  if (options.verbose && report.tiers.tierB.length > 0) {
    lines.push("", `Tier B 허브 경유 (${String(report.tiers.tierB.length)}개):`);
    for (const name of report.tiers.tierB) lines.push(`  - ${name}`);
  }
  if (options.verbose && report.tiers.tierC.length > 0) {
    lines.push("", `Tier C 미연결 (${String(report.tiers.tierC.length)}개):`);
    for (const name of report.tiers.tierC) lines.push(`  - ${name}`);
  }

  return lines.join("\n");
}

export function main(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  try {
    const options = parseArguments(argv);
    if (options.help) {
      log(USAGE);
      return 0;
    }

    const report = auditWaveLiveWiring(options);
    const gatePassed = options.minTierA === null || report.summary.tierA >= options.minTierA;
    const outputPayload = {
      ...report,
      gate: {
        minTierA: options.minTierA,
        passed: gatePassed,
      },
    };

    if (options.json) {
      log(JSON.stringify(outputPayload, null, 2));
    } else {
      log(formatHumanReport(report, options));
    }

    if (!gatePassed) {
      error(
        `회귀 게이트 실패: Tier A 실연결 묶음 수(${String(report.summary.tierA)})가 ` +
          `최소 기준(--min-tier-a ${String(options.minTierA)})보다 적어요. ` +
          `상세 확인: node scripts/audit-wasm64-live-wiring.mjs --verbose`,
      );
      return 1;
    }

    return 0;
  } catch (caught) {
    if (caught instanceof UsageError) {
      error(`${caught.message}\n${USAGE}`);
    } else {
      error(caught instanceof Error ? caught.message : String(caught));
    }
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
