import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createRepository, git, isolatedEnvironment, runCli, writeTree } from "./lib/code-structure-gates-test-support.mjs";
import {
  BASELINE_SCHEMA,
  BaselineError,
  DEFAULT_BASELINE,
  ROOT,
  UsageError,
  checkIntroducedPathHygiene,
  checkLineHygiene,
  checkPathHygiene,
  parseArguments,
  parseStagedDiffAdditions,
  parseUnifiedDiff,
  unquoteGitPath,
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

function createNamingRepository(t, files) {
  const root = createRepository(t, files);
  git(root, ["branch", "-M", "main"]);
  commitAll(root);
  const initialized = runCli(SCRIPT, root, ["--init-baseline"]);
  assert.equal(initialized.status, 0, initialized.output);
  commitAll(root, "기준선 커밋");
  return root;
}

test("규칙 A + #4/#5/#9/#10: 이력·버전·접합·유니코드 우회를 차단하고 일반 영단어·표준 API/규격 경로는 허용한다", () => {
  const blocked = [
    ["apps/web/src/domains/creator/wave140-tile-budget.ts", "wave"],
    ["apps/web/src/domains/creator/StudioWave100Panel.tsx", "wave"],
    ["apps/web/src/domains/creator/studio-wave-2.ts", "wave"],
    ["apps/web/src/domains/creator/wave140tile.ts", "wave"],
    ["apps/web/src/domains/legal/technology/engineering-atlas-drawing-waves5to24-craft.ts", "wave"],
    ["apps/web/src/domains/creator/스튜디오-웨이브3-패널.tsx", "wave"],
    ["apps/web/src/domains/creator/웨이브-4/engine.ts", "wave"],
    ["apps/web/src/domains/creator/virtual-space/three/studio-virtual-space-three-phase2-5.test.ts", "phase"],
    ["apps/web/src/domains/creator/hybrid-dcc/studio-hybrid-dcc-wave.gating.test.ts", "wave"],
    ["scripts/audit-wave-live-wiring.mjs", "wave"],
    ["apps/web/src/domains/creator/milestone3-report.ts", "milestone"],
    ["apps/web/src/domains/creator/iteration-4-solver.ts", "iteration"],
    ["apps/web/src/domains/creator/round2-qa-check.ts", "round"],
    ["scripts/track30-deploy-gate.mjs", "track"],
    ["scripts/track-12-audit.mjs", "track"],
    ["apps/web/src/domains/creator/phase2-balloon-adapter.ts", "phase"],
    ["apps/web/src/domains/creator/StudioPhase6Suite.tsx", "phase"],
    ["apps/web/src/domains/learn/sprint-12-planner.ts", "sprint"],
    ["apps/web/src/domains/creator/nextgen-brush-preview.tsx", "nextgen"],
    ["apps/web/src/domains/creator/next gen.ts", "nextgen"],
    ["apps/web/src/domains/creator/studio-assets-20260913.ts", "date-stamp"],
    ["apps/web/src/domains/creator/brush-engine-v2.ts", "version-suffix"],
    ["apps/web/src/domains/creator/brushv2.ts", "version-suffix"],
    ["apps/web/src/domains/creator/brush/v2/engine.ts", "version-suffix"],
    ["apps/web/src/domains/creator/pose-v3/panel.tsx", "version-suffix"],
    ["apps/web/src/domains/creator/StudioBrushV6Workbench.tsx", "version-suffix"],
  ];
  for (const [filePath, expectedRule] of blocked) {
    const hits = checkPathHygiene(filePath);
    assert.ok(hits.some((h) => h.category === "history-version" && h.rule === expectedRule), `${filePath} -> ${expectedRule}`);
  }

  const allowed = [
    "apps/api/src/platform/database/migrations/20260908_add_profile_v2.sql",
    "apps/api/src/platform/database/migration-archive/20250101_legacy_v3.sql",
    "docs/architecture/studio-v3-20260924.md",
    "apps/web/public/assets/3d/environments/refined-v6/scene.glb",
    "data/asset-releases/20260913-v2/manifest.json",
    ".github/actions/checkout@v4/action.yml",
    "apps/api/src/api/v2/users.ts",
    "apps/api/src/routes/v2/health.ts",
    "apps/api/src/schema/v3/event.ts",
    "apps/api/src/oauth/v2/token.ts",
    "packages/studio-format-gateway/src/gltf-v2-loader.ts",
    "apps/api/src/openapi-v3-spec.ts",
    "apps/api/src/storage/AwsSigV4Signer.ts",
    "apps/web/src/domains/creator/assets/korean-ppocrv5-mobile-rec.onnx",
    "apps/web/src/domains/creator/assets/depth-anything-v2-small-q4f16.onnx",
    "apps/web/src/domains/creator/assets/depth-anything-v2-small-q4f16.LICENSE.md",
    "apps/web/src/shared/lib/rfc9842-zstd-dict.ts",
    "apps/api/src/http/http2-http3-transport.ts",
    "apps/web/src/domains/creator/webgl2-fallback.ts",
    "apps/web/src/domains/creator/sine-wave.ts",
    "apps/web/src/domains/play/SketchSprint.tsx",
    "apps/web/src/domains/creator/audio-track-2.ts",
    "apps/web/src/domains/creator/render-phase-1.ts",
    "apps/web/src/domains/creator/audio-waveform.ts",
    "apps/web/src/domains/creator/filter/studio-filter-gallery-wave-gradation.ts",
    "apps/web/src/domains/creator/scene-3d/studio-asset3d-pbr-jfa-wave-engine.ts",
  ];
  for (const filePath of allowed) {
    assert.deepEqual(checkPathHygiene(filePath), [], `오탐 발생: ${filePath}`);
  }
});

test("규칙 B + #4/#5/#9/#11: PascalCase·접합·유니코드·구분자 상표 우회를 차단하고 일반어·HTTP CSP·확장자는 허용한다", () => {
  const blocked = [
    ["apps/web/src/domains/creator/ai/nanobanana-generator.ts", "nano-banana"], // naming-hygiene-allow-test
    ["apps/web/src/domains/creator/ai/nano\u200Bbanana.ts", "nano-banana"], // naming-hygiene-allow-test
    ["apps/web/src/domains/creator/ai/나노바나나-프리셋.ts", "nano-banana"], // naming-hygiene-allow-test
    ["apps/web/src/domains/creator/Live2DRigEngine.tsx", "live2d"],
    ["apps/web/src/domains/creator/live~2d.ts", "live2d"],
    ["apps/web/src/domains/creator/Shapr3DPanel.tsx", "shaper"],
    ["apps/web/src/domains/creator/StudioCharacterShaper.tsx", "shaper"],
    ["apps/web/src/domains/creator/drawing/procreate-streamline.ts", "procreate"],
    ["apps/web/src/domains/creator/drawing/StudioClipStudioPanel.tsx", "clip-studio"],
    ["apps/web/src/domains/creator/brush/StudioCspBrushPanel.tsx", "csp"],
    ["apps/web/src/csp-policy/StudioCspBrushPanel.tsx", "csp"],
    ["apps/web/src/domains/creator/filter/photoshoplike.ts", "photoshop"],
    ["apps/web/src/domains/creator/bg3d/sketchup-direct-modeling.ts", "sketchup"],
    ["apps/web/src/domains/creator/sculpt/z+brush.ts", "zbrush"],
    ["apps/web/src/domains/creator/ｆｉｇｍａ-panel.ts", "figma"],
    ["apps/web/src/domains/creator/ai/canva-magic-studio.ts", "canva"],
    ["apps/web/src/domains/creator/production-hub/ProductionNotionWiki.tsx", "notion"],
    ["apps/web/src/domains/creator/virtual-space/gather-virtual-room.ts", "gather"],
    ["apps/web/src/domains/creator/virtual-space/zep-plaza-stage.ts", "zep"],
    ["apps/web/src/domains/creator/virtual-space/so work.ts", "sowork"],
    ["apps/web/src/domains/creator/planning/PlotrStoryWorkbench.tsx", "plotr"],
    ["apps/web/src/domains/creator/review/StudioCrecoCollabViewer.tsx", "creco"],
    ["apps/web/src/domains/creator/studio-shell/TooningSection.tsx", "tooning"],
    ["apps/web/src/domains/creator/ai/gentoon-generator.ts", "gentoon"],
    ["apps/web/src/domains/creator/ai/mid journey.ts", "midjourney"],
    ["apps/web/src/domains/creator/ai/dall-e-adapter.ts", "dall-e"],
    ["apps/web/src/domains/creator/video/sora-video-bridge.ts", "sora"],
    ["apps/web/src/domains/creator/video/kling-motion-driver.ts", "kling"],
    ["apps/web/src/domains/creator/brush/medibang-cloud-sync.ts", "medibang"],
    ["apps/web/src/domains/creator/brush/ibis-paint-preset.ts", "ibispaint"],
    ["apps/web/src/domains/creator/import/adobe-illustrator-importer.ts", "adobe-illustrator"],
    ["apps/web/src/domains/creator/ai/ideogram-poster-gen.ts", "ideogram"],
    ["apps/web/src/domains/creator/ai/recraft-vector-gen.ts", "recraft"],
    ["apps/web/src/domains/creator/video/hailuo-video-adapter.ts", "hailuo"],
    ["apps/web/src/domains/creator/video/runway-video-adapter.ts", "runway"],
    ["apps/web/src/domains/creator/ai/adobe-firefly-bridge.ts", "firefly"],
  ];
  for (const [filePath, expectedRule] of blocked) {
    const hits = checkPathHygiene(filePath);
    assert.ok(hits.some((h) => h.category === "competitor-brand" && h.rule === expectedRule), `${filePath} -> ${expectedRule}`);
  }

  const allowed = [
    "apps/web/src/domains/creator/canvas/StudioCanvasViewport.tsx",
    "apps/web/src/domains/creator/canvaskit-quality-worker.ts",
    "scripts/verify-static-illustration.mjs",
    "apps/api/src/security/csp.ts",
    "apps/api/src/http/helmet-csp.ts",
    "apps/api/src/http/csp-builder.ts",
    "apps/api/src/http/csp-headers.ts",
    "apps/web/src/domains/creator/analytics/AnalyticsPanel.tsx",
    "apps/web/src/shared/scatter-gather.ts",
    "apps/web/src/shared/basic-notion-helper.ts",
    "apps/web/src/shared/sora-font-loader.ts",
    "apps/web/src/domains/creator/lighting/firefly-glow-particle.ts",
    "apps/web/src/domains/creator/guides/webtoon-illustrator-guide.ts",
    "tests/fixtures/sample.procreate",
    "packages/studio-format-gateway/src/psd-parser.ts",
    "packages/studio-format-gateway/src/clip-archive-reader.ts",
    "packages/studio-format-gateway/src/skp-mesh-importer.ts",
  ];
  for (const filePath of allowed) {
    assert.deepEqual(checkPathHygiene(filePath), [], `오탐 발생: ${filePath}`);
  }
});

test("신규 경로 보완 규칙은 첫 버전·복수 자리 버전·사본을 막고 실제 규격과 기능명은 유지한다", () => {
  const blockedVersions = [
    "apps/web/src/stroke-v0.ts",
    "apps/web/src/stroke-v1.ts",
    "apps/web/src/stroke-v10.ts",
    "apps/web/src/strokev123.ts",
    "apps/web/src/StrokeV31Panel.tsx",
    "apps/web/src/brush-v10/stroke.ts",
    "apps/web/src/brush-Ｖ１.ts",
    "apps/mobile/android/app/src/main/res/drawable-v24/icon-v1.xml",
    "apps/web/src/drawable-v24/icon.ts",
  ];
  for (const file of blockedVersions) {
    assert.ok(checkIntroducedPathHygiene(file).some((hit) => hit.rule === "version-suffix"), file);
  }
  const copies = [
    "apps/web/src/StrokePanel.tsx.bak",
    "apps/web/src/StrokePanel.tsx.old",
    "apps/web/src/StrokePanel (1).tsx",
    "apps/web/src/StrokePanel (2).test.tsx",
    "apps/web/src/StrokePanel copy.tsx",
    "apps/web/src/StrokePanel Copy 2.tsx",
    "apps/web/src/Copy of StrokePanel.tsx",
    "apps/web/src/brush (1)/stroke.ts",
    "apps/web/src/brush copy/stroke.ts",
  ];
  for (const file of copies) {
    assert.ok(checkIntroducedPathHygiene(file).some((hit) => hit.rule === "copy-artifact"), file);
  }
  const allowed = [
    "apps/api/src/api/v1/users.ts",
    "packages/contracts/src/schema-v10.ts",
    "packages/format-gateway/src/gltf-v1.ts",
    "packages/format-gateway/src/will-v1-codec.ts",
    "apps/api/src/httpv10-transport.ts",
    "apps/mobile/android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml",
    "apps/mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml",
    "apps/mobile/android/app/src/debug/res/values-night-v31/colors.xml",
    "apps/web/src/account/library-backup.ts",
    "apps/web/src/auth/auth-form-copy.ts",
    "apps/web/src/animation/track-copy.ts",
    "apps/web/src/scene/vector3d.ts",
    "apps/web/src/submission/final-submission.ts",
    "apps/web/src/project/NewProjectDialog.tsx",
    "docs/archive/studio-v1.md",
  ];
  for (const file of allowed) assert.deepEqual(checkIntroducedPathHygiene(file), [], file);
});

test("규칙 C + #5/#6/#12: 프로덕션 예외 주석 무효화, 유니코드 정규화, 브러시 데이터 파일 정밀 한정 검증", () => {
  const brushFile = "apps/web/src/domains/creator/brush/rough-pencil-presets.ts";
  const brushTest = "apps/web/src/domains/creator/brush/rough-pencil-presets.test.ts";
  const prodUi = "apps/web/src/domains/creator/ui/generator-panel.tsx";

  // #6: 프로덕션 파일에서는 ALLOW_TEST_MARKER 가 무효다
  assert.equal(checkLineHygiene(prodUi, 10, 'const t = "3D 셰이퍼"; // naming-hygiene-allow-test')[0]?.rule, "content-trademark"); // naming-hygiene-allow-test
  assert.equal(checkLineHygiene(brushFile, 11, '  label: "연필 V5", // naming-hygiene-allow-test')[0]?.rule, "brush-version-label");
  // 테스트·픽스처에서는 허용
  assert.deepEqual(checkLineHygiene(brushTest, 12, '  label: "연필 V5", // naming-hygiene-allow-test'), []);

  // #5: NFKC + 제로폭 문자 우회 차단
  assert.equal(checkLineHygiene(prodUi, 13, 'const x = "나노\u200B바나나";')[0]?.rule, "content-trademark"); // naming-hygiene-allow-test
  assert.equal(checkLineHygiene(brushFile, 14, '  label: "연필 Ｖ５",')[0]?.rule, "brush-version-label");
  assert.equal(checkLineHygiene(brushFile, 15, '  name: "Ink V2",')[0]?.rule, "brush-version-label");
  assert.equal(checkLineHygiene(brushFile, 16, 'const presets = ["거친 잉크 V3"];')[0]?.rule, "brush-version-label");

  // #12: 빌드 프리셋·일반 brush-lab 엔진·부분키(token/filename/schemaName)·오류 메시지 오탐 없음
  assert.deepEqual(checkLineHygiene("tailwind.preset.js", 1, '  name: "Theme V2",'), []);
  assert.deepEqual(checkLineHygiene("eslint-preset.mjs", 1, '  name: "Rules V3",'), []);
  assert.deepEqual(checkLineHygiene("apps/brush-lab/src/engine/physics.ts", 1, '  name: "Solver V2",'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 20, '  token: "session V2",'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 21, '  filename: "brush-v2.png",'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 22, '  schemaName: "brush-preset-v2",'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 23, '  throw new Error("Unsupported preset format V3");'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 24, '  console.log("migrate V1 to V2");'), []);
  assert.deepEqual(checkLineHygiene(brushFile, 25, '  label: "거친 4B 연필",'), []);
});

test("#3 diff 파서: 본문 위조 헤더(++ b/docs/x.md, ++ /dev/null), 공백 탭, C-인용 경로를 안전하게 처리한다", () => {
  const spoofedDiff = [
    "diff --git a/apps/web/src/ui/panel.tsx b/apps/web/src/ui/panel.tsx",
    "--- a/apps/web/src/ui/panel.tsx",
    "+++ b/apps/web/src/ui/panel.tsx",
    "@@ -0,0 +1,4 @@",
    "+++ b/docs/x.md",
    '+const leaked1 = "3D 셰이퍼";', // naming-hygiene-allow-test
    "+++ /dev/null",
    '+const leaked2 = "나노바나나";', // naming-hygiene-allow-test
  ].join("\n");
  const parsed = parseUnifiedDiff(spoofedDiff);
  assert.equal(parsed.malformed, false);
  assert.equal(parsed.additions.length, 4);
  assert.ok(parsed.additions.every((a) => a.file === "apps/web/src/ui/panel.tsx"));

  const spacedDiff = [
    "diff --git a/apps/web/src/brush/my brush presets.ts b/apps/web/src/brush/my brush presets.ts",
    "--- /dev/null",
    "+++ b/apps/web/src/brush/my brush presets.ts\t",
    "@@ -0,0 +1,1 @@",
    '+export const label = "연필 V5";',
  ].join("\n");
  assert.equal(parseStagedDiffAdditions(spacedDiff)[0]?.file, "apps/web/src/brush/my brush presets.ts");
  assert.equal(unquoteGitPath('"b/src/\\"quoted\\" \\355\\225\\234.ts"\t'), 'b/src/"quoted" 한.ts');
});

test("#1/#2/#3/#13 CLI End-to-End: 기준선 변조·--no-verify 커밋·diff 위조·레거시 디렉터리 신규 clean 파일 허용 검증", (t) => {
  const root = createRepository(t, {
    "apps/web/src/character-shaper/legacy-wave12-tile.ts": 'export const legacy = "3D 셰이퍼";\n', // naming-hygiene-allow-test
    "apps/web/src/StudioFigmaDesignPanel.tsx": "export const panel = 1;\n",
    "apps/web/src/tile-streaming-budget.ts": "export const budget = 1;\n",
    "apps/web/src/brush/pencil-presets.ts": 'export const pencil = { label: "거친 4B 연필" };\n',
    "docs/exempt-source.ts": 'export const note = "3D 셰이퍼";\n', // naming-hygiene-allow-test
  });
  git(root, ["branch", "-M", "main"]);
  commitAll(root, "초기 커밋");

  const init = runCli(SCRIPT, root, ["--init-baseline", "--json"]);
  assert.equal(init.status, 0, init.output);
  const initJson = JSON.parse(init.stdout);
  assert.equal(initJson.totalLegacyFiles, 2);
  assert.equal(initJson.totalLegacyDirectories, 1);
  commitAll(root, "기준선 커밋");

  // #1: 기준선 파일을 지우고 --init-baseline 재실행 시도 -> Git 이력에 존재하므로 거부(종료 코드 1)
  const baselineFullPath = path.join(root, DEFAULT_BASELINE);
  const savedRaw = readFileSync(baselineFullPath, "utf8");
  rmSync(baselineFullPath);
  assert.equal(runCli(SCRIPT, root, ["--init-baseline"]).status, 1);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 2);
  writeFileSync(baselineFullPath, savedRaw, "utf8");

  // #1: 워킹트리 기준선에 임의로 신규 위반 파일을 수동 추가하면 변조 감지로 즉시 거부
  writeTree(root, { "apps/web/src/wave99-cheat.ts": "export const cheat = 1;\n" });
  const tampered = JSON.parse(savedRaw);
  tampered.legacyFiles = [...tampered.legacyFiles, "apps/web/src/wave99-cheat.ts"].sort();
  tampered.totalLegacyFiles = tampered.legacyFiles.length;
  writeFileSync(baselineFullPath, `${JSON.stringify(tampered, null, 2)}\n`, "utf8");
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 1);
  assert.equal(runCli(SCRIPT, root, ["--tighten"]).status, 1);
  writeFileSync(baselineFullPath, savedRaw, "utf8");
  rmSync(path.join(root, "apps/web/src/wave99-cheat.ts"));

  // #13: 기존 레거시 디렉터리 아래에 깨끗한 신규 파일 추가는 허용, 나쁜 파일명·신규 레거시 디렉터리는 차단
  writeTree(root, { "apps/web/src/character-shaper/joint-ik-solver.ts": "export const ik = 1;\n" });
  git(root, ["add", "apps/web/src/character-shaper/joint-ik-solver.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 0);
  commitAll(root, "기존 레거시 폴더 내 기능명 파일 추가");

  writeTree(root, { "apps/web/src/character-shaper/wave140-joint.ts": "export const x = 1;\n" });
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 1);
  rmSync(path.join(root, "apps/web/src/character-shaper/wave140-joint.ts"));

  writeTree(root, { "apps/web/src/wave140-new-dir/joint-ik-solver.ts": "export const x = 1;\n" });
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 1);
  rmSync(path.join(root, "apps/web/src/wave140-new-dir"), { recursive: true, force: true });

  // #3: diff.noprefix=true + diff.mnemonicPrefix=true + .gitattributes -diff + 공백 파일명 + 100% rename 방어
  git(root, ["config", "diff.noprefix", "true"]);
  git(root, ["config", "diff.mnemonicPrefix", "true"]);
  writeTree(root, {
    ".gitattributes": "*.ts -diff\n",
    "apps/web/src/brush/my brush presets.ts": 'export const x = { label: "연필 V5" };\n',
  });
  git(root, ["add", ".gitattributes", "apps/web/src/brush/my brush presets.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 1);
  git(root, ["rm", "-f", "--quiet", ".gitattributes", "apps/web/src/brush/my brush presets.ts"]);

  git(root, ["mv", "docs/exempt-source.ts", "apps/web/src/renamed-from-docs.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 1);
  git(root, ["mv", "apps/web/src/renamed-from-docs.ts", "docs/exempt-source.ts"]);

  // #2: --no-verify 로 커밋한 콘텐츠 위반을 --all --base main 으로 차단
  git(root, ["checkout", "-q", "-b", "feature/test-bypass"]);
  writeTree(root, { "apps/web/src/brush/pencil-presets.ts": 'export const pencil = { label: "연필 V5" };\n' });
  commitAll(root, "우회 커밋");
  const baseCheck = runCli(SCRIPT, root, ["--all", "--base", "main", "--json"]);
  assert.equal(baseCheck.status, 1);
  assert.equal(JSON.parse(baseCheck.stdout).contentViolations[0]?.rule, "brush-version-label");

  // 정상 복구 후 레거시 디렉터리 전체 정리 -> --tighten 단조 감소 검증
  writeTree(root, { "apps/web/src/brush/pencil-presets.ts": 'export const pencil = { label: "부드러운 2B 연필" };\n' });
  rmSync(path.join(root, "apps/web/src/character-shaper"), { recursive: true, force: true });
  commitAll(root, "레거시 디렉터리 완전 정리");
  const tightened = runCli(SCRIPT, root, ["--tighten", "--json"]);
  assert.equal(tightened.status, 0, tightened.output);
  const tj = JSON.parse(tightened.stdout);
  assert.equal(tj.totalLegacyFiles, 1);
  assert.equal(tj.totalLegacyDirectories, 0);
  assert.equal(tj.droppedCount, 2);

  // 정리된 디렉터리명으로 재생성 시 차단
  writeTree(root, { "apps/web/src/character-shaper/joint-ik-solver.ts": "export const ik = 1;\n" });
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 1);
});

test("CLI는 기존 기준선을 늘리지 않고 untracked·staged·커밋된 신규/rename 경로에 보완 규칙을 적용한다", (t) => {
  const root = createNamingRepository(t, {
    "apps/web/src/stroke-v1.ts": "export const stroke = 1;\n",
    "apps/web/src/brush-v2.ts": "export const brush = 1;\n",
    "apps/web/src/document.ts": "export const document = 1;\n",
  });
  const baselinePath = path.join(root, DEFAULT_BASELINE);
  const baseline = readFileSync(baselinePath, "utf8");
  assert.equal(JSON.parse(baseline).totalLegacyFiles, 1);

  writeTree(root, { "apps/web/src/stroke-v1.ts": "export const stroke = 2;\n" });
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 0);
  git(root, ["add", "apps/web/src/stroke-v1.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  commitAll(root, "기존 경로의 동작 개선");

  writeTree(root, { "apps/web/src/smoothing-v10.ts": "export const smoothing = 1;\n" });
  const untracked = runCli(SCRIPT, root, ["--all", "--json"]);
  assert.equal(untracked.status, 1, untracked.output);
  assert.equal(JSON.parse(untracked.stdout).pathViolations[0]?.file, "apps/web/src/smoothing-v10.ts");
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  git(root, ["add", "--intent-to-add", "apps/web/src/smoothing-v10.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 1, "intent-to-add 경로도 새 경로로 검사해야 한다");
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  git(root, ["add", "apps/web/src/smoothing-v10.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 1);
  rmSync(path.join(root, "apps/web/src/smoothing-v10.ts"));
  const stagedWithoutWorkingCopy = runCli(SCRIPT, root, ["--all", "--json"]);
  assert.equal(stagedWithoutWorkingCopy.status, 1, "작업 트리에서만 삭제해도 인덱스에 남은 신규 경로를 검사해야 한다");
  assert.equal(JSON.parse(stagedWithoutWorkingCopy.stdout).pathViolations[0]?.file, "apps/web/src/smoothing-v10.ts");
  writeTree(root, { "apps/web/src/smoothing-v10.ts": "export const smoothing = 1;\n" });
  git(root, ["mv", "apps/web/src/smoothing-v10.ts", "apps/web/src/stroke-smoothing.ts"]);
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 0);
  commitAll(root, "기능명으로 새 모듈 추가");

  git(root, ["mv", "apps/web/src/document.ts", "apps/web/src/document (1).ts"]);
  const copy = runCli(SCRIPT, root, ["--staged", "--json"]);
  assert.equal(copy.status, 1, copy.output);
  assert.equal(JSON.parse(copy.stdout).pathViolations[0]?.rule, "copy-artifact");
  git(root, ["mv", "apps/web/src/document (1).ts", "apps/web/src/document.ts"]);

  git(root, ["checkout", "-q", "-b", "feature/naming"]);
  git(root, ["mv", "apps/web/src/document.ts", "apps/web/src/document-v123.ts"]);
  commitAll(root, "검증 대상 이름 변경");
  const committed = runCli(SCRIPT, root, ["--all", "--base", "main", "--json"]);
  assert.equal(committed.status, 1, committed.output);
  assert.equal(JSON.parse(committed.stdout).pathViolations[0]?.file, "apps/web/src/document-v123.ts");
  rmSync(path.join(root, "apps/web/src/document-v123.ts"));
  const committedWithoutWorkingCopy = runCli(SCRIPT, root, ["--all", "--base", "main", "--json"]);
  assert.equal(committedWithoutWorkingCopy.status, 1, "작업 트리에서만 삭제해도 푸시할 커밋에 남은 신규 경로를 검사해야 한다");
  assert.equal(JSON.parse(committedWithoutWorkingCopy.stdout).pathViolations[0]?.file, "apps/web/src/document-v123.ts");
  assert.equal(readFileSync(baselinePath, "utf8"), baseline, "보완 규칙이 기존 예외 목록을 늘리면 안 된다");
});

test("--all은 추적 파일의 unstaged 콘텐츠와 staged 콘텐츠를 모두 검사하고 --staged 범위를 보존한다", (t) => {
  const file = "apps/web/src/brush/pencil-presets.ts";
  const valid = 'export const pencil = { label: "거친 4B 연필" };\n';
  const invalid = 'export const pencil = { label: "연필 V5" };\n';
  const root = createNamingRepository(t, { [file]: valid });

  writeTree(root, { [file]: invalid });
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 0);
  const unstaged = runCli(SCRIPT, root, ["--all", "--json"]);
  assert.equal(unstaged.status, 1, unstaged.output);
  const findings = JSON.parse(unstaged.stdout).contentViolations;
  assert.equal(findings.length, 1);
  assert.equal(findings[0].file, file);
  assert.equal(findings[0].rule, "brush-version-label");

  git(root, ["add", file]);
  writeTree(root, { [file]: valid });
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 1, "작업 트리에서 고쳐도 인덱스의 위반이 남아 있으면 실패해야 한다");
  assert.equal(runCli(SCRIPT, root, ["--staged"]).status, 1);
  git(root, ["add", file]);
  assert.equal(runCli(SCRIPT, root, ["--all"]).status, 0);
});

test("#1/#7: 기준선 엄격 검증, CLI 옵션 검증, 심볼릭 링크 실행 가드 검증", (t) => {
  assert.throws(() => parseArguments(["--staged", "--all"]), UsageError);
  assert.throws(() => parseArguments(["--staged", "--base", "main"]), UsageError);
  assert.throws(() => parseArguments(["--tighten", "--init-baseline"]), UsageError);
  assert.throws(() => parseArguments(["--all", "--dry-run"]), UsageError);

  const valid = {
    schema: BASELINE_SCHEMA,
    totalLegacyFiles: 1,
    totalLegacyDirectories: 1,
    categoryCounts: { "history-version": 1, "competitor-brand": 1 },
    legacyDirectories: ["apps/web/src/character-shaper"],
    legacyFiles: ["apps/web/src/brush-v2.ts"],
  };
  assert.doesNotThrow(() => validateBaseline(valid));
  for (const broken of [
    null,
    { ...valid, legacyFiles: ["apps/web/src/clean-file.ts"] },
    { ...valid, legacyDirectories: ["apps/web/src/clean-dir"] },
    { ...valid, legacyFiles: ["apps/web/src/brush-v2.ts", "apps/web/src/brush-v2.ts"], totalLegacyFiles: 2 },
    { ...valid, legacyFiles: ["./apps/web/src/brush-v2.ts"] },
    { ...valid, legacyFiles: ["z-v2.ts", "a-v2.ts"], totalLegacyFiles: 2 },
  ]) {
    assert.throws(() => validateBaseline(broken), BaselineError);
  }

  // #7: 심볼릭 링크로 호출해도 main()이 정상 실행된다
  const linkDir = mkdtempSync(path.join(tmpdir(), "toonstudio-naming-symlink-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(linkDir, { force: true, recursive: true }));
  const linkPath = path.join(linkDir, "check-naming-link.mjs");
  symlinkSync(SCRIPT, linkPath);
  const res = spawnSync(process.execPath, [linkPath, "--help"], { encoding: "utf8", env: isolatedEnvironment() });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /--init-baseline/u);
});

test("실저장소 전체 스캔(--all)이 현재 기준선 및 Git 이력과 일치하며 통과한다", () => {
  const result = runCli(SCRIPT, ROOT, ["--all", "--json"]);
  assert.equal(result.status, 0, result.output);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.summary.newPathViolations, 0);
  assert.equal(payload.summary.contentViolations, 0);
  assert.ok(payload.summary.legacyBaselineFiles >= 0);
  assert.ok(payload.summary.legacyBaselineDirectories >= 0);
});

test("강화 규칙: animegan2-512-v2 허용, rNcNN·frozen-status·batch/stage·track-a·docs/public 날짜·버전·모호어·과장어 차단 검증", () => {
  assert.deepEqual(
    checkIntroducedPathHygiene("apps/web/src/domains/creator/assets/animegan2-face-paint-512-v2.onnx"),
    [],
  );
  assert.deepEqual(
    checkPathHygiene("apps/web/src/domains/creator/stage-3d-compositor/Stage3dActionForeshorteningSection.tsx"),
    [],
  );

  assert.equal(checkPathHygiene("apps/web/src/domains/creator/status-i18n/studio-panel-r3c06.ts")[0]?.rule, "matrix-cell");
  assert.equal(checkPathHygiene("apps/web/src/domains/creator/status-i18n/studio-r8frz2-panel.ts")[0]?.rule, "matrix-cell");
  assert.equal(checkPathHygiene("apps/web/src/domains/creator/status-i18n/studio-frozen2-status-i18n.ts")[0]?.rule, "frozen-status");
  assert.equal(checkPathHygiene("apps/web/src/domains/creator/status-i18n/studio-batch2-status.ts")[0]?.rule, "batch-stage");
  assert.equal(checkPathHygiene("apps/web/src/domains/creator/export/studio-book-layout-stage2-model.ts")[0]?.rule, "batch-stage");

  assert.equal(checkIntroducedPathHygiene("apps/web/src/domains/creator/track-a/migration.ts")[0]?.rule, "track");
  assert.equal(checkIntroducedPathHygiene("docs/architecture/foo-v2.md")[0]?.rule, "version-suffix");
  assert.equal(checkIntroducedPathHygiene("docs/operations/deploy-2026-10-08.md")[0]?.rule, "date-stamp");
  assert.equal(checkIntroducedPathHygiene("apps/web/public/brand/hero-20261009/x.webp")[0]?.rule, "date-stamp");
  assert.equal(checkIntroducedPathHygiene("apps/web/src/domains/creator/fresh-ideas/panel.tsx")[0]?.rule, "vague-idea");
  assert.equal(checkIntroducedPathHygiene("apps/web/src/domains/creator/PlotBranchIdeator.tsx")[0]?.rule, "vague-idea");
  assert.equal(checkIntroducedPathHygiene("apps/web/src/domains/creator/wasm64-supergap-hub/index.ts")[0]?.rule, "marketing-hype");
  assert.equal(checkIntroducedPathHygiene("apps/web/src/domains/creator/grand-finale-panel.tsx")[0]?.rule, "marketing-hype");
  assert.deepEqual(checkIntroducedPathHygiene("docs/evidence/2026-10-08/audit.json"), []);
  assert.deepEqual(checkIntroducedPathHygiene("apps/web/public/fonts/pretendard-v1.woff2"), []);

  // 순번·웨이브 번호 접두어 소스 파일 차단 및 8k/2d/SQL 마이그레이션 허용
  assert.equal(checkIntroducedPathHygiene("apps/web/src/domains/creator/runtime-loopback-extensions/70-extensions.ts")[0]?.rule, "numbered-prefix");
  assert.equal(checkIntroducedPathHygiene("scripts/04_build_helper.py")[0]?.rule, "numbered-prefix");
  assert.deepEqual(checkIntroducedPathHygiene("apps/web/src/domains/creator/wasm64/8k-tile-streaming.ts"), []);
  assert.deepEqual(checkIntroducedPathHygiene("deploy/federated-data-plane/d1/migrations/0001-analytics-buffer-initial.sql"), []);

  // package.json 스크립트 키의 wave/웨이브/phase/vN/shaper 차단 및 의존성 버전 허용
  assert.equal(checkLineHygiene("package.json", 12, '    "verify:studio-brush-v6-quality": "node scripts/verify-studio-brush-quality.mjs",')[0]?.rule, "package-script-version");
  assert.equal(checkLineHygiene("package.json", 13, '    "wave3:smoke": "node scripts/smoke.mjs",')[0]?.rule, "package-script-version");
  assert.equal(checkLineHygiene("apps/web/package.json", 14, '    "웨이브4:검증": "vitest run",')[0]?.rule, "package-script-version");
  assert.deepEqual(checkLineHygiene("package.json", 15, '    "verify:studio-brush-quality": "node scripts/verify-studio-brush-quality.mjs",'), []);
  assert.deepEqual(checkLineHygiene("package.json", 16, '    "webgl2-polyfill": "^2.1.0",'), []);
});

test("wave 규칙 정규식은 긴 반복 입력에서도 역추적 지연 없이 선형 시간에 동작한다", () => {
  assert.equal(checkPathHygiene("apps/web/src/wave140-tile.ts")[0]?.rule, "wave");
  assert.equal(checkPathHygiene("apps/web/src/waves1to3-panel.ts")[0]?.rule, "wave");
  assert.equal(checkPathHygiene("apps/web/src/웨이브3-타일.ts")[0]?.rule, "wave");
  assert.equal(checkPathHygiene("apps/web/src/웨이브테스트.ts")[0]?.rule, "wave");

  const start = performance.now();
  assert.deepEqual(checkPathHygiene(`apps/web/src/wave0${"a".repeat(20000)}가.ts`), []);
  assert.deepEqual(checkPathHygiene(`apps/web/src/wave0${"0".repeat(20000)}가.ts`), []);
  assert.ok(performance.now() - start < 500, "wave 정규식이 긴 입력에서 500ms 미만으로 끝나야 한다");
});
