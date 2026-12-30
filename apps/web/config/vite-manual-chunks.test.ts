import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "vite";
import { describe, expect, it } from "vitest";

import { createWebCodeSplittingGroups } from "./vite-code-splitting";
import { createStudioManualChunks } from "./vite-manual-chunks";

const manualChunk = createStudioManualChunks({
  isInitialIconModule: () => false,
  isStudioCoreIconModule: () => false,
  isStudioWorkspaceIconModule: () => false,
});

function creatorModule(path: string): string {
  return `/repo/apps/web/src/domains/creator/${path}`;
}

function webCodeSplittingGroups() {
  return createWebCodeSplittingGroups({
    isInitialIconModule: () => false,
    isStudioCoreIconModule: () => false,
    isStudioWorkspaceIconModule: () => false,
  });
}

function staticChunkClosure(
  entry: string,
  chunks: readonly { fileName: string; imports: readonly string[] }[],
): ReadonlySet<string> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (fileName: string) => {
    if (visiting.has(fileName)) throw new Error(`순환 청크: ${fileName}`);
    if (visited.has(fileName)) return;
    const chunk = byName.get(fileName);
    if (!chunk) throw new Error(`정적 의존 청크 누락: ${fileName}`);
    visiting.add(fileName);
    for (const dependency of chunk.imports) visit(dependency);
    visiting.delete(fileName);
    visited.add(fileName);
  };
  visit(entry);
  return visited;
}

describe("공개 화면과 Studio의 검증 런타임 경계", () => {
  it("Zod v4를 버전별로 분리하고 경로 구분자와 진입점 형식을 구별한다", () => {
    const groups = webCodeSplittingGroups();
    const validationGroup = groups.find((group) => group.priority === 75);
    expect(validationGroup).toMatchObject({ priority: 75, minSize: 0 });
    const classify = validationGroup?.name;
    if (typeof classify !== "function") throw new Error("Zod 런타임 분류 규칙이 없습니다.");
    for (const [moduleId, expectedChunk] of [
      ["/repo/node_modules/zod/v4/classic/external.js", "public-zod-v4"],
      ["/repo/node_modules/zod/index.js", "public-zod-v4"],
      ["/repo/node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/schemas.js", "public-zod-v4-4.6.7"],
      ["/repo/node_modules/.pnpm/zod@4.6.7/node_modules/zod/index.js", "public-zod-v4-4.6.7"],
      ["/repo/node_modules/.pnpm/zod@4.6.6/node_modules/zod/v4/core/schemas.js", "public-zod-v4-4.6.6"],
      ["C:\\repo\\node_modules\\.pnpm\\zod@4.6.7\\node_modules\\zod\\v4\\core\\schemas.js", "public-zod-v4-4.6.7"],
      ["C:\\repo\\node_modules\\zod\\v4\\classic\\external.js", "public-zod-v4"],
    ] as const) expect(classify(moduleId)).toBe(expectedChunk);
    for (const moduleId of [
      "/repo/node_modules/zod/v3/types.js",
      "/repo/node_modules/.pnpm/zod@3.25.76/node_modules/zod/index.js",
      "/repo/node_modules/zod/v4/mini/index.js",
      "/repo/node_modules/zod/index.cjs",
      "/repo/node_modules/zod/v4/classic/schemas.cjs",
      "/repo/node_modules/zod-validation-error/v4/index.js",
      creatorModule("studio-page-orchestration-runtime.ts"),
    ]) expect(classify(moduleId)).toBeUndefined();
    expect(groups.find((group) => group.name === "react-runtime")?.priority).toBe(100);
    expect(typeof groups.find((group) => group.priority === 50)?.name).toBe("function");
  });

  it("React 런타임 분류가 우선 그룹과 Studio 분류에서 일치한다", () => {
    const group = webCodeSplittingGroups().find((candidate) => candidate.name === "react-runtime");
    expect(group?.test).toBeInstanceOf(RegExp);
    if (!group?.test) throw new Error("React 런타임 규칙 누락");
    for (const id of [
      "\0vite/preload-helper.js",
      ...["react", "react-dom", "scheduler", "react-router", "react-router-dom"]
        .map((name) => `/repo/node_modules/.pnpm/${name}@1/node_modules/${name}/index.js`),
    ]) {
      expect(group.test.test(id), id).toBe(true);
      expect(manualChunk(id), id).toBe("react-runtime");
    }
    const unrelated = "/repo/node_modules/react-is/index.js";
    expect(group.test.test(unrelated)).toBe(false);
    expect(manualChunk(unrelated)).toBeUndefined();
  });

  it("실제 번들에서 공개 Zod 소비자가 Studio 코드를 끌어오지 않고 두 진입점이 실행된다", async () => {
    const fixtureDirectory = mkdtempSync(path.join(tmpdir(), "toonstudio-zod-runtime-"));
    const outputDirectory = path.join(fixtureDirectory, "dist");
    const studioDirectory = path.join(fixtureDirectory, "src/domains/creator");
    try {
      mkdirSync(studioDirectory, { recursive: true });
      writeFileSync(path.join(fixtureDirectory, "public.ts"), `
        import { z } from "zod";
        const schema = z.object({ status: z.enum(["available", "degraded"]) });
        export function parsePublic(value: unknown) { return schema.parse(value); }
      `);
      writeFileSync(path.join(fixtureDirectory, "studio.ts"), `
        export { readStudio } from "./src/domains/creator/studio-page-orchestration-runtime";
      `);
      writeFileSync(path.join(studioDirectory, "studio-page-orchestration-runtime.ts"), `
        import { z } from "zod";
        export function readStudio(value: unknown) {
          return { marker: "studio-only-export", status: z.string().parse(value) };
        }
      `);
      const result = await build({
        root: fixtureDirectory,
        configFile: false,
        logLevel: "silent",
        resolve: { alias: { zod: fileURLToPath(import.meta.resolve("zod")) } },
        build: {
          outDir: outputDirectory,
          emptyOutDir: true,
          minify: false,
          target: "esnext",
          rolldownOptions: {
            input: {
              public: path.join(fixtureDirectory, "public.ts"),
              studio: path.join(fixtureDirectory, "studio.ts"),
            },
            preserveEntrySignatures: "strict",
            output: {
              entryFileNames: "[name].mjs",
              chunkFileNames: "[name]-[hash].mjs",
              codeSplitting: { groups: webCodeSplittingGroups() },
            },
          },
        },
      });
      if (Array.isArray(result) || !("output" in result)) throw new Error("단일 빌드 결과가 아닙니다.");
      const chunks = result.output.filter((output) => output.type === "chunk");
      const publicEntry = chunks.find((chunk) => chunk.isEntry && chunk.name === "public");
      const studioEntry = chunks.find((chunk) => chunk.isEntry && chunk.name === "studio");
      if (!publicEntry || !studioEntry) throw new Error("검증할 진입 청크가 없습니다.");
      const publicClosure = staticChunkClosure(publicEntry.fileName, chunks);
      staticChunkClosure(studioEntry.fileName, chunks);
      const publicModules = chunks.filter((chunk) => publicClosure.has(chunk.fileName))
        .flatMap((chunk) => Object.keys(chunk.modules));
      expect(publicModules.some((id) => id.includes("/node_modules/zod/v4/"))).toBe(true);
      expect(publicModules.filter((id) => id.includes("/src/domains/creator/"))).toEqual([]);
      const runtime = execFileSync(process.execPath, ["--input-type=module", "-e", `
        import assert from "node:assert/strict";
        const publicEntry = await import(process.argv[1]);
        const studioEntry = await import(process.argv[2]);
        assert.throws(() => publicEntry.parsePublic({ status: "invalid" }));
        process.stdout.write(JSON.stringify({
          public: publicEntry.parsePublic({ status: "available" }),
          studio: studioEntry.readStudio("available"),
        }));
      `, pathToFileURL(path.join(outputDirectory, publicEntry.fileName)).href,
      pathToFileURL(path.join(outputDirectory, studioEntry.fileName)).href], {
        encoding: "utf8",
        timeout: 10_000,
      });
      expect(JSON.parse(runtime)).toEqual({
        public: { status: "available" },
        studio: { marker: "studio-only-export", status: "available" },
      });
    } finally {
      rmSync(fixtureDirectory, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("createStudioManualChunks", () => {
  it("이미 같은 진입점에서 쓰는 셸 모듈만 묶는다", () => {
    expect(manualChunk("/repo/apps/web/src/shared/components/scene/SceneAction.tsx")).toBe("app-navigation-shell");
    expect(manualChunk("/repo/apps/web/src/shared/components/site-header-mobile-tabs.ts")).toBe("app-navigation-shell");
    expect(manualChunk("/repo/packages/contracts/src/avatar.ts")).toBe("app-navigation-shell");
    expect(manualChunk(creatorModule("production-workflow/studio-production-scope.ts"))).toBe("app-navigation-shell");
    expect(manualChunk("/repo/apps/web/src/app/errors/LostArt.tsx")).toBe("app-route-recovery");
    expect(manualChunk("/repo/apps/web/src/shared/rest-status-i18n-core.ts")).toBe("app-route-recovery");
    expect(manualChunk(creatorModule("workspace/offscreen-raster-worker-client.ts"))).toBe("studio-offscreen-raster-worker-client");
    expect(manualChunk(creatorModule("workspace/offscreen-raster-worker-protocol.ts"))).toBe("studio-offscreen-raster-worker-client");
    expect(manualChunk(creatorModule("workspace/offscreen-raster.worker.ts"))).toBeUndefined();
    expect(manualChunk("/repo/apps/web/src/shared/components/scene/SceneOther.tsx")).toBeUndefined();
  });

  it("keeps dependency-free Studio contracts in the shared micro-contract chunk", () => {
    expect(manualChunk(creatorModule("studio-story-beats.ts")))
      .toBe("studio-core-micro-contracts");
    expect(manualChunk(creatorModule("studio-element-model.ts")))
      .toBe("studio-core-micro-contracts");
    expect(manualChunk(creatorModule("brush/studio-brush-catalog-identity.ts"))).toBe("studio-core-micro-contracts");
    expect(manualChunk(creatorModule("live/studio-crdt-draw-bridge.ts"))).toBeUndefined();
  });

  it("keeps the insert-drag snap geometry with the placement contracts it feeds", () => {
    // 2026-10-16: 지연 로드되는 참 바가 이 순수 기하를 함께 가져오면서 모듈이 자기 공유 청크로 떼어졌다.
    for (const name of ["studio-object-insert-drag.ts", "studio-image-placement.ts", "studio-object-drag-snap.ts"]) {
      expect(manualChunk(creatorModule(name))).toBe("studio-placement-guide-contracts");
    }
  });

  it("keeps the lazy-surface skeleton leaf out of the Studio i18n loader chunk", () => {
    expect(manualChunk(creatorModule("StudioLazySurfaceFallback.tsx")))
      .toBe("studio-lazy-surface-fallback");
    expect(manualChunk(creatorModule("studio-router/useStudioI18nPriorityLoading.ts")))
      .toBeUndefined();
  });

  it("co-locates dependency-free editor leaves with their existing audited groups", () => {
    // 2026-10-15 번들 기준선 복구: 에디터 호스트가 정적으로 쓰고 지연 패널도 공유하는 무의존 잎
    // 모듈이 모듈마다 작은 공유 청크를 만들던 것을 기존 그룹에 합친다(정적·지연 폐포는 그대로).
    for (const leaf of [
      "studio-macro-recorder.ts",
      "studio-pathfinder-vector-engine.ts",
      "studio-advanced-fill-tap.ts",
      "studio-colordrop-gesture.ts",
      "studio-cuttoon-editor/runtime/useStudioMenuPopoverDismiss.ts",
      "studio-sfx-presets.ts",
    ]) {
      expect(manualChunk(creatorModule(leaf))).toBe("studio-editing-micro-models");
    }
    expect(manualChunk(creatorModule("drawing/studio-perspective-guide.ts")))
      .toBe("studio-placement-guide-contracts");
    expect(manualChunk(creatorModule("studio-quick-selection.ts")))
      .toBe("studio-selection-tools");
  });

  it("분리된 원근 기하 폐포만 같은 청크에 두고 상태·입력·패널은 합치지 않는다", () => {
    for (const file of [
      "studio-perspective-guide.ts", "studio-curvilinear-perspective.ts",
      "studio-perspective-auxiliary-guide.ts", "studio-perspective-guide-normalization.ts",
    ]) expect(manualChunk(creatorModule(`drawing/${file}`))).toBe("studio-placement-guide-contracts");
    for (const file of ["studio-perspective-guide-state.ts", "studio-perspective-pen-snap.ts", "StudioRulersPanel.tsx"]) {
      expect(manualChunk(creatorModule(`drawing/${file}`))).toBeUndefined();
    }
  });

  it("원고 호스트와 도구가 함께 읽는 작은 모듈을 편집기 묶음으로 모은다", () => {
    // 2026-10-16: 모듈마다 따로 생기던 0.4~1.4 KiB 공유 청크(gzip 효율이 나쁘다)를 합친다.
    for (const leaf of [
      "studio-shell/studio-shell-floating-layout-events.ts",
      "studio-floating-menu-layouts.ts",
      "canvas/studio-canvas-viewport-primitives.ts",
      "studio-cuttoon-editor/studio-touch-gesture-policy.ts",
      "studio-cuttoon-editor/studio-clarity-pane-opener.ts",
      "studio-cuttoon-editor/studio-palm-rejection.ts",
      "drawing/studio-touch-gesture-guard.ts",
      "workspace/quickshape-labels.ts",
      "filter/filter-dialog-intent.ts",
      "layer/studio-layer-age.ts",
      "runtime-leaves/studio-living-ink-gpu-constants.ts",
      "studio-vector-reference-source-budget-receipt.ts",
      "studio-stroke-focus-activity.ts",
      "studio-horizontal-wheel.ts",
      "studio-commercial-residuals.ts",
      "studio-active-tool-command.ts",
      "live/studio-live-page-lifecycle.ts",
      "studio-tool-hint-preferences.ts",
      "studio-selection-chrome-mirror.ts",
      "render/studio-raster-edit-surface-cache.ts",
      "render/studio-webgpu-color.ts",
      "layer/studio-layer-comps.ts",
      "studio-low-latency-canvas.ts",
    ]) {
      expect(manualChunk(creatorModule(leaf))).toBe("studio-editing-micro-models");
    }
  });

  it("keeps leaves that BG3D specialist closures import out of the Studio micro-model chunk", () => {
    // 합치면 BG3D 편집기 활성화·컷 일괄 처리 폐포가 이 묶음 전체(~46 KiB)를 끌어온다(crc32 는 압축 파일 쓰기가 쓴다).
    for (const leaf of ["bg3d/studio-bg3d-lens.ts", "bg3d/studio-bg3d-retained-owner.ts", "wasm64/core-runtime/studio-crc32.ts"]) {
      expect(manualChunk(creatorModule(leaf))).toBeUndefined();
    }
  });

  it("does not merge leaves that hub or public pages also import", () => {
    // 허브·공개 페이지가 함께 쓰는 모듈을 Studio 묶음에 넣으면 그 경로가 Studio 청크를 끌어온다.
    for (const shared of [
      "publishing/showcase-links.ts",
      "creator-studio-links.ts",
      "studio-dialogue.ts",
      "ai/studio-ai-project-handoff.ts",
      "studio-diagnostic-redaction.ts",
    ]) {
      expect(manualChunk(creatorModule(shared))).toBeUndefined();
    }
  });

  it("순수 템플릿만 자산 모델 청크에 두고 래스터 카탈로그와 공용 Zod는 합치지 않는다", () => {
    expect(manualChunk(creatorModule("studio-assets.ts"))).toBe("studio-asset-micro-models");
    for (const module of [
      creatorModule("render/studio-raster-assets.ts"),
      creatorModule("catalog/studio-illustration-pack.ts"),
      creatorModule("catalog/studio-illustration-pack-manifest.json"),
      "/repo/node_modules/zod/index.js",
      "/repo/apps/web/src/platform/service-capability-state.ts",
    ]) {
      expect(manualChunk(module)).toBeUndefined();
    }
  });

  it("keeps the quick-selection worker protocol and browser glue out of the eager selection chunk", () => {
    // 코어(순수 계산)만 묶음에 들어가고 Worker 클라이언트·프로토콜·브라우저 접착은 자기 경계를 유지한다.
    expect(manualChunk(creatorModule("studio-quick-selection-worker-client.ts"))).toBeUndefined();
    expect(manualChunk(creatorModule("studio-quick-selection-worker-protocol.ts"))).toBeUndefined();
    expect(manualChunk(creatorModule("studio-quick-selection-browser.ts"))).toBeUndefined();
    expect(manualChunk(creatorModule("studio-quick-selection.worker.ts"))).toBeUndefined();
  });

  it("does not color connected brush runtime graphs into the app entry closure", () => {
    expect(manualChunk(creatorModule("brush/studio-brush-pack-id.ts")))
      .toBeUndefined();
    expect(manualChunk(creatorModule("brush/studio-brush-selection.ts")))
      .toBeUndefined();
    expect(manualChunk(creatorModule("brush/studio-brush-engine-program-set.ts")))
      .toBeUndefined();
  });

  it("isolates shared app-shell i18n core modules from lazy Studio orchestration chunks", () => {
    for (const file of [
      "i18n.ts",
      "i18n-core.ts",
      "i18n-bilingual-copy.ts",
      "i18n-runtime-translation.ts",
      "i18n-asset-loader.ts",
    ]) {
      expect(manualChunk(`/repo/apps/web/src/shared/lib/${file}`)).toBe("app-i18n-core");
    }
    expect(manualChunk("/repo/apps/web/src/shared/lib/i18n-bilingual-tree.ts"))
      .toBeUndefined();
    expect(manualChunk("/repo/apps/web/src/shared/i18n/generated/i18n-app-builtins.json"))
      .toBe("app-i18n-core");
    // StudioColorVisionHintPreview를 수동 청크로 고정하면 app-i18n-core가 거기로 흡수되어
    // index.html 초기 진입 청크에 color-vision-coach와 미리보기 코드가 누수된다.
    expect(manualChunk(creatorModule("components/StudioColorVisionHintPreview.tsx")))
      .toBeUndefined();
  });
});
