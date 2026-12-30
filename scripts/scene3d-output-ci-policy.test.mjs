import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { fixtureGitEnvironment } from "./ci-checkout-test-helpers.mjs";
import { suiteSource } from "./lib/ci-suite-source.mjs";

const repoRoot = new URL("../", import.meta.url);
const workflow = (name) => parse(suiteSource(name));
const manifests = [
  "apps/web/public/assets/3d/environments/boatyard-v1/manifest.json",
  "apps/web/public/assets/3d/environments/coast-v1/manifest.json",
  "apps/web/public/assets/3d/environments/specimen-v1/manifest.json",
  "apps/web/public/assets/3d/environments/glasshouse-v1/manifest.json",
  "apps/web/public/assets/3d/environments/refined-v6/manifest.json",
  "apps/web/public/assets/3d/environments/expansion-v1/manifest.json",
  "apps/web/public/assets/3d/environments/webtoon-v7/manifest.json",
  "apps/web/public/assets/3d/environments/mcp-free-v1/manifest.json",
];

describe("Scene3D output CI inputs", () => {
  it("실제 교실 배치 데스크톱·모바일 검사를 정기 3D 브라우저 검증에서 빠뜨리지 않는다", () => {
    const nightly = workflow("main-full-qa-studio.yml");
    expect(nightly.on.schedule).toContainEqual({ cron: "17 22 * * *" });
    const job = nightly.jobs["studio-audit"];
    const lanes = job.strategy.matrix.include;
    const commands = lanes.flatMap((lane) => lane.commands.trim().split("\n")
      .filter((line) => line.includes("studio-stage-room-layout.spec.ts"))
      .map((line) => ({ lane: lane.lane, browser: lane.browsers, line })));
    expect(commands).toEqual([{ lane: "3d-runtime-a", browser: "chromium",
      line: "stage-room-layout|TOONSTUDIO_E2E_PREVIEW=1 PLAYWRIGHT_CHANNEL='' pnpm exec playwright test --config=config/playwright/playwright.stage-authoring.config.ts --project=chromium --workers=1 --retries=0 --trace=retain-on-failure --reporter=list e2e/studio-stage-room-layout.spec.ts" }]);
    const config = JSON.parse(readFileSync(new URL("config/playwright/tsconfig.stage-authoring.json", repoRoot), "utf8"));
    expect(config.files.filter((file) => file === "../../e2e/studio-stage-room-layout.spec.ts")).toHaveLength(1);
    expect(config.files.filter((file) => file === "../../e2e/studio-stage-gestures.spec.ts")).toHaveLength(1);
    const quadCommands = lanes.flatMap(lane => lane.commands.trim().split("\n")
      .filter(line => line.includes("stage-quad-shared-scene|"))
      .map(line => ({ lane: lane.lane, browser: lane.browsers, line })));
    expect(quadCommands).toEqual([{ lane: "3d-runtime-a", browser: "chromium",
      line: "stage-quad-shared-scene|TOONSTUDIO_E2E_PREVIEW=1 PLAYWRIGHT_CHANNEL='' pnpm exec playwright test --config=config/playwright/playwright.stage-authoring.config.ts --project=chromium --workers=1 --retries=0 --trace=retain-on-failure --reporter=list e2e/studio-stage-gestures.spec.ts --grep 'four-view shared scene'" }]);
    const artworkCommands = lanes.flatMap(lane => lane.commands.trim().split("\n")
      .filter(line => line.includes("studio-stage-local-model.spec.ts"))
      .map(line => ({ lane: lane.lane, browser: lane.browsers, line })));
    expect(artworkCommands).toEqual([{ lane: "3d-runtime-a", browser: "chromium",
      line: "stage-artwork-grip|TOONSTUDIO_E2E_PREVIEW=1 PLAYWRIGHT_CHANNEL='' pnpm exec playwright test --config=config/playwright/playwright.stage-authoring.config.ts --project=chromium --workers=1 --retries=0 --trace=retain-on-failure --reporter=list --output=artifacts/main-full-qa/3d-runtime-a/evidence/stage-artwork-grip e2e/studio-stage-local-model.spec.ts --grep '투명 PNG에서 만든 14cm 휴대폰'" }]);
    expect(config.files.filter(file => file === "../../e2e/studio-stage-local-model.spec.ts")).toHaveLength(1);
    const artworkSpec = readFileSync(new URL("e2e/studio-stage-local-model.spec.ts", repoRoot), "utf8");
    expect(artworkSpec.match(/test\("투명 PNG에서 만든 14cm 휴대폰[^"]+"/gu)).toHaveLength(1);
    expect(artworkSpec).toContain('[[1440, 900], [375, 812]] as const');
    expect(artworkSpec).toContain("새 탭에서 장면을 복원하고 손에 든 휴대폰을 확대해 분리한다");
    const linkedArtworkCommands = lanes.flatMap(lane => lane.commands.trim().split("\n")
      .filter(line => line.includes("stage-linked-artwork-grip|"))
      .map(line => ({ lane: lane.lane, browser: lane.browsers, line })));
    expect(linkedArtworkCommands).toEqual([{ lane: "3d-runtime-a", browser: "chromium",
      line: "stage-linked-artwork-grip|TOONSTUDIO_E2E_PREVIEW=1 PLAYWRIGHT_CHANNEL='' pnpm exec playwright test --config=config/playwright/playwright.stage-authoring.config.ts --project=chromium --workers=1 --retries=0 --trace=retain-on-failure --reporter=list --output=artifacts/main-full-qa/3d-runtime-a/evidence/stage-linked-artwork-grip e2e/studio-character-stage.spec.ts --grep '원고와 연결된 인물에게 휴대폰'" }]);
    expect(config.files.filter(file => file === "../../e2e/studio-character-stage.spec.ts")).toHaveLength(1);
    const linkedArtworkSpec = readFileSync(new URL("e2e/studio-character-stage.spec.ts", repoRoot), "utf8");
    expect(linkedArtworkSpec.match(/test\("원고와 연결된 인물에게 휴대폰[^"]+"/gu)).toHaveLength(1);
    expect(linkedArtworkSpec).toContain('[[1440, 900], [375, 812]] as const');
    expect(linkedArtworkSpec).toContain('readStageSnapshot(current, info, "linked-phone-restored")');
    expect(job.needs).toBe("production-build");
    const gate = job.steps.find((step) => step.name === "Run every gate in this lane without hiding later failures");
    expect(gate.run).toContain("local status=${PIPESTATUS[0]}");
    expect(gate.run).toContain('if [[ -s "$output_dir/failures.txt" ]]');
    expect(gate.run).toContain("exit 1");
    expect(gate["continue-on-error"]).toBeUndefined();
  });

  it("Scene3D도 Core와 같은 전체 웹·API 타입 검사 명령을 사용한다", () => {
    const scene = workflow("studio-scene3d-next.yml").jobs["scene3d-contracts"];
    const core = workflow("ci.yml").jobs.typecheck;
    expect(scene.steps.some((step) => step.run === "pnpm run typecheck")).toBe(true);
    expect(core.steps.some((step) => step.run?.includes("pnpm run typecheck"))).toBe(true);
    expect(scene["timeout-minutes"]).toBe(120);
    const types = scene.steps.find((step) => step.run === "pnpm run typecheck");
    expect(types.env?.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES).toBe("3145728");
    expect(types.env?.TOONSTUDIO_TSGO_PINNED_STABLE).toBe("1");
    expect(scene.env.TOONSTUDIO_TSGO_PINNED_STABLE).toBeUndefined();
    expect(scene["runs-on"]).toBe("ubuntu-24.04-arm");
    expect(scene.env.NODE_OPTIONS).toBe("--max-old-space-size=12288");
    for (const step of scene.steps) expect(step["continue-on-error"]).toBeUndefined();
    const scripts = JSON.parse(readFileSync(new URL("package.json", repoRoot), "utf8")).scripts;
    expect(scripts.typecheck).toBe(
      "node scripts/verify-workspace-package-links.mjs && pnpm run typecheck:web && pnpm --filter @webtoon-nest/api run typecheck",
    );
    // 웹은 같은 프로젝트 전체를 검사하고, 통과한 뒤 API 검사를 이어 간다.
    expect(scripts["typecheck:web"]).toBe(
      "node scripts/typecheck-shards.mjs --heap-mb 8192 --max-source-bytes 12582912",
    );
  });

  it("keeps imported environment manifests in the real sparse checkout without downloading model binaries", () => {
    const lint = workflow("ci.yml").jobs.lint;
    const checkout = lint.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    const scratch = mkdtempSync(join(tmpdir(), "scene3d-sparse-regression-"));
    const git = (...args) => {
      const result = spawnSync("git", args, { cwd: scratch, encoding: "utf8" });
      expect(result.status, result.stderr).toBe(0);
    };
    try {
      git("init", "--quiet");
      for (const file of [...manifests, "apps/web/public/assets/3d/environments/refined-v6/large-model.glb", "package.json"]) {
        const path = join(scratch, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, "{}\n");
      }
      git("add", ".");
      git("-c", "user.name=Scene3D Test", "-c", "user.email=scene3d@example.invalid", "commit", "--quiet", "-m", "fixture");
      git("config", "core.sparseCheckout", "true");
      git("config", "core.sparseCheckoutCone", "false");
      writeFileSync(join(scratch, ".git/info/sparse-checkout"), checkout.with["sparse-checkout"]);
      git("read-tree", "-mu", "HEAD");
      for (const manifest of manifests) expect(existsSync(join(scratch, manifest)), manifest).toBe(true);
      expect(existsSync(join(scratch, "apps/web/public/assets/3d/environments/refined-v6/large-model.glb"))).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it("실제 3D browser 검사도 검증된 SDK 안전 경계로 체크아웃 전 공간을 확보한다", () => {
    const scene = workflow("studio-scene3d-next.yml");
    const cleanup = workflow("ci.yml").jobs.build.steps[0];
    for (const [name, minutes] of [["scene3d-specialists-browser", 20], ["scene3d-tiled-browser", 25]]) {
      const job = scene.jobs[name];
      expect(job["runs-on"]).toBe("ubuntu-24.04");
      expect(job["timeout-minutes"]).toBe(minutes);
      expect(job.steps[0]).toEqual(cleanup);
      expect(job.steps[1].uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/u);
      expect(job.steps.some((step) => step.run === "pnpm run build:bundle")).toBe(true);
      expect(job.steps.some((step) => step.run === "pnpm exec playwright install --with-deps chromium")).toBe(true);
    }
    const specialist = scene.jobs["scene3d-specialists-browser"].steps;
    for (const command of ["pnpm run verify:studio-3d-specialists:browser", "pnpm run verify:studio-3d-inplace:browser", "node scripts/verify-studio-scene3d-recipe-reuse.mjs"]) {
      expect(specialist.some((step) => step.run === command), command).toBe(true);
    }
    expect(scene.jobs["scene3d-tiled-browser"].steps.some((step) => step.run === "pnpm run verify:studio-3d-tiled:browser")).toBe(true);
  });

  it("runs normal/Worker/capture regressions when their source changes", () => {
    const scene = workflow("studio-scene3d-next.yml");
    const watched = scene.on.pull_request.paths;
    const steps = scene.jobs["scene3d-contracts"].steps;
    const materializeIndex = steps.findIndex((step) => step.run === "node scripts/materialize-studio-wasm.mjs");
    const testIndex = steps.findIndex((step) => step.run?.includes("studio-bg3d-lt-normal-edges.test.ts"));
    expect(materializeIndex).toBeGreaterThan(-1);
    expect(testIndex).toBeGreaterThan(materializeIndex);
    const commands = steps.map((step) => step.run ?? "").join("\n");
    for (const file of [
      "studio-bg3d-lt-normal-edges.test.ts",
      "studio-bg3d-capture-adapter.test.ts",
      "studio-bg3d-lt-render-worker-client.test.ts",
      "studio-bg3d-lt-insert-worker-boundary.test.ts",
      "studio-bg3d-shot-artifact-pipeline.test.ts",
    ]) {
      const path = `apps/web/src/domains/creator/bg3d/${file}`;
      expect(watched.some((pattern) => matchesGlob(path, pattern)), path).toBe(true);
      expect(commands).toContain(path);
    }
    expect(commands).toContain("scripts/scene3d-output-ci-policy.test.mjs");
  });
});


it("runs the real specialist CSP lane when pinned dependencies or compatibility patches change", () => {
  const scene = workflow("studio-scene3d-next.yml"); const paths = scene.on.pull_request.paths;
  for (const file of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "patches/manifold-3d@3.5.1.patch", "patches/@gltf-transform__functions@4.4.2.patch"]) {
    expect(paths.some((pattern) => matchesGlob(file, pattern)), file).toBe(true);
  }
  expect(scene.jobs["scene3d-specialists-browser"].env.SCENE3D_SPECIALISTS_PRODUCTION_WORKER).toBe("1");
});


it("keeps all current environment manifests for related tests, without admitting unrelated asset trees", () => {
  const lane = workflow("toonstudio-session-goals.yml").jobs["focused-validation"];
  const checkout = lane.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  const wanted = [
    ...manifests,
    "apps/web/public/assets/3d/environments/refined-v6/hospital_reception.glb",
    "apps/web/public/assets/3d/environments/expansion-v1/library_reading_room.glb",
    "apps/web/public/assets/3d/environments/expansion-v1/thumbnails/library_reading_room.png",
    "apps/web/public/assets/3d/environments/mcp-free-v1/webtoon_neighborhood_bus_stop.glb",
    "apps/web/public/assets/3d/environments/mcp-free-v1/thumbnails/webtoon_neighborhood_bus_stop.png",
    "apps/web/public/assets/3d/characters/thumbnails/refined-v2/manifest.json",
    "apps/web/src/domains/creator/bg3d/studio-bg3d-inplace-storage.test.ts",
  ];
  const excluded = ["apps/web/public/assets/unrelated/large.glb", "apps/web/public/vrm/large.vrm", "artifacts/huge.bin"];
  const scratch = mkdtempSync(join(tmpdir(), "scene3d-related-checkout-"));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: scratch, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
  };
  try {
    git("init", "--quiet");
    for (const file of [...wanted, ...excluded]) { const path = join(scratch, file); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, "fixture"); }
    git("add", ".");
    git("-c", "user.name=Scene3D Test", "-c", "user.email=scene3d@example.invalid", "commit", "--quiet", "-m", "fixture");
    git("config", "core.sparseCheckout", "true"); git("config", "core.sparseCheckoutCone", "false");
    writeFileSync(join(scratch, ".git/info/sparse-checkout"), checkout.with["sparse-checkout"]);
    git("read-tree", "-mu", "HEAD");
    for (const file of wanted) expect(existsSync(join(scratch, file)), file).toBe(true);
    for (const file of excluded) expect(existsSync(join(scratch, file)), file).toBe(false);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  const commands = lane.steps.map((step) => step.run ?? "").join("\n");
  expect(commands).toContain('vitest related "${files[@]}" --run');
});


it("keeps the real source/result comparison proof in the Scene3D CI dependency boundary", () => {
  const scene = workflow("studio-scene3d-next.yml");
  for (const file of ["scripts/lib/scene3d-review-browser-proof.mjs", "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/artifact-review-runtime.ts", "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/StudioScene3dArtifactPreview.test.tsx"]) {
    expect(scene.on.pull_request.paths.some((pattern) => matchesGlob(file, pattern)), file).toBe(true);
  }
  const script = readFileSync(new URL("scripts/verify-studio-scene3d-specialists.mjs", repoRoot), "utf8");
  expect(script).toContain('verifyScene3dReview(page, scratch, "lod-comparison"');
  expect(script).toContain('verifyScene3dReview(page, scratch, "texture-comparison"');
  expect(scene.jobs["scene3d-specialists-browser"].steps.some((step) => step.run === "pnpm run verify:studio-3d-specialists:browser")).toBe(true);
});

it("specialists 실제 checkout은 Worker·해시 카탈로그·폰트를 보존하고 대형 공개 미디어를 제외한다", () => {
  const lane = workflow("studio-scene3d-next.yml").jobs["scene3d-specialists-browser"];
  const checkout = lane.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  expect(checkout.with.filter).toBe("blob:none");
  expect(checkout.with["sparse-checkout-cone-mode"]).toBe(false);
  const release = JSON.parse(readFileSync(new URL("apps/web/src/domains/creator/bg3d/studio-bg3d-bundle-release.generated.json", repoRoot), "utf8"));
  const kept = [
    "package.json", "scripts/verify-studio-scene3d-inplace.mjs",
    "apps/web/tools/browser-harnesses/studio-scene3d-inplace.tsx",
    "apps/web/src/domains/creator/scene-3d/core-runtime/specialists/specialist.worker.ts",
    `apps/web/public${release.catalog.url}`,
    "apps/web/public/fonts/pretendard/v1.3.9/PretendardVariable.woff2",
    "apps/web/public/vendor/codec.wasm",
  ];
  const omitted = [
    "apps/web/public/assets/3d/environments/unused.glb",
    "apps/web/public/assets/3d/avatars/unused.vrm",
    "apps/web/public/brand/unused.mp4",
    "apps/web/public/assets/3d/environments/unused.hdr",
    "apps/web/public/assets/studio/backgrounds/unused.png",
    "apps/web/public/assets/virtual-studio/backgrounds/unused.webp",
  ];
  const scratch = mkdtempSync(join(tmpdir(), "scene3d-specialist-checkout-"));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: scratch, encoding: "utf8", env: fixtureGitEnvironment(scratch) });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  try {
    git("init", "--quiet", "--template=");
    for (const file of [...kept, ...omitted]) {
      const path = join(scratch, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, "fixture\n");
    }
    git("add", ".");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    mkdirSync(join(scratch, ".git/info"), { recursive: true });
    writeFileSync(join(scratch, ".git/info/sparse-checkout"), checkout.with["sparse-checkout"]);
    git("read-tree", "-mu", tree);
    for (const file of kept) expect(existsSync(join(scratch, file)), file).toBe(true);
    for (const file of omitted) expect(existsSync(join(scratch, file)), file).toBe(false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
