#!/usr/bin/env node
/**
 * 순환 참조 · 와일드카드 배럴(export *) 래칫 가드.
 *
 * 프로덕션 소스에서 타입 전용 import/export를 제외한 런타임 의존 그래프의 SCC(강연결 요소)와
 * `export * from` 와일드카드 배럴 파일을 탐지해 기준선 대비 증가를 차단한다.
 *
 *   node scripts/check-circular-and-barrels.mjs                  검사(기본)
 *   node scripts/check-circular-and-barrels.mjs --tighten        해결된 순환/배럴만 기준선 축소
 *   node scripts/check-circular-and-barrels.mjs --init-baseline  초기 기준선 생성
 *   옵션: --dry-run, --json, --root <dir>, --baseline <path>, --help
 *
 * 종료 코드: 0 통과 / 1 래칫 위반 또는 갱신 거부 / 2 사용법·기준선·환경 오류.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeDependencyGraph, compareLex } from "./lib/dependency-graph-scanner.mjs";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BASELINE = "config/circular-imports-ratchet.json";
const USAGE = [
  "사용법: node scripts/check-circular-and-barrels.mjs [--tighten | --init-baseline]",
  "        [--dry-run] [--json] [--root <dir>] [--baseline <path>]",
].join("\n");

class UsageError extends Error {}
class BaselineError extends Error {}
class RefusedError extends Error {}

export function parseArguments(argv) {
  const options = {
    tighten: false,
    initBaseline: false,
    dryRun: false,
    json: false,
    help: false,
    root: DEFAULT_ROOT,
    baseline: DEFAULT_BASELINE,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const takeValue = () => {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new UsageError(`${argument} 에는 값이 필요합니다.`);
      }
      index += 1;
      return value;
    };
    if (argument === "--tighten") options.tighten = true;
    else if (argument === "--init-baseline") options.initBaseline = true;
    else if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--json") options.json = true;
    else if (argument === "--root") options.root = path.resolve(takeValue());
    else if (argument === "--baseline") options.baseline = takeValue();
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new UsageError(`알 수 없는 인자: ${argument}`);
  }
  if (options.tighten && options.initBaseline) {
    throw new UsageError("--tighten 과 --init-baseline 은 함께 쓸 수 없습니다.");
  }
  if (options.dryRun && !options.tighten && !options.initBaseline) {
    throw new UsageError("--dry-run 은 --tighten 또는 --init-baseline 과 함께만 쓸 수 있습니다.");
  }
  return options;
}

function validateBaseline(raw) {
  if (!raw || typeof raw !== "object" || raw.version !== 1) {
    throw new BaselineError("기준선 스키마(version: 1)가 올바르지 않습니다.");
  }
  if (!Array.isArray(raw.circularSccs) || !raw.circularSccs.every((item) => typeof item === "string")) {
    throw new BaselineError("기준선 circularSccs 배열이 올바르지 않습니다.");
  }
  if (!Array.isArray(raw.wildcardBarrelFiles) || !raw.wildcardBarrelFiles.every((item) => typeof item === "string")) {
    throw new BaselineError("기준선 wildcardBarrelFiles 배열이 올바르지 않습니다.");
  }
  if (!Number.isInteger(raw.maxCircularSccs) || raw.maxCircularSccs < 0) {
    throw new BaselineError("기준선 maxCircularSccs 값이 올바르지 않습니다.");
  }
  if (!Number.isInteger(raw.maxWildcardBarrelFiles) || raw.maxWildcardBarrelFiles < 0) {
    throw new BaselineError("기준선 maxWildcardBarrelFiles 값이 올바르지 않습니다.");
  }
  return {
    version: 1,
    maxCircularSccs: raw.maxCircularSccs,
    circularSccs: [...raw.circularSccs].sort(compareLex),
    maxWildcardBarrelFiles: raw.maxWildcardBarrelFiles,
    wildcardBarrelFiles: [...raw.wildcardBarrelFiles].sort(compareLex),
  };
}

function readBaseline(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return validateBaseline(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (error) {
    if (error instanceof BaselineError) throw error;
    throw new BaselineError(`기준선을 읽을 수 없습니다(${file}): ${error instanceof Error ? error.message : String(error)}`);
  }
}

function writeBaseline(file, baseline) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`);
}

function evaluateRatchet(actual, baseline) {
  const actualSccSet = new Set(actual.circularSccs);
  const baseSccSet = new Set(baseline.circularSccs);
  const actualBarrelSet = new Set(actual.wildcardBarrelFiles);
  const baseBarrelSet = new Set(baseline.wildcardBarrelFiles);

  const newCircularSccs = actual.circularSccs.filter((scc) => !baseSccSet.has(scc));
  const resolvedCircularSccs = baseline.circularSccs.filter((scc) => !actualSccSet.has(scc));
  const newWildcardBarrelFiles = actual.wildcardBarrelFiles.filter((file) => !baseBarrelSet.has(file));
  const resolvedWildcardBarrelFiles = baseline.wildcardBarrelFiles.filter((file) => !actualBarrelSet.has(file));

  const ok = newCircularSccs.length === 0
    && newWildcardBarrelFiles.length === 0
    && actual.circularSccs.length <= baseline.maxCircularSccs
    && actual.wildcardBarrelFiles.length <= baseline.maxWildcardBarrelFiles;

  return {
    ok,
    newCircularSccs,
    resolvedCircularSccs,
    newWildcardBarrelFiles,
    resolvedWildcardBarrelFiles,
  };
}

function formatTextReport({ actual, baseline, evaluation, elapsedMs, relativeBaseline, modeNote }) {
  const lines = [
    `의존 그래프·배럴 래칫 ${evaluation.ok ? "통과" : "실패"} (대상 ${actual.scannedFiles.toLocaleString("en-US")}개 · 런타임 간선 ${actual.runtimeEdgeCount.toLocaleString("en-US")}개 · ${elapsedMs}ms)`,
    `  기준선: ${relativeBaseline} · 순환 SCC ${actual.circularSccs.length}/${baseline.maxCircularSccs} · export * 배럴 ${actual.wildcardBarrelFiles.length}/${baseline.maxWildcardBarrelFiles}`,
  ];
  if (modeNote) lines.push(`  ${modeNote}`);
  if (evaluation.newCircularSccs.length > 0) {
    lines.push("", `신규 런타임 순환 참조 ${evaluation.newCircularSccs.length}건`, ...evaluation.newCircularSccs.slice(0, 20).map((item) => `  + ${item}`));
  }
  if (evaluation.newWildcardBarrelFiles.length > 0) {
    lines.push("", `신규 export * 배럴 ${evaluation.newWildcardBarrelFiles.length}건`, ...evaluation.newWildcardBarrelFiles.slice(0, 20).map((item) => `  + ${item}`));
  }
  if (evaluation.resolvedCircularSccs.length > 0 || evaluation.resolvedWildcardBarrelFiles.length > 0) {
    lines.push(
      "",
      `해결된 부채: 순환 ${evaluation.resolvedCircularSccs.length}건 · export * 배럴 ${evaluation.resolvedWildcardBarrelFiles.length}건 (--tighten 으로 기준선 축소 가능)`,
    );
  }
  return lines.join("\n");
}

function run(options, log) {
  const started = performance.now();
  const baselinePath = path.resolve(options.root, options.baseline);
  const relativeBaseline = path.relative(options.root, baselinePath) || options.baseline;
  const actual = analyzeDependencyGraph(options.root);
  let baseline = readBaseline(baselinePath);
  let modeNote = "";

  if (options.initBaseline) {
    baseline = {
      version: 1,
      maxCircularSccs: actual.circularSccs.length,
      circularSccs: actual.circularSccs,
      maxWildcardBarrelFiles: actual.wildcardBarrelFiles.length,
      wildcardBarrelFiles: actual.wildcardBarrelFiles,
    };
    if (!options.dryRun) writeBaseline(baselinePath, baseline);
    modeNote = `초기 기준선을 ${options.dryRun ? "미리 계산(dry-run)" : "생성"}했습니다.`;
  } else {
    if (!baseline) {
      throw new BaselineError(`기준선이 없습니다: ${relativeBaseline}\n  초기 기록: node scripts/check-circular-and-barrels.mjs --init-baseline`);
    }
    if (options.tighten) {
      const preCheck = evaluateRatchet(actual, baseline);
      if (!preCheck.ok) {
        throw new RefusedError("신규 순환 참조 또는 export * 배럴이 있어 --tighten 으로 기준선을 축소할 수 없습니다.");
      }
      const actualSccSet = new Set(actual.circularSccs);
      const actualBarrelSet = new Set(actual.wildcardBarrelFiles);
      const circularSccs = baseline.circularSccs.filter((scc) => actualSccSet.has(scc));
      const wildcardBarrelFiles = baseline.wildcardBarrelFiles.filter((file) => actualBarrelSet.has(file));
      baseline = {
        version: 1,
        maxCircularSccs: circularSccs.length,
        circularSccs,
        maxWildcardBarrelFiles: wildcardBarrelFiles.length,
        wildcardBarrelFiles,
      };
      if (!options.dryRun) writeBaseline(baselinePath, baseline);
      modeNote = `기준선을 ${options.dryRun ? "축소 미리보기(dry-run)" : "축소"}했습니다.`;
    }
  }

  const evaluation = evaluateRatchet(actual, baseline);
  const elapsedMs = Math.round(performance.now() - started);
  if (options.json) {
    log(JSON.stringify({ elapsedMs, actual, baseline, ...evaluation }, null, 2));
    return evaluation.ok ? 0 : 1;
  }
  log(formatTextReport({ actual, baseline, evaluation, elapsedMs, relativeBaseline, modeNote }));
  return evaluation.ok ? 0 : 1;
}

export function main(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  try {
    const options = parseArguments(argv);
    if (options.help) {
      log(USAGE);
      return 0;
    }
    return run(options, log);
  } catch (caught) {
    if (caught instanceof UsageError) {
      error(`${caught.message}\n${USAGE}`);
      return 2;
    }
    error(caught instanceof Error ? caught.message : String(caught));
    return caught instanceof RefusedError ? 1 : 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
