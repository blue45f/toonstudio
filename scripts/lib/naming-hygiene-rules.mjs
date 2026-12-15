/**
 * 기능 중심 네이밍 래칫 게이트 — 순수 규칙 판정·diff 파서·기준선 평가 모듈.
 */
import path from "node:path";

export const DEFAULT_BASELINE = "config/naming-hygiene-ratchet.json";
export const BASELINE_SCHEMA = "toonstudio.naming-hygiene-ratchet/1";
export const POLICY_REF = 'AGENTS.md §6 "기능 중심 네이밍 및 다중 AI 규율 강제"';
export const ALLOW_TEST_MARKER = "naming-hygiene-allow-test";

const BASELINE_NOTE = "scripts/check-naming-hygiene.mjs 의 기능 중심 네이밍 래칫 기준선이다. "
  + "legacyFiles 와 legacyDirectories 는 기준선 생성 시점의 기존 레거시 목록이며 절대 늘릴 수 없다. "
  + "레거시를 기능 중심 이름으로 정리한 뒤 `node scripts/check-naming-hygiene.mjs --tighten` 으로만 낮춘다.";

const EXEMPT_PREFIXES = Object.freeze([
  "apps/api/src/platform/database/migrations/",
  "apps/api/src/platform/database/migration-archive/",
  "docs/", "apps/web/public/", "data/asset-releases/", ".github/actions/", "node_modules/",
]);
// config/studio-wasm-artifacts.json 의 고정 릴리스 태그에서 SHA-256 해시가 봉인된 프로비넌스 입력 스크립트
const SEALED_PROVENANCE_EXEMPT_FILES = Object.freeze(new Set([
  "scripts/lib/wasm64-wave3-smoke.mjs",
]));
const INTRODUCED_EXEMPT_PREFIXES = Object.freeze([
  "apps/api/src/platform/database/migrations/",
  "apps/api/src/platform/database/migration-archive/",
  "docs/evidence/",
  "docs/reports/",
  "docs/archive/",
  "docs/retrospectives/",
  "docs/adr/",
  "apps/web/public/fonts/",
  "apps/web/public/assets/3d/characters/thumbnails/refined-v2/",
  "data/asset-releases/",
  ".github/actions/",
  "node_modules/",
]);
const CODE_CONTENT_EXTENSIONS = Object.freeze(new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".jsx",
  ".json", ".css", ".scss", ".html", ".py", ".rs", ".wgsl", ".yml", ".yaml",
]));
const STANDARD_VERSIONED_SPECS = Object.freeze(new Set([
  "oauth", "http", "webgl", "css", "epub", "html", "fts", "tls", "ssl", "uuid", "rfc",
  "gltf", "glb", "vrm", "openapi", "swagger", "graphql", "grpc", "sig", "aws", "s3",
  "jwt", "oidc", "saml", "scim", "iso", "svg", "pdf", "exr", "mp", "mpeg", "wasm",
  "wgsl", "glsl", "spirv", "hlsl", "usd", "fbx", "obj", "onnx", "zod",
  "api", "routes", "route", "schema", "schemas", "protocol", "protocols", "spec", "specs",
  "endpoint", "endpoints", "webhook", "webhooks", "rest", "rpc",
]));
const STANDARD_VERSIONED_PAIR_SPECS = Object.freeze(new Set([
  "depth-anything",
]));
const GLUED_STANDARD_VERSION_SPECS = Object.freeze(new Set([
  "ipv4", "ipv6", "sigv2", "sigv4", "uuidv3", "uuidv4", "uuidv5", "uuidv7",
  "ppocrv3", "ppocrv4", "ppocrv5", "yolov5", "yolov8", "yolov9",
  "oauthv2", "httpv2", "httpv3", "webglv2", "gltfv2", "openapiv3",
  "htmlv5", "cssv3", "epubv3", "tlsv2", "tlsv3", "ftsv5", "vrmv2",
]));
const TECHNICAL_TRACK_PREFIXES = Object.freeze(new Set([
  "audio", "video", "midi", "sound", "music", "voice", "motion", "camera",
  "timeline", "animation", "keyframe", "subtitle", "caption", "pointer", "scroll",
  "race", "fast", "dual", "multi",
]));
const TECHNICAL_PHASE_PREFIXES = Object.freeze(new Set([
  "render", "shader", "lighting", "moon", "lunar", "signal", "audio", "wave", "fft",
  "three", "two", "poly", "init", "boot", "build", "compile", "layout", "paint",
  "commit", "sync", "sleep", "breath", "pose", "gait", "walk", "run", "jump", "attack", "recovery",
]));
const HTTP_CSP_SEGMENT_CTX = Object.freeze(new Set([
  "security", "helmet", "header", "headers", "static", "policy", "nonce", "report",
  "middleware", "directive", "directives", "meta", "builder", "http", "browser",
]));
const HTTP_CSP_PARENT_CTX = Object.freeze(new Set([
  "security", "http", "headers", "header", "helmet", "middleware", "edge", "cloudflare", "infra", "platform", "network",
]));
const CREATIVE_CSP_CTX = Object.freeze(new Set([
  "brush", "atelier", "surpass", "charlab", "puppet", "sut", "studio", "drawing", "pen", "ink", "tone", "blind", "baseline",
]));
const VIRTUAL_SPACE_BRAND_CTX = Object.freeze(new Set([
  "virtual", "office", "space", "room", "plaza", "town", "avatar", "desk", "world",
  "metaverse", "collab", "studio", "lounge", "stage", "map", "suite", "panel", "clone", "surpass", "competitor",
]));
const GATHER_SAFE_CTX = Object.freeze(new Set([
  "scatter", "metrics", "metric", "stats", "logs", "facts", "evidence", "info", "data",
  "collect", "batch", "gpu", "compute", "kernel", "buffer", "texture", "sample",
]));
const NOTION_BRAND_CTX = Object.freeze(new Set([
  "wiki", "calendar", "workspace", "lorebook", "doc", "docs", "page", "block", "database",
  "board", "hub", "production", "studio", "suite", "panel", "note", "notes", "sync", "import", "export", "clone", "surpass",
]));
const VIDEO_AI_BRAND_CTX = Object.freeze(new Set([
  "video", "ai", "gen", "clip", "bridge", "adapter", "provider", "model", "prompt",
  "render", "studio", "motion", "cinema", "film", "suite", "panel", "clone", "surpass",
]));
const WORK_WAVE_CTX = Object.freeze(new Set([
  "supergap", "hybrid", "gating", "wiring", "milestone", "capability",
  "rollout", "backlog", "handoff", "cleanup", "polish", "refactor", "audit",
]));

const ZERO_WIDTH_PATTERN = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu;
const NEEDS_UNICODE_NORMALIZE_RE = /[^\t\n\r\x20-\x7E]/u;
const HAS_UPPERCASE_RE = /[A-Z]/u;
const HISTORY_QUICK_RE = /wave|milestone|iteration|round|track|phase|sprint|nextgen|next gen|frozen|batch|tranche|stage|\br\d+(?:c|d|frz)/u;
const VERSION_QUICK_RE = /v[2-9]/u;
const BRAND_QUICK_RE = /nanobanana|nano banana|shapr|shaper|procreate|clipstudio|clip studio|csp|photoshop|sketchup|sketch up|zbrush|z brush|live2d|live 2d|figma|canva|notion|gathertown|gather|zep|sowork|so work|plotr|creco|tooning|gentoon|midjourney|mid journey|dalle|dall e|sora|kling|medibang|ibispaint|ibis paint|adobe illustrator|ideogram|recraft|hailuo|runway|firefly/u; // naming-hygiene-allow-test
const EMPTY_TOKENS = Object.freeze([]);
const EMPTY_TEMPLATES = Object.freeze([]);
const DIR_EVAL_CACHE = new Map();
const DIR_CACHE_LIMIT = 30000;
const SEGMENT_TOKENS_CACHE = new Map();
const SEGMENT_CACHE_LIMIT = 30000;
const DATE_STAMP_PATTERN = /(?:^|[^0-9])202[4-9](?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?=$|[^0-9])/u;
const HYPHENATED_DATE_PATTERN = /(?:^|[^0-9])202[4-9]-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?=$|[^0-9])/u;
const EXTERNAL_ACTION_VERSION_PATTERN = /@v[2-9](?:$|\/)/iu;
const CONTENT_BRAND_PATTERN = /(?:nano[-_]?banana|나노\s*바나나|3D\s*셰이퍼)/iu; // naming-hygiene-allow-test
const BUILD_PRESET_BASENAME_PATTERN = /^(?:tailwind|eslint|babel|jest|vitest|postcss|prettier|vite|webpack|rollup|tsup|tsconfig)[._-]?preset/iu;
const BRUSH_DATA_BASENAME_PATTERN = /(?:brush|preset)/iu;
const BRUSH_LAB_DATA_BASENAME_PATTERN = /(?:preset|catalog|recipe|palette|library|brush[-_])/iu;
const BRUSH_KEYED_LABEL_PATTERN = /(?:^|[^A-Za-z0-9_$])(?:["'])?(label|name|title|displayName|brushName|presetName|shortLabel|labelKo|labelEn|ko|en)(?:["'])?\s*[:=]\s*(["'`])([^"'`]+)\2/giu;
const BRUSH_MEDIA_NOUN_STANDALONE = /(["'`])([^"'`]*(?:(?:연필|펜|브러시|잉크|수채|마카|목탄|파스텔|지우개|붓|크레용|오일|유화|아크릴|과슈|에어브러시|스탬프|먹|선화|스케치)\s*|\b(?:pencil|pen|g-?pen|brush|ink|watercolor|marker|charcoal|pastel|eraser|crayon|oil|acrylic|gouache|airbrush|chalk|liner|nib|quill|sumi|calligraphy|sketch)\b\s+)[Vv][1-9](?=["'`\s)\]\-_,.:;!?])[^"'`]*)\1/gu;
const VERSION_TOKEN_IN_LABEL = /(?:^|[\s([\-_가-힣])[Vv][1-9](?=$|[\s)\]\-_,.:;!?])/u;
const NON_DISPLAY_LABEL_NOISE = /\b(?:unsupported|migrate|migration|format|schema|version|legacy|deprecated|upgrade|downgrade|protocol|error|failed|expected|invalid|http|api)\b/iu;
const SLUG_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)+$/u;
const ANDROID_RESOURCE_PARENT_PATTERN = /(?:^|\/)android\/(?:[^/]+\/)*src\/[^/]+\/res$/u;
const ANDROID_RESOURCE_QUALIFIER_PATTERN = /^(?:anim|animator|color|drawable|font|interpolator|layout|menu|mipmap|raw|transition|values|xml)(?:-[a-z0-9]+)*-v[1-9]\d*$/u;
const INTRODUCED_VAGUE_IDEA_TOKENS = Object.freeze(new Set(["idea", "ideas", "ideator", "ideation"]));
const INTRODUCED_MARKETING_HYPE_TOKENS = Object.freeze(new Set([
  "supergap", "ultragap", "hypercore", "moonshot", "masterpiece",
  "miracle", "spectacle", "superpowers", "ultramax",
]));

export class UsageError extends Error {}
export class BaselineError extends Error {}
export class RefusedError extends Error {}

export const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const normalizePath = (value) => value.split(path.sep).join("/").replace(/^\.\//u, "");
export const normalizeUnicode = (value) =>
  (NEEDS_UNICODE_NORMALIZE_RE.test(value) ? value.normalize("NFKC").replace(ZERO_WIDTH_PATTERN, "") : value);

const hasPair = (tokens, a, b) => tokens.some((tok, idx) => tok === a && tokens[idx + 1] === b);
const hasPairMatch = (tokens, a, pat) => tokens.some((tok, idx) => tok === a && pat.test(tokens[idx + 1] ?? ""));
const hasCtx = (tokens, set) => tokens.some((tok) => set.has(tok));

function stripFileExtension(segment) {
  const lastDot = segment.lastIndexOf(".");
  if (lastDot <= 0) return segment;
  const ext = segment.slice(lastDot + 1);
  return /^[A-Za-z0-9]{1,16}$/u.test(ext) ? segment.slice(0, lastDot) : segment;
}

function findVersionName(tokens, parentTokens, { introduced = false } = {}) {
  // 기존 기준선을 늘리지 않는다. 추가 규칙은 새 경로의 v0·v1·두 자리 이상 버전에만 적용한다.
  const tokenPattern = introduced ? /^v(?:[01]|\d{2,})$/u : /^v[2-9]$/u;
  const gluedPattern = introduced ? /^([a-z]{3,})v(?:[01]|\d{2,})$/u : /^[a-z]{3,}v[2-9]$/u;
  return tokens.find((token, index) => {
    if (tokenPattern.test(token)) {
      const previous = index > 0 ? tokens[index - 1] : (parentTokens.at(-1) ?? "");
      const previousPair = index > 1 ? `${tokens[index - 2]}-${previous}` : "";
      const isAnimegan2Checkpoint = tokens[0] === "animegan2" && previous === "512";
      return !STANDARD_VERSIONED_SPECS.has(previous)
        && !STANDARD_VERSIONED_PAIR_SPECS.has(previousPair)
        && !(introduced && (previous === "will" || isAnimegan2Checkpoint));
    }
    const glued = gluedPattern.exec(token);
    return Boolean(glued)
      && !GLUED_STANDARD_VERSION_SPECS.has(token)
      && !(introduced && STANDARD_VERSIONED_SPECS.has(glued[1]));
  });
}

function isCopyArtifact(segment, stem) {
  return /\.(?:bak|old)$/iu.test(segment)
    || /\s+\(\d+\)(?:\.[a-z0-9_-]+)*$/iu.test(stem)
    || /\s+copy(?:\s+(?:\d+|\(\d+\)))?(?:\.[a-z0-9_-]+)*$/iu.test(stem)
    || /^copy(?:\s+\d+)?\s+of\s+\S/iu.test(stem);
}

function isHttpSecurityCsp(segTokens, prevSegTokens) {
  if (hasCtx(segTokens, CREATIVE_CSP_CTX)) return false;
  if (hasCtx(segTokens, HTTP_CSP_SEGMENT_CTX)) return true;
  if (segTokens.every((t) => t === "csp" || t === "config" || t === "rules" || t === "test" || t === "spec")) {
    return hasCtx(prevSegTokens, HTTP_CSP_PARENT_CTX);
  }
  return false;
}

const HISTORY_RULES = Object.freeze([
  { id: "wave", ex: "wave140-tile-budget.ts → tile-streaming-budget.ts", reason: "작업 웨이브(waveN · 작업 이력 결합 wave) 식별자는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^wave\d+[a-z]*$/u.test(x)) || hasPairMatch(t, "wave", /^\d+[a-z]?$/u) || (t.includes("wave") && hasCtx(t, WORK_WAVE_CTX)) },
  { id: "milestone", ex: "milestone3-report.ts → release-readiness-report.ts", reason: "마일스톤 번호(milestoneN) 이력 명칭은 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^milestone\d+[a-z]*$/u.test(x)) || hasPairMatch(t, "milestone", /^\d+[a-z]?$/u) },
  { id: "iteration", ex: "iteration4-solver.ts → spline-constraint-solver.ts", reason: "반복 작업 번호(iterationN) 이력 명칭은 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^iteration\d+[a-z]*$/u.test(x)) || hasPairMatch(t, "iteration", /^\d+[a-z]?$/u) },
  { id: "round", ex: "round2-qa-check.ts → layout-regression-check.ts", reason: "작업 라운드 번호(roundN) 이력 명칭은 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^round\d+[a-z]*$/u.test(x)) || hasPairMatch(t, "round", /^\d+[a-z]?$/u) },
  { id: "track", ex: "track30-deploy-gate.mjs → deploy-lifecycle-gate.mjs", reason: "작업 트랙 번호(trackN)는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x, idx) => (/^track\d+[a-z]*$/u.test(x) || (x === "track" && /^\d+[a-z]?$/u.test(t[idx + 1] ?? ""))) && !TECHNICAL_TRACK_PREFIXES.has(t[idx - 1] ?? "")) },
  { id: "phase", ex: "phase2-balloon-adapter.ts → balloon-text-adapter.ts", reason: "작업 단계 번호(phaseN)는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x, idx) => (/^phase\d+[a-z]*$/u.test(x) || (x === "phase" && /^\d+[a-z]?$/u.test(t[idx + 1] ?? ""))) && !TECHNICAL_PHASE_PREFIXES.has(t[idx - 1] ?? "")) },
  { id: "sprint", ex: "sprint12-canvas-ops.ts → canvas-batch-ops.ts", reason: "스프린트 번호(sprintN) 이력 명칭은 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^sprint\d+[a-z]*$/u.test(x)) || hasPairMatch(t, "sprint", /^\d+[a-z]?$/u) },
  { id: "nextgen", ex: "nextgen-brush-preview.tsx → procedural-brush-preview.tsx", reason: "세대 표현(nextgen) 대신 구체적 기능명을 사용하세요.", match: (t) => t.some((x) => x.includes("nextgen")) || hasPair(t, "next", "gen") },
  { id: "matrix-cell", ex: "panel-status-r3c06.ts → panel-extended-status.ts", reason: "매트릭스·체크리스트 셀 번호(rNcNN · rNfrz · rNd)는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x) => /^r\d+(?:c\d+[a-z]*|(?:frz|d)\d*)$/u.test(x)) },
  { id: "frozen-status", ex: "frozen5-status-i18n.ts → runtime-ops-status-i18n.ts", reason: "동결 단계 번호(frozenN-status) 대신 도메인 역할을 나타내는 이름을 사용하세요.", match: (t) => t.some((x, idx) => /^frozen\d*$/u.test(x) && t[idx + 1] === "status") },
  { id: "batch-stage", ex: "book-layout-stage2-model.ts → book-layout-spread-model.ts", reason: "구현 배치·트랜치·단계 번호(batchN · trancheN · stageN)는 파일·폴더명에 넣을 수 없습니다.", match: (t) => t.some((x, idx) => /^(?:batch|tranche)\d+[a-z]*$/u.test(x) || /^stage(?!2d$|3d$)\d+[a-z]*$/u.test(x) || ((x === "batch" || x === "tranche" || x === "stage") && /^(?!2d$|3d$)\d+[a-z]?$/u.test(t[idx + 1] ?? ""))) },
  { id: "date-stamp", ex: "studio-assets-20260913.ts → studio-curated-assets.ts", reason: "날짜 스탬프(YYYYMMDD)는 파일·폴더명에 넣을 수 없습니다.", match: (_t, seg) => DATE_STAMP_PATTERN.test(seg) },
]);

const BRAND_RULES = Object.freeze([
  { id: "nano-banana", ex: "nanobanana-generator.ts → image-generation-pipeline.ts", match: (t, s) => t.some((x) => x.includes("nanobanana")) || hasPair(t, "nano", "banana") || s.includes("나노바나나") }, // naming-hygiene-allow-test
  { id: "shaper", ex: "StudioCharacterShaper.tsx → StudioCharacterSculptPanel.tsx", match: (t) => t.some((x) => x.includes("shapr") || x === "shaper") },
  { id: "procreate", ex: "procreate-streamline.ts → stroke-stabilizer.ts", match: (t) => t.some((x) => x.includes("procreate")) },
  { id: "clip-studio", ex: "StudioClipStudioPanel.tsx → StudioIllustrationDock.tsx", match: (t) => t.some((x) => x.includes("clipstudio")) || hasPair(t, "clip", "studio") },
  { id: "csp", ex: "StudioCspBrushPanel.tsx → StudioBrushEnginePanel.tsx", match: (t, _s, prev) => t.includes("csp") && !isHttpSecurityCsp(t, prev) },
  { id: "photoshop", ex: "photoshop-layer-styles.ts → layer-effect-styles.ts", match: (t) => t.some((x) => x.includes("photoshop")) },
  { id: "sketchup", ex: "sketchup-direct-modeling.ts → direct-mesh-modeling.ts", match: (t) => t.some((x) => x.includes("sketchup")) || hasPair(t, "sketch", "up") },
  { id: "zbrush", ex: "zbrush-sculpt-kernel.ts → voxel-sculpt-kernel.ts", match: (t) => t.some((x) => x.includes("zbrush")) || hasPair(t, "z", "brush") },
  { id: "live2d", ex: "live2d-rig-engine.ts → mesh-rig-deformer.ts", match: (t) => t.some((x) => x.includes("live2d")) || hasPair(t, "live", "2d") },
  { id: "figma", ex: "StudioFigmaDesignPanel.tsx → StudioAutoLayoutPanel.tsx", match: (t) => t.some((x) => x.includes("figma")) },
  { id: "canva", ex: "canva-magic-studio.ts → template-layout-studio.ts", match: (t) => t.includes("canva") },
  { id: "notion", ex: "ProductionNotionWiki.tsx → ProductionLorebookWiki.tsx", match: (t) => t.includes("notion") && hasCtx(t, NOTION_BRAND_CTX) },
  { id: "gather", ex: "gather-virtual-room.ts → virtual-atelier-room.ts", match: (t) => t.some((x) => x.includes("gathertown")) || hasPair(t, "gather", "town") || (t.includes("gather") && hasCtx(t, VIRTUAL_SPACE_BRAND_CTX) && !hasCtx(t, GATHER_SAFE_CTX)) },
  { id: "zep", ex: "zep-plaza-stage.ts → shared-plaza-stage.ts", match: (t) => t.includes("zep") && hasCtx(t, VIRTUAL_SPACE_BRAND_CTX) },
  { id: "sowork", ex: "sowork-office-desk.ts → team-desk-presence.ts", match: (t) => t.some((x) => x.includes("sowork")) || hasPair(t, "so", "work") },
  { id: "plotr", ex: "PlotrStoryWorkbench.tsx → StoryBeatWorkbench.tsx", match: (t) => t.some((x) => x.includes("plotr")) },
  { id: "creco", ex: "StudioCrecoCollabViewer.tsx → StudioReviewCompareViewer.tsx", match: (t) => t.some((x) => x.includes("creco")) },
  { id: "tooning", ex: "TooningAllInOneSection.tsx → EpisodeQuickStartSection.tsx", match: (t) => t.some((x) => x.includes("tooning")) },
  { id: "gentoon", ex: "gentoon-cut-generator.ts → episode-cut-generator.ts", match: (t) => t.some((x) => x.includes("gentoon")) },
  { id: "midjourney", ex: "midjourney-prompt-helper.ts → image-prompt-composer.ts", match: (t) => t.some((x) => x.includes("midjourney")) || hasPair(t, "mid", "journey") },
  { id: "dall-e", ex: "dalle-image-adapter.ts → raster-synthesis-adapter.ts", match: (t) => t.some((x) => /^dalle[23]?$/u.test(x)) || hasPairMatch(t, "dall", /^e[23]?$/u) },
  { id: "sora", ex: "sora-video-bridge.ts → motion-video-bridge.ts", match: (t) => t.some((x) => /^sora[23]$/u.test(x)) || hasPair(t, "sora", "ai") || (t.includes("sora") && hasCtx(t, VIDEO_AI_BRAND_CTX)) },
  { id: "kling", ex: "kling-motion-driver.ts → video-motion-driver.ts", match: (t) => t.some((x) => /^kling(?:ai)?$/u.test(x)) },
  { id: "medibang", ex: "medibang-cloud-sync.ts → workspace-cloud-sync.ts", match: (t) => t.some((x) => x.includes("medibang")) },
  { id: "ibispaint", ex: "ibispaint-brush-preset.ts → raster-brush-preset.ts", match: (t) => t.some((x) => x.includes("ibispaint")) || hasPair(t, "ibis", "paint") },
  { id: "adobe-illustrator", ex: "adobe-illustrator-importer.ts → vector-path-importer.ts", match: (t) => hasPair(t, "adobe", "illustrator") },
  { id: "ideogram", ex: "ideogram-poster-gen.ts → typography-poster-generator.ts", match: (t) => t.some((x) => x.includes("ideogram")) },
  { id: "recraft", ex: "recraft-vector-gen.ts → vector-asset-generator.ts", match: (t) => t.some((x) => x.includes("recraft")) },
  { id: "hailuo", ex: "hailuo-video-adapter.ts → motion-video-adapter.ts", match: (t) => t.some((x) => x.includes("hailuo")) },
  { id: "runway", ex: "runway-video-adapter.ts → motion-video-adapter.ts", match: (t) => t.includes("runway") && hasCtx(t, VIDEO_AI_BRAND_CTX) },
  { id: "firefly", ex: "adobe-firefly-bridge.ts → raster-synthesis-bridge.ts", match: (t) => t.includes("firefly") && (t.includes("adobe") || hasCtx(t, VIDEO_AI_BRAND_CTX)) },
]);

function tokenizeSegmentCached(segment) {
  let cached = SEGMENT_TOKENS_CACHE.get(segment);
  if (cached !== undefined) return cached;
  const clean = normalizeUnicode(segment);
  const tokens = [];
  for (const part of clean.split(/[^A-Za-z0-9가-힣]+/u)) {
    if (!part) continue;
    if (!HAS_UPPERCASE_RE.test(part)) {
      tokens.push(part);
      continue;
    }
    const split = part
      .replace(/([a-z])([A-Z])/gu, "$1 $2")
      .replace(/([0-9])([A-Z][a-z])/gu, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2")
      .split(" ");
    for (const item of split) if (item) tokens.push(item.toLowerCase());
  }
  if (SEGMENT_TOKENS_CACHE.size >= SEGMENT_CACHE_LIMIT) SEGMENT_TOKENS_CACHE.clear();
  SEGMENT_TOKENS_CACHE.set(segment, tokens);
  return tokens;
}

export function tokenizeSegment(segment) {
  return [...tokenizeSegmentCached(segment)];
}

function isNormalizedExempt(normalized) {
  if (SEALED_PROVENANCE_EXEMPT_FILES.has(normalized)) return true;
  if (EXEMPT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  return normalized.startsWith(".github/") && EXTERNAL_ACTION_VERSION_PATTERN.test(normalizeUnicode(normalized));
}

function isIntroducedExempt(normalized) {
  if (SEALED_PROVENANCE_EXEMPT_FILES.has(normalized)) return true;
  if (INTRODUCED_EXEMPT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  return normalized.startsWith(".github/") && EXTERNAL_ACTION_VERSION_PATTERN.test(normalizeUnicode(normalized));
}

export function isExemptPath(filePath) {
  return isNormalizedExempt(normalizePath(filePath));
}

export function isInspectableCodeFile(filePath) {
  const normalized = normalizePath(filePath);
  return !isExemptPath(normalized) && normalized !== DEFAULT_BASELINE && CODE_CONTENT_EXTENSIONS.has(path.extname(normalized).toLowerCase());
}

export function isAllowMarkerEligibleFile(filePath) {
  const normalized = normalizePath(filePath);
  return normalized === "scripts/check-naming-hygiene.mjs"
    || normalized === "scripts/lib/naming-hygiene-rules.mjs"
    || /\.(?:test|spec)\.[^./]+$/u.test(normalized)
    || /(?:^|\/)(?:__tests__|__fixtures__|fixtures)\//u.test(normalized);
}

export function isBrushPresetDataFile(filePath) {
  const normalized = normalizePath(filePath);
  const base = path.basename(normalized);
  if (BUILD_PRESET_BASENAME_PATTERN.test(base)) return false;
  if (normalized.startsWith("apps/brush-lab/")) return BRUSH_LAB_DATA_BASENAME_PATTERN.test(base);
  return BRUSH_DATA_BASENAME_PATTERN.test(base);
}

function evaluateSegmentTemplates(rawSeg, isFileSeg, segmentPath, prevSegTokens) {
  const scope = isFileSeg ? "file" : "directory";
  const stem = isFileSeg ? stripFileExtension(rawSeg) : rawSeg;
  const normSeg = normalizeUnicode(stem);
  const tok = tokenizeSegmentCached(stem);
  const joined = tok.length > 0 ? tok.join(" ") : "";
  const templates = [];

  if (HISTORY_QUICK_RE.test(joined) || normSeg.includes("202")) {
    for (const rule of HISTORY_RULES) {
      if (rule.match(tok, normSeg)) {
        templates.push({ scope, segmentPath, category: "history-version", rule: rule.id, reason: rule.reason, example: rule.ex });
      }
    }
  }
  if (VERSION_QUICK_RE.test(joined)) {
    const verHit = findVersionName(tok, prevSegTokens);
    if (verHit && !EXTERNAL_ACTION_VERSION_PATTERN.test(normalizeUnicode(rawSeg))) {
      templates.push({
        scope,
        segmentPath,
        category: "history-version",
        rule: "version-suffix",
        reason: `버전 접미사(${verHit}) 대신 기능 중심 이름을 사용하세요.`,
        example: "brush-engine-v2.ts → brush-pigment-engine.ts",
      });
    }
  }
  if (BRAND_QUICK_RE.test(joined) || normSeg.includes("나노바나나")) { // naming-hygiene-allow-test
    for (const rule of BRAND_RULES) {
      if (rule.match(tok, normSeg, prevSegTokens)) {
        templates.push({
          scope,
          segmentPath,
          category: "competitor-brand",
          rule: rule.id,
          reason: `경쟁사·특정 제품 상표 연상 이름(${rule.id})은 파일·폴더명에 사용할 수 없습니다.`,
          example: rule.ex,
        });
      }
    }
  }
  return { templates: templates.length === 0 ? EMPTY_TEMPLATES : templates, tokens: tok };
}

function evaluateDirectoryChain(dirPath) {
  const cached = DIR_EVAL_CACHE.get(dirPath);
  if (cached !== undefined) return cached;
  const parentSlash = dirPath.lastIndexOf("/");
  let parentTemplates = EMPTY_TEMPLATES;
  let prevTokens = EMPTY_TOKENS;
  let seg = dirPath;
  if (parentSlash !== -1) {
    const parent = evaluateDirectoryChain(dirPath.slice(0, parentSlash));
    parentTemplates = parent.templates;
    prevTokens = parent.lastTokens;
    seg = dirPath.slice(parentSlash + 1);
  }
  const own = evaluateSegmentTemplates(seg, false, dirPath, prevTokens);
  const templates = own.templates.length === 0
    ? parentTemplates
    : parentTemplates.length === 0
      ? own.templates
      : [...parentTemplates, ...own.templates];
  const entry = { templates, lastTokens: own.tokens };
  if (DIR_EVAL_CACHE.size >= DIR_CACHE_LIMIT) DIR_EVAL_CACHE.clear();
  DIR_EVAL_CACHE.set(dirPath, entry);
  return entry;
}

export function checkPathHygiene(filePath, { isDirectory = false } = {}) {
  const normalized = normalizePath(filePath);
  if (isNormalizedExempt(normalized)) return [];

  let templates;
  if (isDirectory) {
    templates = evaluateDirectoryChain(normalized).templates;
  } else {
    const lastSlash = normalized.lastIndexOf("/");
    const dirState = lastSlash === -1 ? null : evaluateDirectoryChain(normalized.slice(0, lastSlash));
    const dirTemplates = dirState ? dirState.templates : EMPTY_TEMPLATES;
    const prevTokens = dirState ? dirState.lastTokens : EMPTY_TOKENS;
    const fileSeg = lastSlash === -1 ? normalized : normalized.slice(lastSlash + 1);
    const fileRes = evaluateSegmentTemplates(fileSeg, true, normalized, prevTokens);
    templates = fileRes.templates.length === 0
      ? dirTemplates
      : dirTemplates.length === 0
        ? fileRes.templates
        : [...dirTemplates, ...fileRes.templates];
  }
  if (templates.length === 0) return [];
  const hits = templates.map((tpl) => ({ file: normalized, ...tpl }));
  if (hits.length > 1) {
    hits.sort((a, b) => compareText(a.scope, b.scope) || compareText(a.segmentPath, b.segmentPath) || compareText(a.rule, b.rule));
  }
  return hits;
}

/** 기존 경로 전체 래칫과 별도로, 추가·이동되는 경로에 강화된 명명 기준을 적용한다. */
export function checkIntroducedPathHygiene(filePath) {
  const normalized = normalizePath(filePath);
  if (isIntroducedExempt(normalized)) return [];
  const skipGlobalHistoryCheck = isNormalizedExempt(normalized);
  const segments = normalized.split("/").map(normalizeUnicode);
  const tokens = segments.map((segment, index) => tokenizeSegment(index === segments.length - 1 ? stripFileExtension(segment) : segment));
  const hits = [];
  for (let index = 0; index < segments.length; index += 1) {
    const isFile = index === segments.length - 1;
    const segment = segments[index];
    const stem = isFile ? stripFileExtension(segment) : segment;
    const scope = isFile ? "file" : "directory";
    const segmentPath = normalized.split("/").slice(0, index + 1).join("/");
    const parentPath = segments.slice(0, index).join("/");
    const prevTokens = tokens[index - 1] ?? [];
    const segTokens = tokens[index];
    const androidQualifier = !isFile && ANDROID_RESOURCE_PARENT_PATTERN.test(parentPath)
      && ANDROID_RESOURCE_QUALIFIER_PATTERN.test(segment);
    const version = androidQualifier
      ? null
      : (findVersionName(segTokens, prevTokens, { introduced: true })
        ?? (skipGlobalHistoryCheck ? findVersionName(segTokens, prevTokens, { introduced: false }) : null));
    if (version && !(skipGlobalHistoryCheck && EXTERNAL_ACTION_VERSION_PATTERN.test(segment))) {
      hits.push({
        file: normalized, scope, segmentPath, category: "history-version", rule: "version-suffix",
        reason: `신규·이동 경로의 버전 접미사(${version}) 대신 기능 중심 이름을 사용하세요.`,
        example: "stroke-v10.ts → stroke-smoothing.ts",
      });
    }
    if (skipGlobalHistoryCheck) {
      for (const rule of HISTORY_RULES) {
        if (rule.match(segTokens, stem)) {
          hits.push({ file: normalized, scope, segmentPath, category: "history-version", rule: rule.id, reason: rule.reason, example: rule.ex });
        }
      }
      for (const rule of BRAND_RULES) {
        if (rule.match(segTokens, stem, prevTokens)) {
          hits.push({
            file: normalized, scope, segmentPath, category: "competitor-brand", rule: rule.id,
            reason: `경쟁사·특정 제품 상표 연상 이름(${rule.id})은 파일·폴더명에 사용할 수 없습니다.`, example: rule.ex,
          });
        }
      }
    }
    if (HYPHENATED_DATE_PATTERN.test(stem)) {
      hits.push({
        file: normalized, scope, segmentPath, category: "history-version", rule: "date-stamp",
        reason: "날짜 스탬프(YYYY-MM-DD)는 신규·이동 파일·폴더명에 넣을 수 없습니다.",
        example: "experiment-report.md → input-latency-metrics.md",
      });
    }
    if (segTokens.some((tok, idx) => tok === "track" && /^[a-z]$/u.test(segTokens[idx + 1] ?? "") && !TECHNICAL_TRACK_PREFIXES.has(segTokens[idx - 1] ?? ""))) {
      hits.push({
        file: normalized, scope, segmentPath, category: "history-version", rule: "track",
        reason: "작업 트랙 문자(track-a 등)는 신규·이동 파일·폴더명에 넣을 수 없습니다.",
        example: "track-a-migration.ts → roundtrip-migration-audit.ts",
      });
    }
    if (isCopyArtifact(segment, stem)) {
      hits.push({
        file: normalized, scope, segmentPath, category: "history-version", rule: "copy-artifact",
        reason: "편집기 사본·백업 파일명 대신 역할이 분명한 정본 이름을 사용하세요.",
        example: "StrokePanel copy.tsx → StrokePanel.tsx (이전 내용은 Git 이력으로 보존)",
      });
    }
    if (segment !== ".idea" && segTokens.some((tok) => INTRODUCED_VAGUE_IDEA_TOKENS.has(tok))) {
      hits.push({
        file: normalized, scope, segmentPath, category: "history-version", rule: "vague-idea",
        reason: "모호한 명칭(idea/ideas/ideator) 대신 구체적 도메인·역할 이름을 사용하세요.",
        example: "fresh-ideas-panel.tsx → editorial-remix-panel.tsx",
      });
    }
    const hypeToken = segTokens.find((tok) => INTRODUCED_MARKETING_HYPE_TOKENS.has(tok))
      ?? (hasPair(segTokens, "grand", "finale") ? "grand-finale" : null);
    if (hypeToken) {
      hits.push({
        file: normalized, scope, segmentPath, category: "history-version", rule: "marketing-hype",
        reason: `과장·마케팅 수식어(${hypeToken}) 대신 실제 기술·기능 이름을 사용하세요.`,
        example: "wasm64-supergap-hub → wasm64-runtime-scheduler",
      });
    }
  }
  return hits;
}

export function checkLineHygiene(filePath, lineNumber, lineText) {
  const normalized = normalizePath(filePath);
  if (!isInspectableCodeFile(normalized)) return [];
  if (isAllowMarkerEligibleFile(normalized) && lineText.includes(ALLOW_TEST_MARKER)) return [];
  const normLine = normalizeUnicode(lineText);
  const violations = [];

  const brandMatch = CONTENT_BRAND_PATTERN.exec(normLine);
  if (brandMatch) {
    violations.push({
      file: normalized, line: lineNumber, category: "content-hygiene", rule: "content-trademark", match: brandMatch[0],
      reason: `신규·변경 코드 줄에 금지된 상표/제품명("${brandMatch[0]}")이 포함되었습니다.`,
      example: '"3D 셰이퍼" → "3D 캐릭터 스컬프터", "나노바나나" → "이미지 생성 엔진"', // naming-hygiene-allow-test
    });
  }
  if (isBrushPresetDataFile(normalized)) {
    let matchedLabel = null;
    for (const m of normLine.matchAll(BRUSH_KEYED_LABEL_PATTERN)) {
      const val = m[3];
      if (!val.includes("/") && !SLUG_ID_PATTERN.test(val) && !NON_DISPLAY_LABEL_NOISE.test(val) && VERSION_TOKEN_IN_LABEL.test(val)) {
        matchedLabel = val;
        break;
      }
    }
    if (!matchedLabel) {
      for (const m of normLine.matchAll(BRUSH_MEDIA_NOUN_STANDALONE)) {
        const val = m[2];
        if (!val.includes("/") && !NON_DISPLAY_LABEL_NOISE.test(val)) { matchedLabel = val; break; }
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

export function unquoteGitPath(raw) {
  const trimmed = raw.replace(/\t$/u, "");
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return trimmed;
  const inner = trimmed.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] !== "\\") {
      for (const b of Buffer.from(inner[i], "utf8")) bytes.push(b);
      continue;
    }
    i += 1;
    const next = inner[i];
    if (next === undefined) break;
    if (next >= "0" && next <= "7" && /^[0-7]{3}$/u.test(inner.slice(i, i + 3))) {
      bytes.push(Number.parseInt(inner.slice(i, i + 3), 8));
      i += 2;
    } else {
      const esc = { "\\": 92, '"': 34, a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11 }[next];
      bytes.push(esc ?? next.charCodeAt(0));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function parseDiffGitDstPath(line) {
  const rest = line.slice("diff --git ".length);
  if (rest.endsWith('"')) {
    const quoted = [];
    for (let i = 0; i < rest.length; i += 1) {
      if (rest[i] !== '"') continue;
      let j = i + 1;
      while (j < rest.length && (rest[j] !== '"' || rest[j - 1] === "\\")) j += 1;
      quoted.push(rest.slice(i, j + 1));
      i = j;
    }
    const last = quoted.at(-1);
    if (last) {
      const decoded = unquoteGitPath(last);
      return decoded.startsWith("b/") ? normalizePath(decoded.slice(2)) : normalizePath(decoded);
    }
  }
  const mid = (rest.length - 5) / 2;
  if (Number.isInteger(mid) && mid > 0 && rest.startsWith("a/") && rest.slice(2 + mid, 5 + mid) === " b/" && rest.slice(2, 2 + mid) === rest.slice(5 + mid)) {
    return normalizePath(rest.slice(5 + mid));
  }
  const idx = rest.lastIndexOf(" b/");
  return idx >= 0 ? normalizePath(rest.slice(idx + 3)) : null;
}

export function parseUnifiedDiff(diffText) {
  const additions = [];
  const seenFiles = new Set();
  let currentFile = null;
  let currentLine = 0;
  let remOld = 0;
  let remNew = 0;

  for (const rawLine of diffText.split(/\r?\n/u)) {
    if (remOld > 0 || remNew > 0) {
      if (rawLine.startsWith("\\")) continue;
      if (rawLine.startsWith("+")) {
        if (currentFile) additions.push({ file: currentFile, line: currentLine, text: rawLine.slice(1) });
        currentLine += 1;
        remNew -= 1;
      } else if (rawLine.startsWith("-")) {
        remOld -= 1;
      } else if (rawLine.startsWith(" ")) {
        currentLine += 1;
        remOld -= 1;
        remNew -= 1;
      } else {
        return { additions, seenFiles, malformed: true };
      }
      continue;
    }
    if (rawLine.startsWith("diff --git ")) {
      currentFile = null;
      const dst = parseDiffGitDstPath(rawLine);
      if (dst) seenFiles.add(dst);
      continue;
    }
    if (rawLine.startsWith("+++ ")) {
      const target = unquoteGitPath(rawLine.slice(4));
      if (target === "/dev/null") { currentFile = null; continue; }
      currentFile = target.startsWith("b/") ? normalizePath(target.slice(2)) : normalizePath(target);
      seenFiles.add(currentFile);
      continue;
    }
    if (rawLine.startsWith("@@ ")) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(rawLine);
      if (!hunk) return { additions, seenFiles, malformed: true };
      remOld = hunk[1] === undefined ? 1 : Number.parseInt(hunk[1], 10);
      currentLine = Number.parseInt(hunk[2], 10);
      remNew = hunk[3] === undefined ? 1 : Number.parseInt(hunk[3], 10);
    }
  }
  return { additions, seenFiles, malformed: remOld > 0 || remNew > 0 };
}

export const parseStagedDiffAdditions = (diffText) => parseUnifiedDiff(diffText).additions;

export function deriveLegacyDirsFromFiles(files) {
  const dirs = new Set();
  for (const file of files) {
    for (const hit of checkPathHygiene(file)) {
      if (hit.scope === "directory") dirs.add(hit.segmentPath);
    }
  }
  return [...dirs].sort(compareText);
}

export function buildBaselineFromFiles(files) {
  const legacyFiles = [];
  const legacyDirSet = new Set();
  const categoryCounts = { "history-version": 0, "competitor-brand": 0 };
  const ruleCounts = {};
  const recordHits = (hits) => {
    for (const cat of new Set(hits.map((h) => h.category))) categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
    for (const hit of hits) ruleCounts[hit.rule] = (ruleCounts[hit.rule] ?? 0) + 1;
  };
  for (const file of [...new Set(files.map(normalizePath))].sort(compareText)) {
    const hits = checkPathHygiene(file);
    const fileHits = hits.filter((h) => h.scope === "file");
    for (const h of hits) if (h.scope === "directory") legacyDirSet.add(h.segmentPath);
    if (fileHits.length > 0) {
      legacyFiles.push(file);
      recordHits(fileHits);
    }
  }
  const legacyDirectories = [...legacyDirSet].sort(compareText);
  for (const dir of legacyDirectories) {
    const dirOwnHits = checkPathHygiene(dir, { isDirectory: true }).filter((h) => h.segmentPath === dir);
    recordHits(dirOwnHits);
  }
  return {
    schema: BASELINE_SCHEMA,
    note: BASELINE_NOTE,
    totalLegacyFiles: legacyFiles.length,
    totalLegacyDirectories: legacyDirectories.length,
    categoryCounts,
    ruleCounts: Object.fromEntries(Object.entries(ruleCounts).sort(([a], [b]) => compareText(a, b))),
    legacyDirectories,
    legacyFiles,
  };
}

function assertNormalizedSortedUnique(list, label, fail) {
  if (!Array.isArray(list) || list.some((x) => typeof x !== "string")) fail(`${label}는 문자열 배열이어야 합니다.`);
  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    if (!entry || entry.startsWith("/") || entry.split("/").includes("..") || normalizePath(entry) !== entry) {
      fail(`${label}에 정규화되지 않은 경로가 있습니다: ${entry}`);
    }
    if (i > 0 && compareText(list[i - 1], entry) >= 0) fail(`${label}가 정렬되지 않았거나 중복 항목이 있습니다: ${entry}`);
  }
}

export function validateBaseline(raw, { allowLegacySchema1 = false, skipRuleRecheck = false } = {}) {
  const fail = (detail) => { throw new BaselineError(`네이밍 래칫 기준선 형식 오류: ${detail}`); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("JSON 객체가 아닙니다.");
  if (raw.schema !== BASELINE_SCHEMA) fail(`schema는 ${BASELINE_SCHEMA} 이어야 합니다.`);
  assertNormalizedSortedUnique(raw.legacyFiles, "legacyFiles", fail);
  if (!Number.isInteger(raw.totalLegacyFiles) || raw.totalLegacyFiles !== raw.legacyFiles.length) fail("totalLegacyFiles가 legacyFiles 길이와 불일치합니다.");
  if (!raw.categoryCounts || typeof raw.categoryCounts !== "object" || Array.isArray(raw.categoryCounts)) fail("categoryCounts 객체가 필요합니다.");
  if (allowLegacySchema1 && raw.legacyDirectories === undefined) return raw;

  assertNormalizedSortedUnique(raw.legacyDirectories, "legacyDirectories", fail);
  if (!Number.isInteger(raw.totalLegacyDirectories) || raw.totalLegacyDirectories !== raw.legacyDirectories.length) {
    fail("totalLegacyDirectories가 legacyDirectories 길이와 불일치합니다.");
  }
  if (!skipRuleRecheck) {
    for (const file of raw.legacyFiles) {
      if (!checkPathHygiene(file).some((h) => h.scope === "file")) fail(`legacyFiles에 더 이상 파일명 위반이 아닌 항목이 있습니다: ${file}`);
    }
    for (const dir of raw.legacyDirectories) {
      if (!checkPathHygiene(dir, { isDirectory: true }).some((h) => h.segmentPath === dir)) fail(`legacyDirectories에 더 이상 위반이 아닌 디렉터리가 있습니다: ${dir}`);
    }
  }
  return raw;
}

function collectPresentAncestors(files, targetDirSet) {
  const present = new Set();
  if (targetDirSet.size === 0) return present;
  for (const file of files) {
    let slash = file.indexOf("/");
    while (slash !== -1) {
      const prefix = file.slice(0, slash);
      if (targetDirSet.has(prefix)) present.add(prefix);
      slash = file.indexOf("/", slash + 1);
    }
  }
  return present;
}

export function evaluatePaths({ files, legacySet, legacyDirSet, introducedFiles = [], contentViolations = [], includeTightenable = true }) {
  const pathViolations = [];
  const presentLegacyFiles = new Set();
  const uniqueFiles = [...new Set(files.map(normalizePath))].sort(compareText);
  const presentLegacyDirs = collectPresentAncestors(uniqueFiles, legacyDirSet);
  for (const file of uniqueFiles) {
    for (const hit of checkPathHygiene(file)) {
      if (hit.scope === "file") {
        if (legacySet.has(file)) presentLegacyFiles.add(file);
        else pathViolations.push(hit);
      } else if (legacyDirSet.has(hit.segmentPath)) {
        presentLegacyDirs.add(hit.segmentPath);
      } else {
        pathViolations.push(hit);
      }
    }
  }
  const presentFiles = new Set(uniqueFiles);
  for (const file of [...new Set(introducedFiles.map(normalizePath))].sort(compareText)) {
    if (presentFiles.has(file)) pathViolations.push(...checkIntroducedPathHygiene(file));
  }
  const tightenable = includeTightenable
    ? [
        ...[...legacySet].filter((f) => !presentLegacyFiles.has(f)),
        ...[...legacyDirSet].filter((d) => !presentLegacyDirs.has(d)),
      ].sort(compareText)
    : [];
  return {
    violations: [...pathViolations, ...contentViolations],
    pathViolations,
    contentViolations,
    tightenable,
    summary: {
      scannedFiles: uniqueFiles.length,
      legacyBaselineFiles: legacySet.size,
      legacyBaselineDirectories: legacyDirSet.size,
      legacyPresentFiles: presentLegacyFiles.size,
      legacyPresentDirectories: presentLegacyDirs.size,
      tightenableItems: tightenable.length,
      newPathViolations: pathViolations.length,
      contentViolations: contentViolations.length,
    },
  };
}

export function tightenBaseline({ baseline, currentFiles }) {
  const legacySet = new Set(baseline.legacyFiles.map(normalizePath));
  const legacyDirSet = new Set((baseline.legacyDirectories ?? deriveLegacyDirsFromFiles(baseline.legacyFiles)).map(normalizePath));
  const evalResult = evaluatePaths({ files: currentFiles, legacySet, legacyDirSet });
  if (evalResult.pathViolations.length > 0) {
    throw new RefusedError(`--tighten 은 신규 위반이 있는 상태에서 실행할 수 없습니다(신규 위반 ${evalResult.pathViolations.length}건). 먼저 신규 파일·폴더명을 기능 중심으로 수정하세요.`);
  }
  const uniqueCurrent = [...new Set(currentFiles.map(normalizePath))].sort(compareText);
  const currentSet = new Set(uniqueCurrent);
  const presentDirs = collectPresentAncestors(uniqueCurrent, legacyDirSet);
  const keptFiles = baseline.legacyFiles.filter((f) => currentSet.has(f) && checkPathHygiene(f).some((h) => h.scope === "file"));
  const keptDirs = [...legacyDirSet].filter((dir) => presentDirs.has(dir) && checkPathHygiene(dir, { isDirectory: true }).some((h) => h.segmentPath === dir)).sort(compareText);

  const categoryCounts = { "history-version": 0, "competitor-brand": 0 };
  const ruleCounts = {};
  const tally = (hits) => {
    for (const cat of new Set(hits.map((h) => h.category))) categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
    for (const hit of hits) ruleCounts[hit.rule] = (ruleCounts[hit.rule] ?? 0) + 1;
  };
  for (const file of keptFiles) tally(checkPathHygiene(file).filter((h) => h.scope === "file"));
  for (const dir of keptDirs) tally(checkPathHygiene(dir, { isDirectory: true }).filter((h) => h.segmentPath === dir));

  const keptFileSet = new Set(keptFiles);
  const keptDirSet = new Set(keptDirs);
  const nextBaseline = {
    schema: BASELINE_SCHEMA,
    note: BASELINE_NOTE,
    totalLegacyFiles: keptFiles.length,
    totalLegacyDirectories: keptDirs.length,
    categoryCounts,
    ruleCounts: Object.fromEntries(Object.entries(ruleCounts).sort(([a], [b]) => compareText(a, b))),
    legacyDirectories: keptDirs,
    legacyFiles: keptFiles,
  };
  const dropped = [
    ...baseline.legacyFiles.filter((f) => !keptFileSet.has(f)),
    ...[...legacyDirSet].filter((d) => !keptDirSet.has(d)),
  ].sort(compareText);
  return { baseline: nextBaseline, dropped };
}
