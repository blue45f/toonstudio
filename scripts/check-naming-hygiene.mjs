#!/usr/bin/env node
/**
 * 기능 중심 파일·폴더·브러시 네이밍 래칫 게이트 (무의존성 Node ESM).
 *
 *   node scripts/check-naming-hygiene.mjs --all            전체 추적·신규 파일 래칫 대조 (기본값)
 *   node scripts/check-naming-hygiene.mjs --staged         스테이징 변경 파일·추가 줄 초고속 검사 (<100ms)
 *   node scripts/check-naming-hygiene.mjs --tighten        정리된 레거시만 기준선에서 하향 잠금
 *   node scripts/check-naming-hygiene.mjs --init-baseline  HEAD 기준 최초 레거시 스냅샷 생성 (1회)
 *   옵션: --json, --dry-run, --root <dir>, --baseline <path>, --help
 *
 * 종료 코드: 0 통과 / 1 네이밍 위반 또는 래칫 증가 거부 / 2 사용법·기준선·환경 오류.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_BASELINE = "config/naming-hygiene-ratchet.json";
export const BASELINE_SCHEMA = "toonstudio.naming-hygiene-ratchet/1";

const BASELINE_NOTE = "scripts/check-naming-hygiene.mjs 의 기능 중심 네이밍 래칫 기준선이다. "
  + "legacyFiles 는 기준선 생성 시점의 기존 레거시 위반 파일 목록이며 절대 늘릴 수 없다. "
  + "레거시 파일을 기능 중심 이름으로 정리한 뒤 `node scripts/check-naming-hygiene.mjs --tighten` 으로만 낮춘다.";
const POLICY_REF = 'AGENTS.md §6 "기능 중심 네이밍 및 다중 AI 규율 강제"';
const USAGE = [
  "사용법: node scripts/check-naming-hygiene.mjs [--all | --staged | --tighten | --init-baseline]",
  "        [--json] [--dry-run] [--root <dir>] [--baseline <path>]",
].join("\n");

const EXEMPT_PREFIXES = Object.freeze([
  "apps/api/src/platform/database/migrations/",
  "apps/api/src/platform/database/migration-archive/",
  "docs/", "apps/web/public/", "data/asset-releases/", ".github/actions/", "node_modules/",
]);
const STANDARD_VERSIONED_SPECS = Object.freeze(new Set([
  "oauth", "http", "webgl", "css", "epub", "html", "fts", "tls", "ssl", "uuid", "ipv", "rfc",
]));
const CODE_CONTENT_EXTENSIONS = Object.freeze(new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".jsx",
  ".json", ".css", ".scss", ".html", ".py", ".rs", ".wgsl", ".yml", ".yaml",
]));

const ALLOW_TEST_MARKER = "naming-hygiene-allow-test";
const FAST_CANDIDATE_PATTERN = /(?:wave|track|phase|sprint|next[-_.]?gen|202[4-9]\d{4}|v[2-9]|nano|나노바나나|shapr|shaper|procreate|clip|csp|photoshop|sketch|z[-_.]?brush|live[-_.]?2d|figma|canva|notion|gather|zep|so[-_.]?work|plotr|creco|tooning|gentoon|mid[-_.]?journey|dall|sora|kling)/iu; // naming-hygiene-allow-test
const DATE_STAMP_PATTERN = /(?:^|[^0-9])202[4-9](?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?=$|[^0-9])/u;
const EXTERNAL_ACTION_VERSION_PATTERN = /@v[2-9](?:$|\/)/iu;
const CONTENT_BRAND_PATTERN = /(?:nano[-_]?banana|나노\s*바나나|3D\s*셰이퍼)/iu; // naming-hygiene-allow-test
const BRUSH_PRESET_PATH_PATTERN = /(?:brush|preset)/iu;
const BRUSH_KEYED_LABEL_PATTERN = /(?:label|name|title|displayName|brushName|presetName|shortLabel|ko|en)["']?\s*[:=]\s*(["'`])([^"'`]+)\1/giu;
const BRUSH_STANDALONE_LABEL_PATTERN = /(["'`])([^"'`]*(?:[가-힣]\s*|[A-Za-z]{2,}\s+)[Vv][1-9](?=["'`\s)\]\-_,.:;!?])[^"'`]*)\1/gu;
const VERSION_TOKEN_IN_LABEL = /(?:^|[\s([\-_가-힣])[Vv][1-9](?=$|[\s)\]\-_,.:;!?])/u;

const BRAND_RULES = Object.freeze([
  { id: "nano-banana", ex: "nanobanana-generator.ts → image-generation-pipeline.ts", match: (t, s) => t.includes("nanobanana") || hasPair(t, "nano", "banana") || s.includes("나노바나나") }, // naming-hygiene-allow-test
  { id: "shaper", ex: "StudioCharacterShaper.tsx → StudioCharacterSculptPanel.tsx", match: (t) => t.some((x) => /^shapr(?:3d)?$|^shaper$/u.test(x)) },
  { id: "procreate", ex: "procreate-streamline.ts → stroke-stabilizer.ts", match: (t) => t.includes("procreate") },
  { id: "clip-studio", ex: "StudioClipStudioPanel.tsx → StudioIllustrationDock.tsx", match: (t) => t.includes("clipstudio") || hasPair(t, "clip", "studio") },
  { id: "csp", ex: "StudioCspBrushPanel.tsx → StudioBrushEnginePanel.tsx", match: (t, _s, all) => t.includes("csp") && !isHttpSecurityCsp(all) },
  { id: "photoshop", ex: "photoshop-layer-styles.ts → layer-effect-styles.ts", match: (t) => t.includes("photoshop") },
  { id: "sketchup", ex: "sketchup-direct-modeling.ts → direct-mesh-modeling.ts", match: (t) => t.includes("sketchup") || hasPair(t, "sketch", "up") },
  { id: "zbrush", ex: "zbrush-sculpt-kernel.ts → voxel-sculpt-kernel.ts", match: (t) => t.includes("zbrush") || hasPair(t, "z", "brush") },
  { id: "live2d", ex: "live2d-rig-engine.ts → mesh-rig-deformer.ts", match: (t) => t.includes("live2d") || hasPair(t, "live", "2d") },
  { id: "figma", ex: "StudioFigmaDesignPanel.tsx → StudioAutoLayoutPanel.tsx", match: (t) => t.includes("figma") },
  { id: "canva", ex: "canva-magic-studio.ts → template-layout-studio.ts", match: (t) => t.includes("canva") },
  { id: "notion", ex: "ProductionNotionWiki.tsx → ProductionLorebookWiki.tsx", match: (t) => t.includes("notion") },
  { id: "gather", ex: "gather-virtual-room.ts → virtual-atelier-room.ts", match: (t) => t.includes("gather") || t.includes("gathertown") },
  { id: "zep", ex: "zep-plaza-stage.ts → shared-plaza-stage.ts", match: (t) => t.includes("zep") },
  { id: "sowork", ex: "sowork-office-desk.ts → team-desk-presence.ts", match: (t) => t.includes("sowork") || hasPair(t, "so", "work") },
  { id: "plotr", ex: "PlotrStoryWorkbench.tsx → StoryBeatWorkbench.tsx", match: (t) => t.includes("plotr") },
  { id: "creco", ex: "StudioCrecoCollabViewer.tsx → StudioReviewCompareViewer.tsx", match: (t) => t.includes("creco") },
  { id: "tooning", ex: "TooningAllInOneSection.tsx → EpisodeQuickStartSection.tsx", match: (t) => t.includes("tooning") },
  { id: "gentoon", ex: "gentoon-cut-generator.ts → episode-cut-generator.ts", match: (t) => t.includes("gentoon") },
  { id: "midjourney", ex: "midjourney-prompt-helper.ts → image-prompt-composer.ts", match: (t) => t.includes("midjourney") || hasPair(t, "mid", "journey") },
  { id: "dall-e", ex: "dalle-image-adapter.ts → raster-synthesis-adapter.ts", match: (t) => t.some((x) => /^dalle[23]?$/u.test(x)) || hasPairMatch(t, "dall", /^e[23]?$/u) },
  { id: "sora", ex: "sora-video-bridge.ts → motion-video-bridge.ts", match: (t) => t.includes("sora") },
  { id: "kling", ex: "kling-motion-driver.ts → video-motion-driver.ts", match: (t) => t.includes("kling") || t.includes("klingai") },
]);

export class UsageError extends Error {}
export class BaselineError extends Error {}
export class RefusedError extends Error {}

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const normalizePath = (value) => value.split(path.sep).join("/").replace(/^\.\//u, "");
const hasPair = (tokens, a, b) => tokens.some((tok, idx) => tok === a && tokens[idx + 1] === b);
const hasPairMatch = (tokens, a, pat) => tokens.some((tok, idx) => tok === a && pat.test(tokens[idx + 1] ?? ""));

function isHttpSecurityCsp(tokens) {
  return hasPair(tokens, "static", "csp") || hasPair(tokens, "http", "csp") || hasPair(tokens, "browser", "csp")
    || hasPair(tokens, "content", "security")
    || tokens.some((tok, idx) => tok === "browser" && tokens[idx + 1] === "png" && tokens[idx + 2] === "csp")
    || hasPairMatch(tokens, "csp", /^(?:headers?|policy|nonce|report|middleware|directives?|meta)$/u);
}

export function tokenizeSegment(segment) {
  const tokens = [];
  for (const part of segment.split(/[^A-Za-z0-9가-힣]+/u)) {
    if (!part) continue;
    const split = part.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2").split(" ");
    for (const item of split) if (item) tokens.push(item.toLowerCase());
  }
  return tokens;
}

export function isExemptPath(filePath) {
  const normalized = normalizePath(filePath);
  if (EXEMPT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  return normalized.startsWith(".github/") && EXTERNAL_ACTION_VERSION_PATTERN.test(normalized);
}

const HISTORY_RULES = Object.freeze([
  { id: "wave", ex: "wave140-tile-budget.ts → tile-streaming-budget.ts", reason: () => "작업 웨이브(wave) 식별자는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^wave(?:\d+[a-z]?)?$/u.test(x)) },
  { id: "track", ex: "track30-deploy-gate.mjs → deploy-lifecycle-gate.mjs", reason: () => "작업 트랙 번호(trackN)는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^track\d+[a-z]?$/u.test(x)) || hasPairMatch(t, "track", /^\d+[a-z]?$/u) },
  { id: "phase", ex: "phase2-balloon-adapter.ts → balloon-text-adapter.ts", reason: () => "작업 단계 번호(phaseN)는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^phase\d+[a-z]?$/u.test(x)) || hasPairMatch(t, "phase", /^\d+[a-z]?$/u) },
  { id: "sprint", ex: "sprint12-canvas-ops.ts → canvas-batch-ops.ts", reason: () => "스프린트(sprint) 이력 명칭은 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^sprint(?:\d+[a-z]?)?$/u.test(x)) },
  { id: "nextgen", ex: "nextgen-brush-preview.tsx → procedural-brush-preview.tsx", reason: () => "세대 표현(nextgen) 대신 구체적 기능명을 사용하세요.", match: (t) => t.includes("nextgen") || hasPair(t, "next", "gen") },
  { id: "date-stamp", ex: "studio-assets-20260913.ts → studio-curated-assets.ts", reason: () => "날짜 스탬프(YYYYMMDD)는 파일·폴더명에 넣을 수 없습니다.", match: (_t, seg) => DATE_STAMP_PATTERN.test(seg) },
]);

export function checkPathHygiene(filePath) {
  const normalized = normalizePath(filePath);
  if (isExemptPath(normalized) || !FAST_CANDIDATE_PATTERN.test(normalized)) return [];
  const segments = normalized.split("/");
  const segmentTokens = segments.map(tokenizeSegment);
  const allTokens = segmentTokens.flat();
  const hits = new Map();
  const add = (category, rule, reason, example) => { if (!hits.has(rule)) hits.set(rule, { file: normalized, category, rule, reason, example }); };
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const tok = segmentTokens[i];
    for (const rule of HISTORY_RULES) if (rule.match(tok, seg)) add("history-version", rule.id, rule.reason(), rule.ex);
    const verIdx = tok.findIndex((x, idx) => /^v[2-9]$/u.test(x) && !STANDARD_VERSIONED_SPECS.has(tok[idx - 1] ?? ""));
    if (verIdx !== -1 && !EXTERNAL_ACTION_VERSION_PATTERN.test(seg)) {
      add("history-version", "version-suffix", `버전 접미사(${tok[verIdx]}) 대신 기능 중심 이름을 사용하세요.`, "brush-engine-v2.ts → brush-pigment-engine.ts");
    }
    for (const rule of BRAND_RULES) {
      if (rule.match(tok, seg, allTokens)) add("competitor-brand", rule.id, `경쟁사·특정 제품 상표 연상 이름(${rule.id})은 파일·폴더명에 사용할 수 없습니다.`, rule.ex);
    }
  }
  return [...hits.values()].sort((a, b) => compareText(a.category, b.category) || compareText(a.rule, b.rule));
}

export function checkLineHygiene(filePath, lineNumber, lineText) {
  const normalized = normalizePath(filePath);
  if (isExemptPath(normalized) || normalized === DEFAULT_BASELINE) return [];
  if (!CODE_CONTENT_EXTENSIONS.has(path.extname(normalized).toLowerCase()) || lineText.includes(ALLOW_TEST_MARKER)) return [];
  const violations = [];
  const brandMatch = CONTENT_BRAND_PATTERN.exec(lineText);
  if (brandMatch) {
    violations.push({
      file: normalized, line: lineNumber, category: "content-hygiene", rule: "content-trademark", match: brandMatch[0],
      reason: `신규·변경 코드 줄에 금지된 상표/제품명("${brandMatch[0]}")이 포함되었습니다.`,
      example: '"3D 셰이퍼" → "3D 캐릭터 스컬프터", "나노바나나" → "이미지 생성 엔진"', // naming-hygiene-allow-test
    });
  }
  if (BRUSH_PRESET_PATH_PATTERN.test(normalized)) {
    let matchedLabel = null;
    for (const m of lineText.matchAll(BRUSH_KEYED_LABEL_PATTERN)) {
      if (!m[2].includes("/") && VERSION_TOKEN_IN_LABEL.test(m[2])) { matchedLabel = m[2]; break; }
    }
    if (!matchedLabel) {
      for (const m of lineText.matchAll(BRUSH_STANDALONE_LABEL_PATTERN)) {
        if (!m[2].includes("/") && !/^[A-Z]\d/u.test(m[2])) { matchedLabel = m[2]; break; }
      }
    }
    if (matchedLabel) {
      violations.push({
        file: normalized, line: lineNumber, category: "content-hygiene", rule: "brush-version-label", match: matchedLabel,
        reason: `브러시·프리셋 표시 이름("${matchedLabel}")에 버전 표기(V1~V9)를 넣을 수 없습니다.`,
        example: '"연필 V5" → "거친 4B 연필", "Ink V2" → "매끄러운 G펜"', // naming-hygiene-allow-test
      });
    }
  }
  return violations;
}

export function parseStagedDiffAdditions(diffText) {
  const additions = [];
  let currentFile = null;
  let currentLine = 0;
  for (const rawLine of diffText.split(/\r?\n/u)) {
    if (rawLine.startsWith("+++ b/")) { currentFile = normalizePath(rawLine.slice(6)); continue; }
    if (rawLine.startsWith("+++ /dev/null")) { currentFile = null; continue; }
    if (rawLine.startsWith("@@ ")) {
      const hunk = /\+(\d+)/u.exec(rawLine);
      currentLine = hunk ? Number.parseInt(hunk[1], 10) : 0;
      continue;
    }
    if (!currentFile || rawLine.startsWith("---") || rawLine.startsWith("\\")) continue;
    if (rawLine.startsWith("+")) {
      additions.push({ file: currentFile, line: currentLine, text: rawLine.slice(1) });
      currentLine += 1;
    }
  }
  return additions;
}

export function validateBaseline(raw) {
  const fail = (detail) => { throw new BaselineError(`네이밍 래칫 기준선 형식 오류: ${detail}`); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("JSON 객체가 아닙니다.");
  if (raw.schema !== BASELINE_SCHEMA) fail(`schema는 ${BASELINE_SCHEMA} 이어야 합니다.`);
  if (!Array.isArray(raw.legacyFiles) || raw.legacyFiles.some((x) => typeof x !== "string")) fail("legacyFiles는 문자열 배열이어야 합니다.");
  if (!raw.categoryCounts || typeof raw.categoryCounts !== "object" || Array.isArray(raw.categoryCounts)) fail("categoryCounts 객체가 필요합니다.");
  if (!Number.isInteger(raw.totalLegacyFiles) || raw.totalLegacyFiles !== raw.legacyFiles.length) fail("totalLegacyFiles가 legacyFiles 길이와 불일치합니다.");
  return raw;
}

export function buildBaselineFromFiles(files) {
  const legacyFiles = [];
  const categoryCounts = { "history-version": 0, "competitor-brand": 0 };
  const ruleCounts = {};
  for (const file of [...new Set(files.map(normalizePath))].sort(compareText)) {
    const hits = checkPathHygiene(file);
    if (hits.length === 0) continue;
    legacyFiles.push(file);
    for (const cat of new Set(hits.map((h) => h.category))) categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
    for (const hit of hits) ruleCounts[hit.rule] = (ruleCounts[hit.rule] ?? 0) + 1;
  }
  return {
    schema: BASELINE_SCHEMA,
    note: BASELINE_NOTE,
    totalLegacyFiles: legacyFiles.length,
    categoryCounts,
    ruleCounts: Object.fromEntries(Object.entries(ruleCounts).sort(([a], [b]) => compareText(a, b))),
    legacyFiles,
  };
}

export function tightenBaseline({ baseline, currentFiles }) {
  const legacySet = new Set(baseline.legacyFiles.map(normalizePath));
  const newViolations = [];
  const stillViolating = [];
  for (const file of [...new Set(currentFiles.map(normalizePath))].sort(compareText)) {
    const hits = checkPathHygiene(file);
    if (hits.length === 0) continue;
    if (legacySet.has(file)) stillViolating.push(file);
    else newViolations.push(...hits);
  }
  if (newViolations.length > 0) {
    throw new RefusedError(`--tighten 은 신규 위반이 있는 상태에서 실행할 수 없습니다(신규 위반 ${newViolations.length}건). 먼저 신규 파일명을 기능 중심으로 수정하세요.`);
  }
  const nextBaseline = buildBaselineFromFiles(stillViolating);
  const keptSet = new Set(nextBaseline.legacyFiles);
  const dropped = baseline.legacyFiles.filter((file) => !keptSet.has(normalizePath(file))).sort(compareText);
  return { baseline: nextBaseline, dropped };
}

export function evaluatePaths({ files, legacySet, contentViolations = [], includeTightenable = true }) {
  const pathViolations = [];
  const presentLegacy = new Set();
  for (const file of [...new Set(files.map(normalizePath))].sort(compareText)) {
    const hits = checkPathHygiene(file);
    if (hits.length === 0) continue;
    if (legacySet.has(file)) presentLegacy.add(file);
    else pathViolations.push(...hits);
  }
  const tightenable = includeTightenable
    ? [...legacySet].filter((file) => !presentLegacy.has(file)).sort(compareText)
    : [];
  return {
    violations: [...pathViolations, ...contentViolations],
    pathViolations,
    contentViolations,
    tightenable,
    summary: {
      scannedFiles: files.length,
      legacyBaselineFiles: legacySet.size,
      legacyPresentFiles: presentLegacy.size,
      tightenableFiles: tightenable.length,
      newPathViolations: pathViolations.length,
      contentViolations: contentViolations.length,
    },
  };
}

function runGit(root, args, { allowFailure = false } = {}) {
  const res = spawnSync("git", ["-c", "core.quotepath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (res.error) throw res.error;
  if ((res.status ?? 1) !== 0 && !allowFailure) throw new BaselineError(`git ${args.join(" ")} 실패: ${res.stderr.trim()}`);
  return res;
}

const gitPaths = (root, args) => [...new Set(runGit(root, args).stdout.split("\0").filter(Boolean).map(normalizePath))].sort(compareText);
const isInspectableCodeFile = (file) => !isExemptPath(file) && file !== DEFAULT_BASELINE && CODE_CONTENT_EXTENSIONS.has(path.extname(file).toLowerCase());

function listAllPresentFiles(root) {
  const deleted = new Set(gitPaths(root, ["ls-files", "-z", "--deleted"]));
  return gitPaths(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).filter((f) => !deleted.has(f));
}

function listHeadFiles(root) {
  const hasHead = (runGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"], { allowFailure: true }).status ?? 1) === 0;
  return gitPaths(root, hasHead ? ["ls-tree", "-r", "--name-only", "-z", "HEAD"] : ["ls-files", "-z", "--cached"]);
}

function collectStagedContentViolations(root, stagedFiles = null) {
  const targetFiles = stagedFiles ? stagedFiles.filter(isInspectableCodeFile) : null;
  if (targetFiles && targetFiles.length === 0) return [];
  const diffArgs = ["diff", "--cached", "-U0", "--no-color", "--no-ext-diff", "--diff-filter=ACMR", "--"];
  if (targetFiles && targetFiles.length <= 200) diffArgs.push(...targetFiles);
  return parseStagedDiffAdditions(runGit(root, diffArgs).stdout).flatMap((add) => checkLineHygiene(add.file, add.line, add.text));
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

export function parseArguments(argv) {
  const opts = { mode: null, json: false, dryRun: false, help: false, root: ROOT, baseline: DEFAULT_BASELINE };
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
    else if (arg === "--json") opts.json = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--root") opts.root = path.resolve(take());
    else if (arg === "--baseline") opts.baseline = take();
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new UsageError(`알 수 없는 인자: ${arg}`);
  }
  opts.mode ??= "all";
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
    `네이밍 위생 래칫 검사 ${failed ? "실패" : "통과"} [${label}] (대상 ${evaluation.summary.scannedFiles.toLocaleString("en-US")}개 · 기준선 레거시 ${evaluation.summary.legacyBaselineFiles.toLocaleString("en-US")}개 · ${elapsedMs}ms)`,
  ];
  if (failed) {
    lines.push("", `차단된 신규 위반 ${evaluation.violations.length}건:`);
    for (const v of evaluation.violations) {
      lines.push(`  ✗ [${v.category}/${v.rule}] ${v.line ? `${v.file}:${v.line}` : v.file}`);
      lines.push(`    원인: ${v.reason}`);
      lines.push(`    기능 중심 대체 예시: ${v.example}`);
    }
    lines.push("", `기준 정책: ${POLICY_REF}`, "조치 방법: 이력·웨이브·트랙·버전(V1~V9)·경쟁사 상표 대신 역할·질감·기능 중심 이름으로 변경하세요.", `테스트 픽스처 금지어 검증 줄 예외는 줄 끝에 \`// ${ALLOW_TEST_MARKER}\` 주석을 명시하세요.`);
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

    if (opts.mode === "init-baseline") {
      if (existing) throw new RefusedError(`기존 기준선(${relBaseline})이 이미 존재합니다. 기준선은 늘릴 수 없으며 레거시 정리 후 --tighten 만 허용됩니다.`);
      const baseline = buildBaselineFromFiles(listHeadFiles(opts.root));
      if (!opts.dryRun) writeBaselineFile(baselinePath, baseline);
      const elapsedMs = Math.round(performance.now() - started);
      log(opts.json
        ? JSON.stringify({ ok: true, mode: opts.mode, dryRun: opts.dryRun, elapsedMs, baseline: relBaseline, totalLegacyFiles: baseline.totalLegacyFiles, categoryCounts: baseline.categoryCounts }, null, 2)
        : `네이밍 래칫 최초 기준선 생성${opts.dryRun ? "(dry-run)" : ""}: ${relBaseline} (레거시 ${baseline.totalLegacyFiles}개 · ${elapsedMs}ms)`);
      return 0;
    }

    if (opts.mode === "tighten") {
      if (!existing) throw new BaselineError(`기준선이 없습니다: ${relBaseline}\n  먼저 \`node scripts/check-naming-hygiene.mjs --init-baseline\` 을 실행하세요.`);
      const { baseline, dropped } = tightenBaseline({ baseline: existing, currentFiles: listAllPresentFiles(opts.root) });
      if (!opts.dryRun) writeBaselineFile(baselinePath, baseline);
      const elapsedMs = Math.round(performance.now() - started);
      log(opts.json
        ? JSON.stringify({ ok: true, mode: opts.mode, dryRun: opts.dryRun, elapsedMs, baseline: relBaseline, droppedCount: dropped.length, dropped, totalLegacyFiles: baseline.totalLegacyFiles, categoryCounts: baseline.categoryCounts }, null, 2)
        : `네이밍 래칫 기준선 하향 갱신${opts.dryRun ? "(dry-run)" : ""}: ${relBaseline} (정리 ${dropped.length}개 · 잔여 레거시 ${baseline.totalLegacyFiles}개 · ${elapsedMs}ms)`);
      return 0;
    }

    if (opts.mode === "all" && !existing) {
      throw new BaselineError(`기준선이 없습니다: ${relBaseline}\n  먼저 \`node scripts/check-naming-hygiene.mjs --init-baseline\` 을 실행하세요.`);
    }
    const legacySet = new Set((existing?.legacyFiles ?? []).map(normalizePath));
    const isStaged = opts.mode === "staged";
    const files = isStaged
      ? gitPaths(opts.root, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", "--"])
      : listAllPresentFiles(opts.root);
    const contentViolations = isStaged
      ? collectStagedContentViolations(opts.root, files)
      : [...collectStagedContentViolations(opts.root), ...collectUntrackedContentViolations(opts.root)];
    const evaluation = evaluatePaths({ files, legacySet, contentViolations, includeTightenable: !isStaged });
    const elapsedMs = Math.round(performance.now() - started);
    const failed = evaluation.violations.length > 0;
    log(opts.json ? JSON.stringify({ ok: !failed, mode: opts.mode, elapsedMs, policyRef: POLICY_REF, ...evaluation }, null, 2) : formatTextReport(opts.mode, elapsedMs, evaluation));
    return failed ? 1 : 0;
  } catch (caught) {
    if (caught instanceof UsageError) { error(`${caught.message}\n${USAGE}`); return 2; }
    error(caught instanceof Error ? caught.message : String(caught));
    return caught instanceof RefusedError ? 1 : 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
