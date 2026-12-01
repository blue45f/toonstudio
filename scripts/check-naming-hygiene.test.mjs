import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createRepository, git, runCli, writeTree } from "./lib/code-structure-gates-test-support.mjs";
import {
  BASELINE_SCHEMA,
  BaselineError,
  DEFAULT_BASELINE,
  ROOT,
  UsageError,
  checkLineHygiene,
  checkPathHygiene,
  parseArguments,
  parseStagedDiffAdditions,
  validateBaseline,
} from "./check-naming-hygiene.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const SCRIPT = fileURLToPath(new URL("./check-naming-hygiene.mjs", import.meta.url));

function commitAll(root, message = "초기 커밋") {
  git(root, ["config", "user.name", "Test Bot"]);
  git(root, ["config", "user.email", "test@example.com"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "--quiet", "--no-verify", "-m", message]);
}

test("규칙 A: 이력·웨이브·트랙·단계·스프린트·세대·날짜·버전 파일/폴더명을 차단한다", () => {
  const cases = [
    ["apps/web/src/domains/creator/wave140-tile-budget.ts", "wave"],
    ["apps/web/src/domains/creator/StudioWave100Panel.tsx", "wave"],
    ["apps/web/src/domains/creator/studio-wave-2.ts", "wave"],
    ["scripts/track30-deploy-gate.mjs", "track"],
    ["scripts/track-12-audit.mjs", "track"],
    ["apps/web/src/domains/creator/phase2-balloon-adapter.ts", "phase"],
    ["apps/web/src/domains/creator/StudioPhase6Suite.tsx", "phase"],
    ["apps/web/src/domains/learn/sprint-12-planner.ts", "sprint"],
    ["apps/web/src/domains/creator/nextgen-brush-preview.tsx", "nextgen"],
    ["apps/web/src/domains/creator/StudioNextGenPanel.tsx", "nextgen"],
    ["apps/web/src/domains/creator/studio-assets-20260913.ts", "date-stamp"],
    ["apps/web/src/domains/creator/brush-engine-v2.ts", "version-suffix"],
    ["apps/web/src/domains/creator/pose-v3/panel.tsx", "version-suffix"],
    ["scripts/generate_props_v5.py", "version-suffix"],
    ["apps/web/src/domains/creator/StudioBrushV6Workbench.tsx", "version-suffix"],
  ];
  for (const [filePath, expectedRule] of cases) {
    const hits = checkPathHygiene(filePath);
    assert.ok(hits.some((h) => h.category === "history-version" && h.rule === expectedRule), `${filePath} -> ${expectedRule}`);
  }
});

test("규칙 A 예외: 마이그레이션·문서·정적 에셋·외부 액션·표준 프로토콜과 일반 영단어는 허용한다", () => {
  const allowed = [
    "apps/api/src/platform/database/migrations/20260908_add_profile_v2.sql",
    "apps/api/src/platform/database/migration-archive/20250101_legacy_v3.sql",
    "docs/architecture/studio-v3-20260924.md",
    "apps/web/public/assets/3d/environments/refined-v6/scene.glb",
    "data/asset-releases/20260913-v2/manifest.json",
    ".github/actions/checkout@v4/action.yml",
    "apps/web/src/shared/lib/rfc9842-zstd-dict.ts",
    "apps/api/src/modules/auth/oauth2-pkce.ts",
    "apps/api/src/http/http2-http3-transport.ts",
    "apps/web/src/domains/creator/webgl2-fallback.ts",
    "apps/web/src/shared/styles/css3-layout.css",
    "apps/web/src/domains/creator/export/epub3-writer.ts",
    "scripts/es2024-compat-check.mjs",
    "apps/api/src/shared/sha256-digest.ts",
    "apps/web/src/domains/creator/live/p2p-sync-client.ts",
    "apps/web/src/domains/creator/canvas-2d-and-3d-camera.ts",
    "packages/studio-core/src/float32-int64-buffer.ts",
    "packages/studio-core/src/wasm64-memory-arena.ts",
    "apps/web/src/shared/html5-drag-bridge.ts",
    "apps/api/src/search/fts5-tokenizer.ts",
    "apps/web/src/domains/creator/export/mp4-muxer.ts",
    "apps/web/src/domains/creator/audio-waveform.ts",
    "apps/web/src/domains/creator/audio-track-mixer.ts",
    "apps/web/src/domains/creator/shader-phase-shift.ts",
  ];
  for (const filePath of allowed) {
    assert.deepEqual(checkPathHygiene(filePath), [], `오탐 발생: ${filePath}`);
  }
});

test("규칙 B: 경쟁사·특정 제품 상표 파일/폴더명을 차단하고 canvas·HTTP CSP·표준 포맷은 허용한다", () => {
  const blocked = [
    ["apps/web/src/domains/creator/ai/nanobanana-generator.ts", "nano-banana"], // naming-hygiene-allow-test
    ["apps/web/src/domains/creator/ai/nano-banana-client.ts", "nano-banana"], // naming-hygiene-allow-test
    ["apps/web/src/domains/creator/ai/나노바나나-프리셋.ts", "nano-banana"], // naming-hygiene-allow-test
    ["apps/web/src/domains/creator/shapr-extrude.ts", "shaper"],
    ["apps/web/src/domains/creator/StudioCharacterShaper.tsx", "shaper"],
    ["apps/web/src/domains/creator/drawing/procreate-streamline.ts", "procreate"],
    ["apps/web/src/domains/creator/drawing/StudioClipStudioPanel.tsx", "clip-studio"],
    ["apps/web/src/domains/creator/brush/StudioCspBrushPanel.tsx", "csp"],
    ["apps/web/src/domains/creator/filter/photoshop-layer-styles.ts", "photoshop"],
    ["apps/web/src/domains/creator/bg3d/sketchup-direct-modeling.ts", "sketchup"],
    ["apps/web/src/domains/creator/sculpt/zbrush-clay-kernel.ts", "zbrush"],
    ["apps/web/src/domains/creator/rig/live2d-mesh-deformer.ts", "live2d"],
    ["apps/web/src/domains/creator/StudioFigmaDesignPanel.tsx", "figma"],
    ["apps/web/src/domains/creator/ai/canva-magic-studio.ts", "canva"],
    ["apps/web/src/domains/creator/production-hub/ProductionNotionWiki.tsx", "notion"],
    ["apps/web/src/domains/creator/virtual-space/gather-room.ts", "gather"],
    ["apps/web/src/domains/creator/virtual-space/zep-plaza.ts", "zep"],
    ["apps/web/src/domains/creator/virtual-space/sowork-desk.ts", "sowork"],
    ["apps/web/src/domains/creator/planning/PlotrStoryWorkbench.tsx", "plotr"],
    ["apps/web/src/domains/creator/review/StudioCrecoCollabViewer.tsx", "creco"],
    ["apps/web/src/domains/creator/studio-shell/TooningSection.tsx", "tooning"],
    ["apps/web/src/domains/creator/ai/gentoon-generator.ts", "gentoon"],
    ["apps/web/src/domains/creator/ai/midjourney-prompt.ts", "midjourney"],
    ["apps/web/src/domains/creator/ai/dall-e-adapter.ts", "dall-e"],
    ["apps/web/src/domains/creator/video/sora-clip-bridge.ts", "sora"],
    ["apps/web/src/domains/creator/video/kling-motion-driver.ts", "kling"],
  ];
  for (const [filePath, expectedRule] of blocked) {
    const hits = checkPathHygiene(filePath);
    assert.ok(hits.some((h) => h.category === "competitor-brand" && h.rule === expectedRule), `${filePath} -> ${expectedRule}`);
  }

  const allowed = [
    "apps/web/src/domains/creator/canvas/StudioCanvasViewport.tsx",
    "apps/web/src/domains/creator/canvaskit-quality-worker.ts",
    "scripts/verify-static-csp.mjs",
    "apps/api/src/http/csp-header-builder.ts",
    "apps/api/src/security/content-security-csp.ts",
    "apps/web/src/domains/creator/analytics/AnalyticsPanel.tsx",
    "packages/studio-format-gateway/src/psd-parser.ts",
    "packages/studio-format-gateway/src/clip-archive-reader.ts",
    "packages/studio-format-gateway/src/skp-mesh-importer.ts",
    "packages/studio-format-gateway/src/vrm-glb-gltf-fbx-obj-io.ts",
    "packages/studio-format-gateway/src/svg-pdf-exr-exporter.ts",
  ];
  for (const filePath of allowed) {
    assert.deepEqual(checkPathHygiene(filePath), [], `오탐 발생: ${filePath}`);
  }
});

test("규칙 C: 신규 본문 상표·버전 브러시명을 차단하고 정상 질감명·SVG·테스트 예외 주석은 허용한다", () => {
  const brushFile = "apps/web/src/domains/creator/brush/rough-pencil-presets.ts";
  const uiFile = "apps/web/src/domains/creator/ui/generator-panel.tsx";

  assert.equal(checkLineHygiene(uiFile, 12, 'const provider = "nanobanana";')[0]?.rule, "content-trademark"); // naming-hygiene-allow-test
  assert.equal(checkLineHygiene(uiFile, 13, 'const title = "나노바나나 생성기";')[0]?.rule, "content-trademark"); // naming-hygiene-allow-test
  assert.equal(checkLineHygiene(uiFile, 14, 'const title = "3D 셰이퍼 열기";')[0]?.rule, "content-trademark"); // naming-hygiene-allow-test
  assert.equal(checkLineHygiene(brushFile, 20, '  label: "연필 V5",')[0]?.rule, "brush-version-label");
  assert.equal(checkLineHygiene(brushFile, 21, '  name: "Ink V2",')[0]?.rule, "brush-version-label");
  assert.equal(checkLineHygiene(brushFile, 22, 'const presets = ["거친 잉크 V3"];')[0]?.rule, "brush-version-label");

  assert.deepEqual(checkLineHygiene(brushFile, 23, '  label: "거친 4B 연필",'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 24, '  path: "M0 0 L10 10 V5 H2",'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 25, '  endpoint: "/api/v2/presets",'), []);
  assert.deepEqual(
    checkLineHygiene(uiFile, 30, 'const fixture = "3D 셰이퍼"; // naming-hygiene-allow-test'), // naming-hygiene-allow-test
    [],
  );
  assert.deepEqual(
    checkLineHygiene(brushFile, 31, 'label: "연필 V5", // naming-hygiene-allow-test'), // naming-hygiene-allow-test
    [],
  );
});

test("staged diff 파서는 추가된 + 줄과 정확한 줄 번호만 추출한다", () => {
  const diff = [
    "diff --git a/apps/web/src/brush/pen-presets.ts b/apps/web/src/brush/pen-presets.ts",
    "--- a/apps/web/src/brush/pen-presets.ts",
    "+++ b/apps/web/src/brush/pen-presets.ts",
    "@@ -10,1 +10,2 @@",
    '-  label: "옛날 이름",',
    '+  label: "연필 V5",',
    '+  tip: "질감",',
  ].join("\n");
  assert.deepEqual(parseStagedDiffAdditions(diff), [
    { file: "apps/web/src/brush/pen-presets.ts", line: 10, text: '  label: "연필 V5",' },
    { file: "apps/web/src/brush/pen-presets.ts", line: 11, text: '  tip: "질감",' },
  ]);
});

test("래칫 CLI 전 과정: 기준선 생성, 레거시 허용, 신규 경로/본문 차단, --tighten 단조 감소", (t) => {
  const root = createRepository(t, {
    "apps/web/src/legacy-wave12-tile.ts": 'export const legacy = "3D 셰이퍼";\n', // naming-hygiene-allow-test
    "apps/web/src/StudioFigmaDesignPanel.tsx": "export const panel = 1;\n",
    "apps/web/src/tile-streaming-budget.ts": "export const budget = 1;\n",
    "apps/web/src/brush/pencil-presets.ts": 'export const pencil = { label: "거친 4B 연필" };\n',
  });
  commitAll(root);

  const init = runCli(SCRIPT, root, ["--init-baseline", "--json"]);
  assert.equal(init.status, 0, init.output);
  const initJson = JSON.parse(init.stdout);
  assert.equal(initJson.totalLegacyFiles, 2);
  assert.deepEqual(initJson.categoryCounts, { "history-version": 1, "competitor-brand": 1 });

  // 기존 기준선이 있을 때 --init-baseline 재실행(상향 시도)은 거부된다.
  const reInit = runCli(SCRIPT, root, ["--init-baseline"]);
  assert.equal(reInit.status, 1, reInit.output);

  // 기준선 커밋 후 --all 통과
  commitAll(root, "기준선 기록");
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 0);

  // 기존 레거시 파일을 수정(본문 금지어 추가 없이)해도 --staged 통과
  writeTree(root, { "apps/web/src/StudioFigmaDesignPanel.tsx": "export const panel = 2;\n" });
  git(root, ["add", "apps/web/src/StudioFigmaDesignPanel.tsx"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  commitAll(root, "레거시 파일 정상 수정");

  // 신규 위반 파일 추가 시 --staged 와 --all 모두 즉시 종료 코드 1 차단 + 한국어 안내
  writeTree(root, { "apps/web/src/wave140-tile-budget.ts": "export const n = 1;\n" });
  git(root, ["add", "apps/web/src/wave140-tile-budget.ts"]);
  const blockedStaged = runCli(SCRIPT, root, ["--staged"]);
  assert.equal(blockedStaged.status, 1);
  assert.match(blockedStaged.output, /tile-streaming-budget\.ts/u);
  assert.match(blockedStaged.output, /AGENTS\.md §6/u);

  const blockedAllJson = runCli(SCRIPT, root, ["--all", "--json"]);
  assert.equal(blockedAllJson.status, 1);
  assert.equal(JSON.parse(blockedAllJson.stdout).ok, false);

  // 신규 위반 상태에서는 --tighten 거부
  assert.equal(runCli(SCRIPT, root, ["--tighten"]).status, 1);

  // 신규 위반 파일 제거 후 브러시 버전 표시명 스테이징 차단 검증
  git(root, ["rm", "-f", "--quiet", "apps/web/src/wave140-tile-budget.ts"]);
  writeTree(root, {
    "apps/web/src/brush/pencil-presets.ts": 'export const pencil = { label: "연필 V5" };\n',
  });
  git(root, ["add", "apps/web/src/brush/pencil-presets.ts"]);
  const blockedBrush = runCli(SCRIPT, root, ["--staged", "--json"]);
  assert.equal(blockedBrush.status, 1);
  const brushPayload = JSON.parse(blockedBrush.stdout);
  assert.equal(brushPayload.contentViolations[0]?.rule, "brush-version-label");

  // 정상 질감명으로 복구 후 레거시 1개 정리 -> --tighten 단조 감소 검증
  writeTree(root, {
    "apps/web/src/brush/pencil-presets.ts": 'export const pencil = { label: "부드러운 2B 연필" };\n',
  });
  git(root, ["add", "apps/web/src/brush/pencil-presets.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  commitAll(root, "브러시 표시명 개선");

  rmSync(path.join(root, "apps/web/src/legacy-wave12-tile.ts"));
  git(root, ["add", "-A"]);
  const tightened = runCli(SCRIPT, root, ["--tighten", "--json"]);
  assert.equal(tightened.status, 0, tightened.output);
  const tightenedJson = JSON.parse(tightened.stdout);
  assert.equal(tightenedJson.droppedCount, 1);
  assert.equal(tightenedJson.totalLegacyFiles, 1);

  const savedBaseline = JSON.parse(readFileSync(path.join(root, DEFAULT_BASELINE), "utf8"));
  assert.deepEqual(savedBaseline.legacyFiles, ["apps/web/src/StudioFigmaDesignPanel.tsx"]);

  // 정리된 레거시 이름으로 되돌리면 이제 신규 위반으로 차단된다.
  writeFileSync(path.join(root, "apps/web/src/legacy-wave12-tile.ts"), "export const x = 1;\n");
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 1);
});

test("CLI 옵션 검증과 기준선 스키마 검증은 잘못된 입력을 거부한다", () => {
  assert.throws(() => parseArguments(["--staged", "--all"]), UsageError);
  assert.throws(() => parseArguments(["--tighten", "--init-baseline"]), UsageError);
  assert.throws(() => parseArguments(["--all", "--dry-run"]), UsageError);
  assert.throws(() => parseArguments(["--unknown"]), UsageError);

  const valid = {
    schema: BASELINE_SCHEMA,
    totalLegacyFiles: 1,
    categoryCounts: { "history-version": 1, "competitor-brand": 0 },
    legacyFiles: ["a-v2.ts"],
  };
  assert.doesNotThrow(() => validateBaseline(valid));
  for (const broken of [null, [], { ...valid, schema: "bad" }, { ...valid, totalLegacyFiles: 9 }, { ...valid, legacyFiles: "a" }]) {
    assert.throws(() => validateBaseline(broken), BaselineError);
  }
});

test("실저장소 전체 스캔(--all)이 현재 기준선과 일치하며 통과한다", () => {
  const result = runCli(SCRIPT, ROOT, ["--all", "--json"]);
  assert.equal(result.status, 0, result.output);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.summary.newPathViolations, 0);
  assert.equal(payload.summary.contentViolations, 0);
  assert.ok(payload.summary.legacyBaselineFiles > 0);
});
