#!/usr/bin/env node
/**
 * 바이너리 유래 코드 격리 래칫(G07) — SHAPER 바이너리 분석·REA 원장에서 나왔다고 밝힌 코드에 기대는 제품 코드와
 * 그런 표기가 더 늘지 않게 막는다. 지금 있는 것은 기준선에 두고, 새로 생긴 것만 실패시킨다.
 *
 *   node scripts/check-derived-code-isolation.mjs                  검사(기본, 읽기 전용)
 *   node scripts/check-derived-code-isolation.mjs --tighten        정리된 만큼만 기준선을 낮춘다
 *   node scripts/check-derived-code-isolation.mjs --init-baseline  기준선이 작업 트리와 Git 이력에 없을 때 한 번만 만든다
 *   옵션: --dry-run(--tighten · --init-baseline 과 함께), --json, --root <dir>, --baseline <path>, --help
 *
 * 검사 항목: 금지 export 가져오기(derived-import), 바이너리 토큰(binary-token), SHAPER 분석 표기(analysis-marker),
 * SHAPER 상표 문구(brand-text). 금지 목록과 규칙은 scripts/lib/derived-code-isolation-policy.mjs 에 있다.
 * 종료 코드: 0 통과 / 1 새 위반 또는 기준선 증가 거부 / 2 사용법·기준선·환경 오류.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DERIVED_MODULES, RULE_GUIDES, RULE_LABELS } from "./lib/derived-code-isolation-policy.mjs";
import {
  BaselineError, DEFAULT_BASELINE, POLICY_REF, RefusedError, UsageError, buildBaseline, evaluateRatchet, findBaselineGrowth,
  summarizeScan, tightenBaseline, validateBaseline,
} from "./lib/derived-code-isolation-ratchet.mjs";
import { scanRepository } from "./lib/derived-code-isolation-scan.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = "node scripts/check-derived-code-isolation.mjs";
const USAGE = [
  `사용법: ${SCRIPT} [--tighten | --init-baseline] [--dry-run] [--json] [--root <dir>] [--baseline <path>]`,
].join("\n");

export function parseArguments(argv) {
  const options = { mode: "check", dryRun: false, json: false, help: false, root: ROOT, baseline: DEFAULT_BASELINE };
  const setMode = (mode) => {
    if (options.mode !== "check" && options.mode !== mode) throw new UsageError(`--${options.mode} 와 --${mode} 는 함께 쓸 수 없습니다.`);
    options.mode = mode;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const takeValue = () => {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) throw new UsageError(`${argument} 에는 값이 필요합니다.`);
      index += 1;
      return value;
    };
    if (argument === "--tighten") setMode("tighten");
    else if (argument === "--init-baseline") setMode("init-baseline");
    else if (argument === "--dry-run") options.dryRun = true;
    else if (argument === "--json") options.json = true;
    else if (argument === "--root") options.root = path.resolve(takeValue());
    else if (argument === "--baseline") options.baseline = takeValue();
    else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new UsageError(`알 수 없는 인자: ${argument}`);
  }
  if (options.dryRun && options.mode === "check") throw new UsageError("--dry-run 은 --tighten 또는 --init-baseline 과 함께만 쓸 수 있습니다.");
  return options;
}

function runGit(root, args) {
  const result = spawnSync("git", ["-c", "core.quotepath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  return result;
}

const gitSha = (root, ref) => {
  const result = runGit(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return result.status === 0 ? result.stdout.trim() : null;
};

/** merge-base(origin/main|main, HEAD) · origin/main|main · HEAD 에 커밋된 기준선(있는 것만). */
function loadGitReferenceBaselines(root, relativeBaseline) {
  const head = gitSha(root, "HEAD");
  const primary = gitSha(root, "origin/main") ? "origin/main" : gitSha(root, "main") ? "main" : null;
  const candidates = [];
  if (primary && head) {
    const mergeBase = runGit(root, ["merge-base", primary, "HEAD"]);
    if (mergeBase.status === 0) candidates.push({ ref: `merge-base(${primary}, HEAD)`, sha: mergeBase.stdout.trim() });
  }
  if (primary) candidates.push({ ref: primary, sha: gitSha(root, primary) });
  if (head) candidates.push({ ref: "HEAD", sha: head });
  const seen = new Set();
  const references = [];
  for (const { ref, sha } of candidates) {
    if (!sha || seen.has(sha)) continue;
    seen.add(sha);
    const shown = runGit(root, ["show", `${sha}:${relativeBaseline}`]);
    if (shown.status !== 0) continue;
    let parsed;
    try {
      parsed = JSON.parse(shown.stdout);
    } catch (error) {
      throw new BaselineError(`Git 기준선(${ref}:${relativeBaseline})을 JSON 으로 읽을 수 없습니다: ${error.message}`);
    }
    references.push({ ref, baseline: validateBaseline(parsed, `Git 기준선(${ref})`) });
  }
  return references;
}

function assertNotGrown(current, references, relativeBaseline) {
  for (const { ref, baseline } of references) {
    const growth = findBaselineGrowth(current, baseline);
    if (growth.length === 0) continue;
    throw new RefusedError([
      `기준선 증가 거부(${relativeBaseline}): ${ref} 의 기준선보다 ${growth.length}개 항목이 늘었습니다.`,
      ...growth.slice(0, 8).map((item) => `  + ${item}`),
      "기준선은 손으로 늘릴 수 없습니다. 새 가져오기·표기를 없애거나, 정리한 뒤 --tighten 으로만 낮춥니다.",
    ].join("\n"));
  }
}

function readBaselineFile(file) {
  if (!fs.existsSync(file)) return null;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new BaselineError(`기준선 JSON 을 읽을 수 없습니다(${file}): ${error.message}`);
  }
  return validateBaseline(parsed);
}

function writeBaselineFile(file, baseline) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
}

const formatCount = (value) => value.toLocaleString("en-US");

function describeViolation(violation) {
  const label = RULE_LABELS[violation.rule];
  if (violation.rule === "derived-import") {
    const via = violation.via.length > 0 ? ` · 경유 ${violation.via.join(", ")}` : "";
    const names = violation.names.length > 0 ? violation.names.join(", ") : "모듈 전체";
    return `  ✗ [${label}] ${violation.file} → ${violation.module} (${names}${via})`;
  }
  const lines = [...new Set(violation.lines)].slice(0, 12).join(", ");
  return `  ✗ [${label}] ${violation.file}: 기준선 ${violation.baseline} → 현재 ${violation.current} (${lines}행)`;
}

function formatReport({ failed, summary, violations, tightenable, notices, elapsedMs, relativeBaseline }) {
  const head = `바이너리 유래 코드 격리 래칫 ${failed ? "실패" : "통과"} `
    + `(제품 파일 ${formatCount(summary.productFiles)}개 · 금지 모듈 ${DERIVED_MODULES.filter((entry) => entry.state === "live").length}개`
    + `(지운 모듈 ${DERIVED_MODULES.filter((entry) => entry.state === "deleted").length}개 별도) · `
    + `금지 export 가져오기 ${summary.derivedImports} · 바이너리 토큰 ${summary.binaryTokens} · `
    + `분석 표기 ${summary.analysisMarkers} · 상표 문구 ${summary.brandTexts} · ${elapsedMs}ms)`;
  const lines = [head];
  if (failed) {
    lines.push("", `새 위반 ${violations.length}건:`, ...violations.map(describeViolation), "", "조치:");
    for (const rule of new Set(violations.map((violation) => violation.rule))) lines.push(`  - ${RULE_GUIDES[rule]}`);
    lines.push(
      `  - 기준선(${relativeBaseline})은 늘릴 수 없습니다. 정리한 뒤 \`${SCRIPT} --tighten\` 으로만 낮춥니다.`,
      "  - 클린룸 정책만 설명하는 주석은 '클린룸'과 부정 표현(예: 보지 않았다)으로 쓰면 세지 않습니다.",
      `  - 근거: ${POLICY_REF}`,
    );
  } else if (tightenable.length > 0) {
    lines.push(`참고: 기준선보다 줄어든 항목 ${tightenable.length}개 — \`${SCRIPT} --tighten\` 으로 기준선을 낮출 수 있습니다.`);
  }
  for (const notice of notices) lines.push(`참고: ${notice}`);
  return lines.join("\n");
}

export function main(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  try {
    const started = performance.now();
    const options = parseArguments(argv);
    if (options.help) {
      log(USAGE);
      return 0;
    }
    const baselinePath = path.resolve(options.root, options.baseline);
    const relativeBaseline = path.relative(options.root, baselinePath).split(path.sep).join("/") || options.baseline;
    const existing = readBaselineFile(baselinePath);

    if (options.mode === "init-baseline") {
      const inHistory = runGit(options.root, ["rev-list", "--all", "--max-count=1", "--", relativeBaseline]);
      if (existing || (inHistory.status === 0 && inHistory.stdout.trim().length > 0)) {
        throw new RefusedError(`기준선(${relativeBaseline})이 작업 트리 또는 Git 이력에 이미 있습니다. 다시 만들어 늘릴 수 없고 --tighten 만 허용됩니다.`);
      }
      const baseline = buildBaseline(scanRepository({ root: options.root }));
      if (!options.dryRun) writeBaselineFile(baselinePath, baseline);
      const elapsedMs = Math.round(performance.now() - started);
      log(options.json
        ? JSON.stringify({ ok: true, mode: options.mode, dryRun: options.dryRun, elapsedMs, baseline: relativeBaseline, totals: baseline.totals }, null, 2)
        : `격리 래칫 기준선 생성${options.dryRun ? "(dry-run)" : ""}: ${relativeBaseline} ${JSON.stringify(baseline.totals)} · ${elapsedMs}ms`);
      return 0;
    }

    if (!existing) {
      throw new BaselineError(`기준선이 없습니다: ${relativeBaseline}\n  처음 한 번만: ${SCRIPT} --init-baseline`);
    }
    assertNotGrown(existing, loadGitReferenceBaselines(options.root, relativeBaseline), relativeBaseline);
    const scan = scanRepository({ root: options.root });

    if (options.mode === "tighten") {
      const tightened = tightenBaseline(existing, scan);
      if (!options.dryRun) writeBaselineFile(baselinePath, tightened);
      const elapsedMs = Math.round(performance.now() - started);
      log(options.json
        ? JSON.stringify({ ok: true, mode: options.mode, dryRun: options.dryRun, elapsedMs, baseline: relativeBaseline, before: existing.totals, after: tightened.totals }, null, 2)
        : `격리 래칫 기준선 낮춤${options.dryRun ? "(dry-run)" : ""}: ${relativeBaseline} ${JSON.stringify(existing.totals)} → ${JSON.stringify(tightened.totals)} · ${elapsedMs}ms`);
      return 0;
    }

    const { violations, tightenable } = evaluateRatchet(scan, existing);
    const summary = summarizeScan(scan);
    const failed = violations.length > 0;
    const elapsedMs = Math.round(performance.now() - started);
    log(options.json
      ? JSON.stringify({ ok: !failed, mode: options.mode, elapsedMs, policyRef: POLICY_REF, summary, violations, tightenable, notices: scan.notices }, null, 2)
      : formatReport({ failed, summary, violations, tightenable, notices: scan.notices, elapsedMs, relativeBaseline }));
    return failed ? 1 : 0;
  } catch (caught) {
    if (caught instanceof UsageError) {
      error(`${caught.message}\n${USAGE}`);
      return 2;
    }
    error(caught instanceof Error ? caught.message : String(caught));
    return caught instanceof RefusedError ? 1 : 2;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) process.exitCode = main();
