import { describe, expect, it } from "vitest";

import { collectStudioOfflineDrawingUrls, DRAWING_ROOTS } from "./studio-service-worker-drawing-plan";
import { planStudioServiceWorkerPrecache, type StudioViteManifest } from "./studio-service-worker-precache-plan";

const names = DRAWING_ROOTS;
const skiaKey = "../../packages/studio-engine-skia/src/index.ts";
const loader = "../../packages/studio-engine-skia/src/document-loader.ts";
const kit = "../../node_modules/canvaskit-wasm/bin/canvaskit";
const inkMesh = "../../packages/studio-brush-platform/src/ink-mesh/ink_mesh";
const manifest: StudioViteManifest = {
  ...Object.fromEntries(names.map((name) => [name, { name, file: `assets/${name}-hash.js`, imports: ["shared"] }])),
  [skiaKey]: { name: "src", file: "assets/skia.js", dynamicImports: [loader, kit + ".js", kit + ".wasm?url"] },
  "_worker_assets/local-database.worker-hash.js": {
    file: "assets/local-database.worker-hash.js",
    dynamicImports: ["_worker_assets/local-database-hash.js"],
  },
  "_worker_assets/local-database-hash.js": {
    file: "assets/local-database-hash.js", dynamicImports: ["_worker_assets/sqlite-wrapper-hash.js"],
  },
  "_worker_assets/sqlite-wrapper-hash.js": { file: "assets/sqlite-wrapper-hash.js" },
  "_worker_assets/paint.worker-hash.js": { file: "assets/paint.worker-hash.js" },
  unrelated: { name: "src", file: "assets/unrelated-engine.js" },
  [loader]: { file: "assets/document-loader.js" },
  [kit + ".js"]: { file: "assets/kit.js" },
  [kit + ".wasm?url"]: { file: "assets/kit-url.js" },
  [kit + ".wasm"]: { file: "assets/kit.wasm" },
  [inkMesh + ".mjs"]: { file: "assets/ink_mesh-hash.mjs" },
  [inkMesh + ".wasm"]: { file: "assets/ink_mesh-hash.wasm" },
  shared: { file: "assets/shared-hash.js", css: ["assets/shared-hash.css"], dynamicImports: ["heavy"] },
  heavy: { file: "assets/unrelated-heavy.js" },
};
const files = ["local-database.worker-hash.js", "sqlite3-hash.wasm", "sqlite3-opfs-async-proxy-hash.js", "paint.worker-hash.js", "codec.worker-hash.js", "inference.worker-hash.js", "unrelated-heavy.wasm", "ink_mesh-hash.mjs", "ink_mesh-hash.wasm"];
describe("explicit offline drawing pack", () => {
  it("includes the complete static drawing and storage closure without unrelated lazy tools", () => {
    const urls = collectStudioOfflineDrawingUrls(manifest, files);
    expect(urls).toContain("/assets/shared-hash.css");
    expect(urls).toContain("/assets/StudioEnhancedExportMenuPanel-hash.js");
    expect(urls).toContain("/assets/capture-readiness-hash.js");
    expect(urls).toContain("/assets/project-file-hash.js");
    expect(urls).toContain("/assets/pages-history-durable-runtime-hash.js");
    expect(urls).toEqual(expect.arrayContaining([
      "/assets/StudioPageThumbnails-hash.js", "/assets/lowlatency-predictor-hash.js",
      "/assets/studio-procedural-foley-audio-hash.js", "/assets/StudioDrawingClarityExport-hash.js",
      "/assets/studio-skia-document-export-hash.js", "/assets/studio-unified-preflight-contract-hash.js",
      "/assets/skia.js", "/assets/document-loader.js", "/assets/kit.js", "/assets/kit-url.js", "/assets/kit.wasm",
    ]));
    expect(urls).not.toContain("/assets/unrelated-engine.js");
    expect(urls).toContain("/assets/local-database.worker-hash.js");
    expect(urls).toContain("/assets/sqlite3-hash.wasm");
    expect(urls).toEqual(expect.arrayContaining([
      "/assets/StudioImageLayerExportSection-hash.js", "/assets/RuntimeRecoveryPanel-hash.js",
      "/assets/worker-engine-client-hash.js", "/assets/paint.worker-hash.js",
      "/assets/draw-studio-page-picture-hash.js", "/assets/studio-checkpoints-hash.js",
      "/assets/local-database-hash.js", "/assets/sqlite-wrapper-hash.js",
    ]));
    expect(urls).not.toContain("/assets/codec.worker-hash.js");
    expect(urls).not.toContain("/assets/inference.worker-hash.js");
    expect(urls.some((url) => url.includes("unrelated-heavy"))).toBe(false);
    expect(new Set(urls).size).toBe(urls.length);
  });
  it("첫 PNG의 글꼴 준비가 지연 import여도 정적 폐포와 함께 오프라인에 준비한다", () => {
    const urls = collectStudioOfflineDrawingUrls({
      ...manifest,
      "capture-readiness": { name: "capture-readiness", file: "assets/capture-readiness-hash.js", dynamicImports: ["studio-document-fonts"] },
      "studio-document-fonts": { name: "studio-document-fonts", file: "assets/studio-document-fonts-hash.js", imports: ["customFonts"] },
      customFonts: { file: "assets/document-font-support.js" },
    }, files);
    expect(urls).toEqual(expect.arrayContaining([
      "/assets/capture-readiness-hash.js", "/assets/studio-document-fonts-hash.js", "/assets/document-font-support.js",
    ]));
  });
  it("prepares the explicit runtime-imported Ink mesh module and binary together, not other optional engines", () => {
    const urls = collectStudioOfflineDrawingUrls(manifest, files);
    expect(urls).toEqual(expect.arrayContaining(["/assets/ink_mesh-hash.mjs", "/assets/ink_mesh-hash.wasm"]));
    expect(urls).not.toContain("/assets/unrelated-heavy.wasm");
    for (const suffix of [".mjs", ".wasm"]) {
      const missing = Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== inkMesh + suffix));
      expect(() => collectStudioOfflineDrawingUrls(missing, files)).toThrow(/Ink mesh/u);
      expect(() => collectStudioOfflineDrawingUrls(manifest, files.filter((file) => file !== "ink_mesh-hash" + suffix))).toThrow(/Ink mesh/u);
    }
  });
  it("데스크톱에서 준비해도 좁은 화면에서 쓸 모바일 도크와 하위 모듈을 포함한다", () => {
    const urls = collectStudioOfflineDrawingUrls({
      ...manifest,
      StudioMobileEditingDock: { name: "StudioMobileEditingDock", file: "assets/mobile-dock.js", imports: ["eraserPicker"] },
      eraserPicker: { file: "assets/eraser-picker.js", imports: ["eraserPlan"] },
      eraserPlan: { file: "assets/eraser-plan.js" },
    }, files);
    expect(urls).toEqual(expect.arrayContaining([
      "/assets/mobile-dock.js", "/assets/eraser-picker.js", "/assets/eraser-plan.js",
    ]));
  });
  it("저장 대기 기록이 있는 원고를 새 탭에서 열 수 있도록 지연 패널을 준비한다", () => {
    const urls = collectStudioOfflineDrawingUrls({
      ...manifest,
      StudioDraftSaveCenter: { name: "StudioDraftSaveCenter", file: "assets/save-center.js", dynamicImports: ["StudioDurableSaveIntentPanel"] },
      StudioDurableSaveIntentPanel: { name: "StudioDurableSaveIntentPanel", file: "assets/save-intent-panel.js" },
    }, files);
    expect(urls).toContain("/assets/save-intent-panel.js");
  });
  it("모바일 브러시 시트의 지연 도구는 드로잉 준비 때만 받는다", () => {
    const mobileManifest = {
      ...manifest,
      "index.html": { file: "assets/app.js", dynamicImports: ["StudioBrushStudio"] },
      StudioBrushStudio: { name: "StudioBrushStudio", file: "assets/brush-studio.js", imports: ["pressureCurve"] },
      pressureCurve: { file: "assets/pressure-curve.js" },
    };
    const drawing = collectStudioOfflineDrawingUrls(mobileManifest, files);
    expect(drawing).toEqual(expect.arrayContaining(["/assets/brush-studio.js", "/assets/pressure-curve.js"]));
    const initial = planStudioServiceWorkerPrecache({
      manifest: mobileManifest, appEntryKey: "index.html", warmUrls: ["/i18n/studio/mainMenu/ko.json"], sizeOf: () => 1,
    });
    expect(initial.criticalUrls).toEqual(["/assets/app.js"]);
    expect(initial.warmUrls).toEqual(["/i18n/studio/mainMenu/ko.json"]);
  });
  it("Rolldown 공유 내부 청크와 동적 진입점이 함께 방출돼도 진입점 폐포에 두 청크를 모두 포함한다", () => {
    const { StudioPageThumbnails: _omitted, ...rest } = manifest;
    const rolldownManifest: StudioViteManifest = {
      ...rest,
      "_StudioPageThumbnails-shared.js": { name: "StudioPageThumbnails", file: "assets/StudioPageThumbnails-shared.js", imports: ["shared"] },
      "src/domains/creator/StudioPageThumbnails.tsx": {
        name: "StudioPageThumbnails",
        file: "assets/StudioPageThumbnails-entry.js",
        src: "src/domains/creator/StudioPageThumbnails.tsx",
        isDynamicEntry: true,
        imports: ["_StudioPageThumbnails-shared.js"],
      },
    };
    const urls = collectStudioOfflineDrawingUrls(rolldownManifest, files);
    expect(urls).toEqual(expect.arrayContaining([
      "/assets/StudioPageThumbnails-entry.js",
      "/assets/StudioPageThumbnails-shared.js",
    ]));
  });
  it("fails the build instead of silently omitting a renamed core module", () => {
    expect(() => collectStudioOfflineDrawingUrls({}, files)).toThrow(/root missing/u);
  });
  it("requires the native storage worker and WASM", () => {
    expect(() => collectStudioOfflineDrawingUrls(manifest, [])).toThrow(/storage worker/u);
    expect(() => collectStudioOfflineDrawingUrls({
      ...manifest,
      "_worker_assets/paint.worker-hash.js": {
        file: "assets/paint.worker-hash.js", dynamicImports: ["_worker_assets/missing-worker.js"],
      },
    }, files)).toThrow(/worker dependency missing/u);
  });
});
