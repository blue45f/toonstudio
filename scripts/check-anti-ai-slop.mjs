#!/usr/bin/env node
/**
 * 탈-AI(Anti-AI-Slop) 디자인·카피 래칫 게이트.
 *
 * `apps/web/src/**\/*.{ts,tsx,css}`(테스트·생성물·선언·픽스처 제외)에서
 * 7가지 AI-슬롭 징후 출현 수를 결정론적으로 집계하고,
 * `config/anti-ai-slop-ratchet.json` 의 카테고리별 상한을 넘으면 실패(exit 1)한다.
 *
 *   node scripts/check-anti-ai-slop.mjs                  검사(기본)
 *   node scripts/check-anti-ai-slop.mjs --json           기계 판독 JSON 출력
 *   node scripts/check-anti-ai-slop.mjs --tighten        줄어든 카테고리 상한만 기준선에 잠금
 *   node scripts/check-anti-ai-slop.mjs --init-baseline  기준선 파일이 없을 때 최초 생성
 *   옵션: --dry-run, --root <dir>, --baseline <path>
 *
 * 종료 코드: 0 통과 / 1 래칫 상한 초과 또는 갱신 거부 / 2 사용법·기준선·환경 오류.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BASELINE = "config/anti-ai-slop-ratchet.json";
const TARGET_ROOT_PREFIX = "apps/web/src";
const TOP_FILES_LIMIT = 5;

export const BASELINE_SCHEMA = "toonstudio.anti-ai-slop-ratchet/1";
export const BASELINE_NOTE =
  "scripts/check-anti-ai-slop.mjs 의 탈-AI 래칫 기준선이다. counts 는 apps/web/src 비테스트 소스(.ts/.tsx/.css)의 "
  + "카테고리별 최대 허용 건수(상한)이며 손으로 올리지 않는다. 개선 후 `node scripts/check-anti-ai-slop.mjs --tighten` 으로 줄어든 값만 잠근다.";

export const ANTI_AI_SLOP_RULES = Object.freeze([
  Object.freeze({ id: "sparklesIconOrEmoji", label: "Sparkles 아이콘·이모지", pattern: /\bSparkles\b|✨/gu }),
  Object.freeze({ id: "bgClipTextGradient", label: "그라디언트 텍스트 클립", pattern: /bg-clip-text|text-transparent/gu }),
  Object.freeze({ id: "transitionAll", label: "전역 transition-all", pattern: /transition-all/gu }),
  Object.freeze({
    id: "aiHypeKorean",
    label: "AI 과장·번역투 한국어",
    pattern: /극대화|압도적|혁신적|원활한 워크플로우|가능하게 합니다|경험을 제공합니다|워크플로우를 보장|차세대|초격차|독보적|패러다임/gu,
  }),
  Object.freeze({ id: "decorativePulsePing", label: "장식용 pulse·ping·bounce", pattern: /animate-pulse|animate-ping|animate-bounce/gu }),
  Object.freeze({ id: "trackingWidestKicker", label: "과도한 자간 키커", pattern: /tracking-\[0\.[123]|tracking-widest/gu }),
  Object.freeze({ id: "backdropBlurGlass", label: "글래스모피즘 backdrop-blur", pattern: /backdrop-blur/gu }),
]);

const TARGET_EXTENSION = /\.(?:ts|tsx|css)$/u;
const EXCLUDED_FILE_PATTERNS = Object.freeze([
  /\.(?:test|spec)\.[cm]?[jt]sx?$/u,
  /\.stories\.[cm]?[jt]sx?$/u,
  /\.generated\.[cm]?[jt]sx?$/u,
  /\.d\.ts$/u,
]);
const EXCLUDED_DIRS = Object.freeze(new Set([
  "node_modules", ".git", "generated", "vendor", "vendored", "third_party", "third-party",
  "fixtures", "__fixtures__", "__tests__", "__mocks__",
]));

const USAGE = [
  "사용법: node scripts/check-anti-ai-slop.mjs [--tighten | --init-baseline]",
  "        [--dry-run] [--json] [--root <dir>] [--baseline <path>]",
].join("\n");

export class UsageError extends Error {}
export class BaselineError extends Error {}
export class RefusedError extends Error {}

const compareLex = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const toPosix = (relativePath) => relativePath.split(path.sep).join("/");

/** 저장소 상대 POSIX 경로가 탈-AI 스캔 대상인지 판정한다. */
export function isTargetSourceFile(file) {
  const normalized = toPosix(file).replace(/^\.\//u, "");
  if (!normalized.startsWith(`${TARGET_ROOT_PREFIX}/`)) return false;
  if (!TARGET_EXTENSION.test(normalized)) return false;
  if (EXCLUDED_FILE_PATTERNS.some((pattern) => pattern.test(normalized))) return false;
  return !normalized.split("/").slice(0, -1).some((segment) => EXCLUDED_DIRS.has(segment));
}

/** `apps/web/src` 아래 대상 소스를 결정론적 정렬 순서로 수집한다. */
export function listTargetFiles(root) {
  const scanRoot = path.join(root, TARGET_ROOT_PREFIX);
  if (!fs.existsSync(scanRoot)) return [];
  const collected = [];
  const walk = (directory) => {
    const entries = fs.readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => compareLex(left.name, right.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name)) walk(path.join(directory, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      const relative = toPosix(path.relative(root, path.join(directory, entry.name)));
      if (isTargetSourceFile(relative)) collected.push(relative);
    }
  };
  walk(scanRoot);
  return collected.sort(compareLex);
}

/** 단일 소스 텍스트에서 7개 카테고리의 매치 건수를 집계한다. */
export function countSlopInText(text) {
  const result = {};
  for (const rule of ANTI_AI_SLOP_RULES) {
    const matches = text.match(rule.pattern);
    result[rule.id] = matches ? matches.length : 0;
  }
  return result;
}

/** 대상 파일 전체를 스캔해 카테고리별 합계·파일 수·상위 파일을 반환한다. */
export function scanAntiAiSlop(root, files = listTargetFiles(root)) {
  const counts = Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, 0]));
  const matchedFiles = Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, 0]));
  const perRuleFiles = Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, []]));

  let scannedFiles = 0;
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(path.join(root, file), "utf8");
    } catch (caught) {
      if (caught && (caught.code === "ENOENT" || caught.code === "EISDIR")) continue;
      throw caught;
    }
    scannedFiles += 1;
    const hitCounts = countSlopInText(text);
    for (const rule of ANTI_AI_SLOP_RULES) {
      const count = hitCounts[rule.id];
      if (count > 0) {
        counts[rule.id] += count;
        matchedFiles[rule.id] += 1;
        perRuleFiles[rule.id].push({ file, count });
      }
    }
  }

  const topFiles = {};
  for (const rule of ANTI_AI_SLOP_RULES) {
    topFiles[rule.id] = perRuleFiles[rule.id]
      .sort((left, right) => right.count - left.count || compareLex(left.file, right.file))
      .slice(0, TOP_FILES_LIMIT);
  }
  return { scannedFiles, counts, matchedFiles, topFiles };
}

/** 기준선 JSON 형식을 검증한다. */
export function validateBaseline(raw) {
  const fail = (message) => { throw new BaselineError(`탈-AI 래칫 기준선 형식 오류: ${message}`); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("객체가 아닙니다");
  if (raw.schema !== BASELINE_SCHEMA) fail(`schema 는 ${BASELINE_SCHEMA} 이어야 합니다(현재 ${JSON.stringify(raw.schema)})`);
  if (!raw.counts || typeof raw.counts !== "object" || Array.isArray(raw.counts)) fail("counts 는 { 카테고리: 상한 정수 } 객체여야 합니다");
  for (const rule of ANTI_AI_SLOP_RULES) {
    const value = raw.counts[rule.id];
    if (!Number.isInteger(value) || value < 0) fail(`counts.${rule.id} 는 0 이상의 정수여야 합니다(현재 ${JSON.stringify(value)})`);
  }
  const allowedIds = new Set(ANTI_AI_SLOP_RULES.map((rule) => rule.id));
  for (const key of Object.keys(raw.counts)) {
    if (!allowedIds.has(key)) fail(`알 수 없는 카테고리 키: ${key}`);
  }
  return raw;
}

/** 스캔 결과와 기준선 상한을 대조한다. */
export function evaluateAntiAiSlop({ scan, baseline }) {
  const violations = [];
  const improvements = [];
  const categories = [];
  let totalMatches = 0;
  let totalCeiling = 0;

  for (const rule of ANTI_AI_SLOP_RULES) {
    const count = scan.counts[rule.id] ?? 0;
    const ceiling = baseline.counts[rule.id];
    const delta = count - ceiling;
    const matchedFiles = scan.matchedFiles[rule.id] ?? 0;
    const topFiles = scan.topFiles[rule.id] ?? [];
    totalMatches += count;
    totalCeiling += ceiling;

    const status = delta > 0 ? "exceeded" : delta < 0 ? "improved" : "pass";
    categories.push({ rule: rule.id, label: rule.label, count, ceiling, delta, matchedFiles, status, topFiles });
    if (delta > 0) violations.push({ rule: rule.id, label: rule.label, count, ceiling, delta, topFiles });
    else if (delta < 0) improvements.push({ rule: rule.id, label: rule.label, count, ceiling, delta });
  }

  return {
    violations,
    improvements,
    categories,
    summary: {
      scannedFiles: scan.scannedFiles,
      totalMatches,
      totalCeiling,
      totalDelta: totalMatches - totalCeiling,
      exceededCount: violations.length,
      improvedCount: improvements.length,
    },
  };
}

function buildBaselineObject(counts, now = new Date()) {
  return {
    schema: BASELINE_SCHEMA,
    note: BASELINE_NOTE,
    scope: `${TARGET_ROOT_PREFIX}/**/*.{ts,tsx,css} (non-test)`,
    updatedAt: now.toISOString().slice(0, 10),
    counts,
  };
}

/** 줄어든 카테고리만 기준선 상한을 낮춘다(증가 항목은 기존 상한 유지). */
export function tightenBaseline({ baseline, scan, now = new Date() }) {
  const nextCounts = {};
  const lowered = [];
  for (const rule of ANTI_AI_SLOP_RULES) {
    const current = scan.counts[rule.id] ?? 0;
    const recorded = baseline.counts[rule.id];
    if (current < recorded) {
      nextCounts[rule.id] = current;
      lowered.push({ rule: rule.id, label: rule.label, from: recorded, to: current, saved: recorded - current });
    } else {
      nextCounts[rule.id] = recorded;
    }
  }
  return { baseline: buildBaselineObject(nextCounts, now), lowered };
}

export function createInitialBaseline({ scan, now = new Date() }) {
  const counts = Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, scan.counts[rule.id] ?? 0]));
  return buildBaselineObject(counts, now);
}

export function parseArguments(argv) {
  const options = {
    tighten: false, initBaseline: false, dryRun: false, json: false, help: false,
    root: DEFAULT_ROOT, baseline: DEFAULT_BASELINE,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const takeValue = () => {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) throw new UsageError(`${argument} 에는 값이 필요합니다.`);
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
  if (options.tighten && options.initBaseline) throw new UsageError("--tighten 과 --init-baseline 은 함께 쓸 수 없습니다.");
  if (options.dryRun && !options.tighten && !options.initBaseline) throw new UsageError("--dry-run 은 --tighten 또는 --init-baseline 과 함께만 쓸 수 있습니다.");
  return options;
}

function readBaseline(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return validateBaseline(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (caught) {
    if (caught instanceof BaselineError) throw caught;
    throw new BaselineError(`기준선을 읽을 수 없습니다(${file}): ${caught.message}`);
  }
}

function writeBaseline(file, baseline) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
}

function formatTextReport(evaluation, elapsedMs, relativeBaseline, lowered = null, dryRun = false) {
  const failed = evaluation.violations.length > 0;
  const lines = [];
  if (lowered) {
    const modeNote = dryRun ? "(dry-run: 파일은 쓰지 않았습니다)" : "";
    lines.push(`기준선 잠금${modeNote}: ${relativeBaseline} · 낮춘 카테고리 ${lowered.length}개`);
    for (const item of lowered) lines.push(`  ↓ ${item.rule} (${item.label}): ${item.from} → ${item.to} (-${item.saved})`);
    lines.push("");
  }
  lines.push(
    `탈-AI 래칫 ${failed ? "실패" : "통과"} (대상 ${evaluation.summary.scannedFiles.toLocaleString("en-US")}개 · `
      + `총 ${evaluation.summary.totalMatches.toLocaleString("en-US")}/${evaluation.summary.totalCeiling.toLocaleString("en-US")}건 · ${elapsedMs}ms)`,
  );
  for (const item of evaluation.categories) {
    const sign = item.delta > 0 ? `+${item.delta}` : String(item.delta);
    const mark = item.status === "exceeded" ? "✗" : item.status === "improved" ? "↓" : "✓";
    lines.push(`  ${mark} ${item.rule.padEnd(22)} ${String(item.count).padStart(4)} / ${String(item.ceiling).padStart(4)} (${sign}, ${item.matchedFiles} files) — ${item.label}`);
  }
  if (failed) {
    lines.push("", `위반 ${evaluation.violations.length}개 카테고리:`);
    for (const violation of evaluation.violations) {
      lines.push(`  - ${violation.rule}: ${violation.count}건 > 상한 ${violation.ceiling}건 (+${violation.delta})`);
      for (const top of violation.topFiles) lines.push(`      ${top.count}건  ${top.file}`);
    }
    lines.push("", "고치는 방법: AI-슬롭 표현(장식용 Sparkles, transition-all, 그라디언트 텍스트, 과장 카피 등)을 제거해 상한 이하로 맞추세요.");
  } else if (evaluation.improvements.length > 0) {
    lines.push("", `개선됨: ${evaluation.improvements.length}개 카테고리가 기준선보다 줄었습니다. \`node scripts/check-anti-ai-slop.mjs --tighten\` 으로 새 상한을 잠글 수 있습니다.`);
  }
  return lines.join("\n");
}

function run(options, log) {
  const started = performance.now();
  const baselinePath = path.resolve(options.root, options.baseline);
  const relativeBaseline = toPosix(path.relative(options.root, baselinePath) || options.baseline);
  const scan = scanAntiAiSlop(options.root);
  let baseline = readBaseline(baselinePath);
  let lowered = null;

  if (options.initBaseline) {
    if (baseline) throw new RefusedError(`기준선이 이미 존재합니다(${relativeBaseline}). 상한을 낮추려면 --tighten 을 사용하세요.`);
    baseline = createInitialBaseline({ scan });
    if (!options.dryRun) writeBaseline(baselinePath, baseline);
  } else if (options.tighten) {
    if (!baseline) throw new BaselineError(`기준선이 없습니다: ${relativeBaseline}\n  최초 생성: node scripts/check-anti-ai-slop.mjs --init-baseline`);
    const tightened = tightenBaseline({ baseline, scan });
    baseline = tightened.baseline;
    lowered = tightened.lowered;
    if (!options.dryRun) writeBaseline(baselinePath, baseline);
  }

  if (!baseline) throw new BaselineError(`기준선이 없습니다: ${relativeBaseline}\n  최초 생성: node scripts/check-anti-ai-slop.mjs --init-baseline`);

  const evaluation = evaluateAntiAiSlop({ scan, baseline });
  const elapsedMs = Math.round(performance.now() - started);
  const failed = evaluation.violations.length > 0;

  if (options.json) {
    log(JSON.stringify({
      ok: !failed, elapsedMs, baselinePath: relativeBaseline, scannedFiles: scan.scannedFiles,
      counts: scan.counts, ceilings: baseline.counts, lowered: lowered ?? [], ...evaluation,
    }, null, 2));
    return failed ? 1 : 0;
  }
  log(formatTextReport(evaluation, elapsedMs, relativeBaseline, lowered, options.dryRun));
  return failed ? 1 : 0;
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
