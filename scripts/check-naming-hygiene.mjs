#!/usr/bin/env node
/**
 * 기능 중심 파일·폴더·브러시 네이밍 래칫 게이트 (무의존성 Node ESM).
 *
 *   node scripts/check-naming-hygiene.mjs --all [--base <ref>]  전체 경로 래칫 및 커밋·스테이징·작업 트리 콘텐츠 검사
 *   node scripts/check-naming-hygiene.mjs --staged              스테이징 변경 파일·추가 줄 초고속 검사
 *   node scripts/check-naming-hygiene.mjs --tighten             정리된 레거시만 기준선에서 하향 잠금
 *   node scripts/check-naming-hygiene.mjs --init-baseline       최초 1회 HEAD 기준 레거시 스냅샷 생성
 *   옵션: --json, --dry-run, --root <dir>, --baseline <path>, --help
 *
 * 종료 코드: 0 통과 / 1 네이밍 위반 또는 래칫 변조·증가 거부 / 2 사용법·기준선·파싱 오류.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALLOW_TEST_MARKER,
  BASELINE_SCHEMA,
  BaselineError,
  DEFAULT_BASELINE,
  POLICY_REF,
  RefusedError,
  UsageError,
  buildBaselineFromFiles,
  checkIntroducedPathHygiene,
  checkLineHygiene,
  checkPathHygiene,
  compareText,
  deriveLegacyDirsFromFiles,
  evaluatePaths,
  isInspectableCodeFile,
  normalizePath,
  parseStagedDiffAdditions,
  parseUnifiedDiff,
  tightenBaseline,
  tokenizeSegment,
  unquoteGitPath,
  validateBaseline,
} from "./lib/naming-hygiene-rules.mjs";

export {
  ALLOW_TEST_MARKER,
  BASELINE_SCHEMA,
  BaselineError,
  DEFAULT_BASELINE,
  POLICY_REF,
  RefusedError,
  UsageError,
  buildBaselineFromFiles,
  checkIntroducedPathHygiene,
  checkLineHygiene,
  checkPathHygiene,
  deriveLegacyDirsFromFiles,
  evaluatePaths,
  parseStagedDiffAdditions,
  parseUnifiedDiff,
  tightenBaseline,
  tokenizeSegment,
  unquoteGitPath,
  validateBaseline,
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = [
  "사용법: node scripts/check-naming-hygiene.mjs [--all [--base <ref>] | --staged | --tighten | --init-baseline]",
  "        [--json] [--dry-run] [--root <dir>] [--baseline <path>]",
].join("\n");

const DIFF_SAFE_GIT_CONFIG = [
  "-c", "core.quotepath=false",
  "-c", "diff.noprefix=false",
  "-c", "diff.mnemonicPrefix=false",
];
const DIFF_SAFE_FLAGS = [
  "--no-color", "--no-ext-diff", "--no-renames", "--text", "--no-textconv",
  "--src-prefix=a/", "--dst-prefix=b/", "--diff-filter=ACMR", "-U0",
];

function runGit(root, args, { allowFailure = false, extraConfig = [] } = {}) {
  const res = spawnSync("git", ["-c", "core.quotepath=false", ...extraConfig, ...args], {
    cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if ((res.status ?? 1) !== 0 && !allowFailure) throw new BaselineError(`git ${args.join(" ")} 실패: ${res.stderr.trim()}`);
  return res;
}

const gitPaths = (root, args) => [...new Set(runGit(root, args).stdout.split("\0").filter(Boolean).map(normalizePath))].sort(compareText);

function resolveGitSha(root, ref) {
  const res = runGit(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { allowFailure: true });
  return (res.status ?? 1) === 0 ? res.stdout.trim() : null;
}

function resolveMergeBase(root, left, right) {
  const res = runGit(root, ["merge-base", left, right], { allowFailure: true });
  return (res.status ?? 1) === 0 ? res.stdout.trim() : null;
}

function hasBaselineInAnyGitRef(root, relBaseline) {
  const res = runGit(root, ["rev-list", "--all", "--max-count=1", "--", relBaseline], { allowFailure: true });
  return (res.status ?? 1) === 0 && res.stdout.trim().length > 0;
}

function loadGitReferenceBaselines(root, relBaseline, baseRef) {
  const candidates = [];
  const headSha = resolveGitSha(root, "HEAD");
  const primaryBase = baseRef
    ?? (resolveGitSha(root, "origin/main") ? "origin/main" : resolveGitSha(root, "main") ? "main" : null);
  if (primaryBase) {
    const baseSha = resolveGitSha(root, primaryBase);
    if (baseSha && headSha) {
      const mb = resolveMergeBase(root, primaryBase, "HEAD");
      if (mb) candidates.push({ ref: `merge-base(${primaryBase}, HEAD)`, sha: mb });
    }
    if (baseSha) candidates.push({ ref: primaryBase, sha: baseSha });
  }
  if (headSha) candidates.push({ ref: "HEAD", sha: headSha });

  const seenShas = new Set();
  const references = [];
  for (const candidate of candidates) {
    if (seenShas.has(candidate.sha)) continue;
    seenShas.add(candidate.sha);
    const shown = runGit(root, ["show", `${candidate.sha}:${relBaseline}`], { allowFailure: true });
    if ((shown.status ?? 1) !== 0) continue;
    try {
      const parsed = validateBaseline(JSON.parse(shown.stdout), { allowLegacySchema1: true, skipRuleRecheck: true });
      references.push({ ref: candidate.ref, sha: candidate.sha, baseline: parsed });
    } catch (err) {
      throw new BaselineError(`Git 기준선(${candidate.ref}:${relBaseline}) 파싱 실패: ${err.message}`);
    }
  }
  return references;
}

export function assertBaselineSubsetOfHistory(currentBaseline, references, relBaseline) {
  for (const { ref, baseline: refBase } of references) {
    const refFileSet = new Set(refBase.legacyFiles.map(normalizePath));
    const refDirSet = new Set((refBase.legacyDirectories ?? deriveLegacyDirsFromFiles(refBase.legacyFiles)).map(normalizePath));
    const addedFiles = currentBaseline.legacyFiles.filter((file) => !refFileSet.has(file));
    const addedDirs = currentBaseline.legacyDirectories.filter((dir) => !refDirSet.has(dir));
    if (addedFiles.length > 0 || addedDirs.length > 0) {
      const preview = [...addedFiles, ...addedDirs].slice(0, 5).join(", ");
      throw new RefusedError(
        `래칫 기준선 변조 감지(${relBaseline}): ${ref} 기준선에 없던 레거시 항목 `
        + `(파일 +${addedFiles.length}, 디렉터리 +${addedDirs.length}: ${preview})이 추가되었습니다. `
        + "기준선은 수동으로 늘릴 수 없으며 정리 후 --tighten 으로만 낮출 수 있습니다.",
      );
    }
  }
}

function listAllPresentFiles(root) {
  const deleted = new Set(gitPaths(root, ["ls-files", "-z", "--deleted"]));
  return gitPaths(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).filter((f) => !deleted.has(f));
}

function listHeadFiles(root) {
  return gitPaths(root, resolveGitSha(root, "HEAD") ? ["ls-tree", "-r", "--name-only", "-z", "HEAD"] : ["ls-files", "-z", "--cached"]);
}

function listIntroducedFiles(root, diffScopeArgs) {
  // rename을 삭제+추가로 읽어 내용이 같은 파일의 이름 변경도 검사한다.
  return gitPaths(root, ["diff", "--no-renames", "--name-only", "--diff-filter=A", "-z", ...diffScopeArgs, "--"]);
}

const DIFF_PATHSPEC_BATCH_SIZE = 200;

function collectDiffContentViolations(root, diffScopeArgs, expectedFiles) {
  const codeFiles = expectedFiles.filter(isInspectableCodeFile);
  if (codeFiles.length === 0) return [];
  const additions = [];
  const seenFiles = new Set();
  for (let offset = 0; offset < codeFiles.length; offset += DIFF_PATHSPEC_BATCH_SIZE) {
    const batch = codeFiles.slice(offset, offset + DIFF_PATHSPEC_BATCH_SIZE);
    const diffArgs = ["diff", ...DIFF_SAFE_FLAGS, ...diffScopeArgs, "--", ...batch];
    const diff = runGit(root, diffArgs, { extraConfig: DIFF_SAFE_GIT_CONFIG }).stdout;
    const parsed = parseUnifiedDiff(diff);
    if (parsed.malformed) {
      throw new BaselineError("git diff 출력 파싱 실패(비정상 헝크 형식) — Fail-Closed 정책으로 검사를 중단합니다.");
    }
    for (const file of parsed.seenFiles) seenFiles.add(file);
    additions.push(...parsed.additions);
  }
  const missing = codeFiles.filter((file) => !seenFiles.has(file));
  if (missing.length > 0) {
    throw new BaselineError(
      `git diff 파싱 대상 불일치(${missing.length}개 누락: ${missing.slice(0, 5).join(", ")}) — Fail-Closed 정책으로 검사를 중단합니다.`,
    );
  }
  return additions.flatMap((add) => checkLineHygiene(add.file, add.line, add.text));
}

function collectUntrackedContentViolations(root) {
  const violations = [];
  for (const file of gitPaths(root, ["ls-files", "-z", "--others", "--exclude-standard"])) {
    if (!isInspectableCodeFile(file)) continue;
    let text;
    try { text = fs.readFileSync(path.join(root, file), "utf8"); } catch { continue; }
    const lines = text.split(/\r?\n/u);
    for (let idx = 0; idx < lines.length; idx += 1) violations.push(...checkLineHygiene(file, idx + 1, lines[idx]));
  }
  return violations;
}

function deduplicateViolations(violations) {
  const seen = new Set();
  const out = [];
  for (const item of violations) {
    const key = `${item.file}:${item.line ?? 0}:${item.rule}:${item.match ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function parseArguments(argv) {
  const opts = { mode: null, base: null, json: false, dryRun: false, help: false, root: ROOT, baseline: DEFAULT_BASELINE };
  const setMode = (next) => {
    if (opts.mode && opts.mode !== next) throw new UsageError(`--${opts.mode} 와 --${next} 는 함께 사용할 수 없습니다.`);
    opts.mode = next;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const take = () => {
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) throw new UsageError(`${arg} 에는 값이 필요합니다.`);
      i += 1;
      return val;
    };
    if (arg === "--all") setMode("all");
    else if (arg === "--staged") setMode("staged");
    else if (arg === "--tighten") setMode("tighten");
    else if (arg === "--init-baseline") setMode("init-baseline");
    else if (arg === "--base") opts.base = take();
    else if (arg.startsWith("--base=")) {
      const val = arg.slice("--base=".length).trim();
      if (!val) throw new UsageError("--base= 에는 git ref 값이 필요합니다.");
      opts.base = val;
    } else if (arg === "--json") opts.json = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--root") opts.root = path.resolve(take());
    else if (arg === "--baseline") opts.baseline = take();
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new UsageError(`알 수 없는 인자: ${arg}`);
  }
  opts.mode ??= "all";
  if (opts.base && opts.mode !== "all") throw new UsageError("--base 는 --all 모드에서만 사용할 수 있습니다.");
  if (opts.dryRun && opts.mode !== "tighten" && opts.mode !== "init-baseline") {
    throw new UsageError("--dry-run 은 --tighten 또는 --init-baseline 과 함께만 사용할 수 있습니다.");
  }
  return opts;
}

function readBaselineIfExists(baselinePath) {
  if (!fs.existsSync(baselinePath)) return null;
  try { return validateBaseline(JSON.parse(fs.readFileSync(baselinePath, "utf8"))); } catch (err) {
    if (err instanceof BaselineError) throw err;
    throw new BaselineError(`기준선 JSON 파싱 실패(${baselinePath}): ${err.message}`);
  }
}

function writeBaselineFile(baselinePath, baseline) {
  fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
  fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
}

function formatTextReport(mode, elapsedMs, evaluation) {
  const failed = evaluation.violations.length > 0;
  const label = mode === "staged" ? "스테이징" : "전체 저장소";
  const lines = [
    `네이밍 위생 래칫 검사 ${failed ? "실패" : "통과"} [${label}] `
    + `(대상 ${evaluation.summary.scannedFiles.toLocaleString("en-US")}개 · `
    + `기준선 레거시 파일 ${evaluation.summary.legacyBaselineFiles.toLocaleString("en-US")}개 / `
    + `디렉터리 ${evaluation.summary.legacyBaselineDirectories.toLocaleString("en-US")}개 · ${elapsedMs}ms)`,
  ];
  if (failed) {
    lines.push("", `차단된 신규 위반 ${evaluation.violations.length}건:`);
    for (const v of evaluation.violations) {
      const target = v.line ? `${v.file}:${v.line}` : v.scope === "directory" ? `${v.segmentPath}/ (${v.file})` : v.file;
      lines.push(`  ✗ [${v.category}/${v.rule}] ${target}`);
      lines.push(`    원인: ${v.reason}`);
      lines.push(`    기능 중심 대체 예시: ${v.example}`);
    }
    lines.push(
      "",
      `기준 정책: ${POLICY_REF}`,
      "조치 방법: 작업 이력·버전·사본 표기·경쟁사 상표 대신 역할·질감·기능 중심 이름으로 변경하세요.",
      `테스트·픽스처 파일의 금지어 검증 줄 예외는 해당 줄 끝에 \`// ${ALLOW_TEST_MARKER}\` 주석을 명시하세요(프로덕션 코드에서는 무효).`,
    );
  } else if (mode === "all" && evaluation.tightenable.length > 0) {
    lines.push(`참고: 기준선 레거시 ${evaluation.tightenable.length}개가 정리되었습니다. \`node scripts/check-naming-hygiene.mjs --tighten\` 으로 기준선을 낮출 수 있습니다.`);
  }
  return lines.join("\n");
}

export function main(argv = process.argv.slice(2), { log = console.log, error = console.error } = {}) {
  try {
    const started = performance.now();
    const opts = parseArguments(argv);
    if (opts.help) { log(USAGE); return 0; }
    const baselinePath = path.resolve(opts.root, opts.baseline);
    const relBaseline = normalizePath(path.relative(opts.root, baselinePath) || opts.baseline);
    const existing = readBaselineIfExists(baselinePath);
    const gitRefs = loadGitReferenceBaselines(opts.root, relBaseline, opts.base);

    if (opts.mode === "init-baseline") {
      if (existing || gitRefs.length > 0 || hasBaselineInAnyGitRef(opts.root, relBaseline)) {
        throw new RefusedError(
          `기존 기준선(${relBaseline})이 작업 트리 또는 Git 이력에 이미 존재합니다. `
          + "기준선을 재초기화해 늘릴 수 없으며 레거시 정리 후 --tighten 만 허용됩니다.",
        );
      }
      const baseline = buildBaselineFromFiles(listHeadFiles(opts.root));
      if (!opts.dryRun) writeBaselineFile(baselinePath, baseline);
      const elapsedMs = Math.round(performance.now() - started);
      log(opts.json
        ? JSON.stringify({ ok: true, mode: opts.mode, dryRun: opts.dryRun, elapsedMs, baseline: relBaseline, totalLegacyFiles: baseline.totalLegacyFiles, totalLegacyDirectories: baseline.totalLegacyDirectories, categoryCounts: baseline.categoryCounts }, null, 2)
        : `네이밍 래칫 최초 기준선 생성${opts.dryRun ? "(dry-run)" : ""}: ${relBaseline} (파일 ${baseline.totalLegacyFiles}개 · 디렉터리 ${baseline.totalLegacyDirectories}개 · ${elapsedMs}ms)`);
      return 0;
    }

    if (opts.mode === "tighten") {
      if (!existing) throw new BaselineError(`기준선이 없습니다: ${relBaseline}\n  먼저 \`node scripts/check-naming-hygiene.mjs --init-baseline\` 을 실행하세요.`);
      assertBaselineSubsetOfHistory(existing, gitRefs, relBaseline);
      const { baseline, dropped } = tightenBaseline({ baseline: existing, currentFiles: listAllPresentFiles(opts.root) });
      if (!opts.dryRun) writeBaselineFile(baselinePath, baseline);
      const elapsedMs = Math.round(performance.now() - started);
      log(opts.json
        ? JSON.stringify({ ok: true, mode: opts.mode, dryRun: opts.dryRun, elapsedMs, baseline: relBaseline, droppedCount: dropped.length, dropped, totalLegacyFiles: baseline.totalLegacyFiles, totalLegacyDirectories: baseline.totalLegacyDirectories, categoryCounts: baseline.categoryCounts }, null, 2)
        : `네이밍 래칫 기준선 하향 갱신${opts.dryRun ? "(dry-run)" : ""}: ${relBaseline} (정리 ${dropped.length}개 · 잔여 파일 ${baseline.totalLegacyFiles}개 · 디렉터리 ${baseline.totalLegacyDirectories}개 · ${elapsedMs}ms)`);
      return 0;
    }

    if (!existing && (opts.mode === "all" || gitRefs.length > 0)) {
      throw new BaselineError(`기준선이 없거나 작업 트리에서 삭제되었습니다: ${relBaseline}`);
    }
    if (existing) assertBaselineSubsetOfHistory(existing, gitRefs, relBaseline);

    const legacySet = new Set((existing?.legacyFiles ?? []).map(normalizePath));
    const legacyDirSet = new Set((existing?.legacyDirectories ?? []).map(normalizePath));
    const isStaged = opts.mode === "staged";
    const stagedFiles = gitPaths(opts.root, ["diff", "--cached", "--no-renames", "--name-only", "--diff-filter=ACMR", "-z", "--"]);
    // 작업 트리에서만 삭제해도 인덱스·커밋에 남은 경로는 실제 커밋/푸시 대상이다.
    const files = isStaged ? stagedFiles : [...listAllPresentFiles(opts.root), ...stagedFiles];
    const introducedFiles = listIntroducedFiles(opts.root, ["--cached"]);

    let contentViolations = collectDiffContentViolations(opts.root, ["--cached"], stagedFiles);
    if (!isStaged) {
      introducedFiles.push(...gitPaths(opts.root, ["ls-files", "-z", "--others", "--exclude-standard"]));
      introducedFiles.push(...listIntroducedFiles(opts.root, []));
      const unstagedFiles = gitPaths(opts.root, ["diff", "--no-renames", "--name-only", "--diff-filter=ACMR", "-z", "--"]);
      contentViolations.push(...collectDiffContentViolations(opts.root, [], unstagedFiles));
      if (opts.base) {
        if (!resolveGitSha(opts.root, opts.base)) throw new BaselineError(`--base ref 를 찾을 수 없습니다: ${opts.base}`);
        const committedFiles = gitPaths(opts.root, ["diff", "--no-renames", "--name-only", "--diff-filter=ACMR", "-z", `${opts.base}...HEAD`, "--"]);
        files.push(...committedFiles);
        introducedFiles.push(...listIntroducedFiles(opts.root, [`${opts.base}...HEAD`]));
        contentViolations = [
          ...collectDiffContentViolations(opts.root, [`${opts.base}...HEAD`], committedFiles),
          ...contentViolations,
        ];
      }
      contentViolations = deduplicateViolations([...contentViolations, ...collectUntrackedContentViolations(opts.root)]);
    }

    const evaluation = evaluatePaths({ files, legacySet, legacyDirSet, introducedFiles, contentViolations, includeTightenable: !isStaged });
    const elapsedMs = Math.round(performance.now() - started);
    const failed = evaluation.violations.length > 0;
    log(opts.json ? JSON.stringify({ ok: !failed, mode: opts.mode, base: opts.base, elapsedMs, policyRef: POLICY_REF, ...evaluation }, null, 2) : formatTextReport(opts.mode, elapsedMs, evaluation));
    return failed ? 1 : 0;
  } catch (caught) {
    if (caught instanceof UsageError) { error(`${caught.message}\n${USAGE}`); return 2; }
    error(caught instanceof Error ? caught.message : String(caught));
    return caught instanceof RefusedError ? 1 : 2;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) process.exitCode = main();
