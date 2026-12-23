import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  readStudioCuttoonEditorHostSource,
  readStudioCuttoonEditorSource,
} from "./studio-cuttoon-editor/read-studio-cuttoon-editor-source";

interface ModuleEdges {
  readonly dynamicImports: readonly string[];
  readonly source: string;
  readonly valueImports: readonly string[];
}

function moduleEdges(relativePath: string): ModuleEdges {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = fileUrl.pathname.endsWith("/StudioCuttoonEditorHost.tsx")
    ? readStudioCuttoonEditorHostSource("host-relative")
    : readFileSync(fileUrl, "utf8");
  const file = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const dynamicImports: string[] = [];
  const valueImports: string[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isImportDeclaration(node)
      && ts.isStringLiteral(node.moduleSpecifier)
      && !node.importClause?.isTypeOnly
    ) {
      valueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1
      && ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(file);
  return { dynamicImports, source, valueImports };
}

const REPRESENTATIVE_OPTIONAL_SURFACES = [
  "./ai/StudioAiAssistHub",
  "./StudioAppSettingsPanel",
  "./brush/StudioBrushStudio",
  "./StudioHokusaiNaturalMediaInspectorSection",
  "./StudioProceduralArtisticBrushController",
  "./StudioColorPalettePanel",
  "./StudioCommentsPanelSession",
  "./brush/StudioDrawingPaletteStack",
  "./filter/StudioFilterDialog",
  "./StudioFloodFillPanel",
  "./StudioFrameAnimationPanel",
  "./workspace/StudioImageAdjustmentsPanel",
  "./layer/StudioLayerNavigator",
  "./canvas/StudioPanelSplitTool",
  "./StudioPageThumbnails",
  "./workspace/StudioQuickStartPanel",
  "./StudioTeamPanel",
  "./lettering/StudioTextEditOverlay",
  "./workspace/StudioWebGpuCanvas",
] as const;

const USER_TRIGGERED_STUDIO_RUNTIMES = [
  "./workspace/capture-readiness",
  "./workspace/save-payload",
] as const;

describe("StudioPage optional UI registry", () => {
  it("keeps StudioPage orchestration separate from the optional loader catalog", () => {
    const page = moduleEdges("./StudioCuttoonEditorHost.tsx");

    expect(page.valueImports).toContain("./studio-page-lazy-ui");
    for (const specifier of REPRESENTATIVE_OPTIONAL_SURFACES) {
      expect(page.valueImports).not.toContain(specifier);
      expect(page.dynamicImports).not.toContain(specifier);
    }
  });

  it("retains literal, statically analyzable lazy boundaries in the registry", () => {
    const registry = moduleEdges("./studio-page-lazy-ui.ts");

    expect(registry.source).not.toContain("import.meta.glob");
    expect(registry.source).toContain("lazyRetry(");
    expect(registry.dynamicImports.length).toBeGreaterThanOrEqual(70);
    for (const specifier of REPRESENTATIVE_OPTIONAL_SURFACES) {
      expect(registry.valueImports).not.toContain(specifier);
      expect(registry.dynamicImports.filter((candidate) => candidate === specifier)).toEqual([
        specifier,
      ]);
    }
  });

  it("injects filter intent from the Host while the registry owns the single activation loader", () => {
    const intent = moduleEdges("./filter/filter-dialog-intent.ts");
    const registry = moduleEdges("./studio-page-lazy-ui.ts");
    const page = moduleEdges("./StudioCuttoonEditorHost.tsx");

    expect(intent.valueImports).toEqual(["react"]);
    expect(intent.dynamicImports).toEqual([]);
    expect(intent.source).toContain("useContext(StudioFilterDialogIntentContext)");
    expect(page.source).toContain("<StudioFilterDialogIntentContext value={preloadStudioFilterDialog}>");
    expect(page.source.indexOf("<StudioFilterDialogIntentContext value="))
      .toBeLessThan(page.source.indexOf("<StudioDccWorkbenchRoute"));
    expect(registry.dynamicImports.filter((specifier) => specifier === "./filter/StudioFilterDialog"))
      .toEqual(["./filter/StudioFilterDialog"]);
    expect(registry.valueImports).not.toContain("./filter/StudioFilterDialog");
    expect(page.valueImports).not.toContain("./filter/StudioFilterDialog");
    expect(page.dynamicImports).not.toContain("./filter/StudioFilterDialog");
    for (const [consumerPath, intentOwner] of [
      ["./StudioMobileEditingDock.tsx", "./filter/StudioMobileFilterSelect"],
      ["./filter/StudioMobileFilterSelect.tsx", "./filter-dialog-intent"],
      ["./StudioRasterToolRecoveryPanel.tsx", "./filter/filter-dialog-intent"],
      ["./workspace/StudioMainMenu.tsx", "../filter/filter-dialog-intent"],
    ] as const) {
      const consumer = moduleEdges(consumerPath);
      expect(consumer.valueImports).toContain(intentOwner);
      expect(consumer.valueImports.some((specifier) => /(?:^|\/)studio-page-lazy-ui$/.test(specifier))).toBe(false);
      expect(consumer.dynamicImports.some((specifier) => /(?:^|\/)StudioFilterDialog$/.test(specifier))).toBe(false);
    }
    expect(moduleEdges("./StudioMobileEditingDock.tsx").source).toContain("<StudioMobileFilterSelect");
    const menuIntent = moduleEdges("./workspace/main-menu-intent-preload.ts");
    expect(menuIntent.valueImports).toEqual([]);
    expect(menuIntent.source).toContain("preloadFilterDialog();");
  });

  it("defers capture readiness and save projection until user intent", () => {
    const page = moduleEdges("./StudioCuttoonEditorHost.tsx");
    // Intentional change (2026-08, B-09): the save orchestration that consumes the
    // save-payload runtime moved to studio-page-save-pipeline.ts — the lazy-chunk
    // contract now covers both the page and the extracted pipeline.
    const savePipeline = moduleEdges("./studio-page-save-pipeline.ts");
    const registry = moduleEdges("./studio-page-lazy-ui.ts");

    for (const specifier of USER_TRIGGERED_STUDIO_RUNTIMES) {
      expect(page.valueImports, `${specifier} must leave the StudioPage static graph`).not.toContain(
        specifier
      );
      expect(page.dynamicImports, `${specifier} must keep one registry-owned loader`).not.toContain(
        specifier
      );
      expect(
        savePipeline.valueImports,
        `${specifier} must leave the save-pipeline static graph`
      ).not.toContain(specifier);
      expect(
        savePipeline.dynamicImports,
        `${specifier} must keep one registry-owned loader`
      ).not.toContain(specifier);
      expect(
        registry.dynamicImports.filter((candidate) => candidate === specifier),
        `${specifier} must retain one literal Vite boundary`
      ).toEqual([specifier]);
    }

    expect(registry.source).toContain("studioCaptureReadinessRuntimeLoader.preload()");
    expect(registry.source).toContain("studioSavePayloadRuntimeLoader.preload()");
    expect(registry.source).toMatch(
      /function preloadStudioExportMenuPanel\(\): void \{[\s\S]*?preloadStudioCaptureReadinessRuntime\(\);[\s\S]*?\}/u
    );
    expect(page.source).toContain("await loadStudioCaptureReadinessRuntime()");
    expect(savePipeline.source).toContain("await loadStudioSavePayloadRuntime()");
    expect(page.source).toContain("preloadStudioCaptureReadinessRuntime();");
    expect(page.source).toContain("preloadStudioSavePayloadRuntime();");
    expect(savePipeline.source).toContain("preloadStudioSavePayloadRuntime();");
  });

  it("keeps shared preload promises in the registry instead of recreating them per render", () => {
    const registry = moduleEdges("./studio-page-lazy-ui.ts").source;

    expect(registry).toContain("const studioAssetMenuPanelLoader = createStudioIntentLazyLoader(");
    expect(registry).toContain("studioAssetMenuPanelLoader.load,");
    expect(registry).toContain("studioAssetMenuPanelLoader.preload();");
    expect(registry).toContain("const studioStockImagePanelLoader = createStudioIntentLazyLoader(");
    expect(registry).toContain("studioStockImagePanelLoader.load,");
    expect(registry).toContain("studioStockImagePanelLoader.preload();");
    expect(registry).toContain("const studioIntegrationsSettingsPanelLoader = createStudioIntentLazyLoader(");
    expect(registry).toContain("studioIntegrationsSettingsPanelLoader.load,");
    expect(registry).toContain("studioIntegrationsSettingsPanelLoader.preload();");
    expect(registry).toContain("const studioExportMenuPanelLoader = createStudioIntentLazyLoader(");
    expect(registry).toContain("studioExportMenuPanelLoader.load,");
    expect(registry).toContain("studioExportMenuPanelLoader.preload();");
    expect(registry).toContain("const studioColorPopoverLoader = createStudioIntentLazyLoader(");
    expect(registry).toContain("studioColorPopoverLoader.load,");
    expect(registry).toContain("studioColorPopoverLoader.preload();");
  });

  it("loads the filter dialog from user intent and shares the registry request with activation", () => {
    const page = moduleEdges("./StudioCuttoonEditorHost.tsx").source;
    const registry = moduleEdges("./studio-page-lazy-ui.ts").source;
    const openStart = page.indexOf("async function openStudioFilter(");
    const firstAwait = page.indexOf("await ", openStart);
    const intentPreload = page.indexOf("preloadStudioFilterDialog();", openStart);

    // The Host owns the import, explicit command and context value. In particular, idle
    // callbacks/timers must not quietly pull the optional dialog back into startup.
    expect(page.match(/\bpreloadStudioFilterDialog\b/gu)).toHaveLength(4);
    expect(page.match(/\bpreloadStudioFilterDialog\(\)/gu)).toHaveLength(1);
    expect(openStart).toBeGreaterThan(0);
    expect(intentPreload).toBeGreaterThan(openStart);
    expect(intentPreload).toBeLessThan(firstAwait);
    expect(registry).toMatch(
      /const StudioFilterDialog = lazyRetry\(\s*studioFilterDialogLoader\.load,/u,
    );
    expect(registry).toMatch(
      /function preloadStudioFilterDialog\(\): void \{\s*studioFilterDialogLoader\.preload\(\);\s*\}/u,
    );
  });

  it("keeps the mobile Inspector modal boundary active while its lazy chunk loads", () => {
    const page = readStudioCuttoonEditorSource();
    const fallbackModule = moduleEdges("./studio-cuttoon-editor/StudioInspectorAsideFallback.tsx").source;
    const fallbackStart = fallbackModule.indexOf("export function StudioInspectorAsideFallback");
    const fallbackEnd = fallbackModule.length;
    const fallback = fallbackModule.slice(fallbackStart, fallbackEnd);
    const usageStart = page.indexOf("<StudioInspectorAsideFallback");
    const usageEnd = page.indexOf("/>", usageStart);
    const usage = page.slice(usageStart, usageEnd);

    expect(fallbackStart).toBeGreaterThanOrEqual(0);
    expect(fallbackEnd).toBeGreaterThan(fallbackStart);
    expect(usageStart).toBeGreaterThanOrEqual(0);
    expect(usageEnd).toBeGreaterThan(usageStart);
    expect(fallback).toContain('propsSheetRef: import("react").RefObject<HTMLElement | null>');
    expect(fallback).toContain("ref={propsSheetRef}");
    expect(fallback).toContain('role={isMobile ? "dialog" : undefined}');
    expect(fallback).toContain("aria-modal={isMobile ? true : undefined}");
    expect(fallback).toContain("tabIndex={isMobile ? -1 : undefined}");
    expect(fallback).toContain("studioMobileSheetSizeStyle(snap, safeKeyboardInset)");
    expect(fallback).not.toContain('height: "min(62dvh, 32rem)"');
    expect(usage).toContain("propsSheetRef={propsSheetRef}");
    expect(usage).toContain("snap={mobileInspectorSnap}");
  });

  it("exposes an intent-preloadable drawing palette stack through one registry-owned lazyRetry boundary", () => {
    const registry = moduleEdges("./studio-page-lazy-ui.ts");

    expect(
      registry.dynamicImports.filter(
        (specifier) => specifier === "./brush/StudioDrawingPaletteStack"
      )
    ).toEqual(["./brush/StudioDrawingPaletteStack"]);
    expect(registry.valueImports).not.toContain("./brush/StudioDrawingPaletteStack");
    expect(registry.source).toMatch(
      /const studioDrawingPaletteStackLoader = createStudioIntentLazyLoader\(\(\) =>[\s\S]*?import\("\.\/brush\/StudioDrawingPaletteStack"\)[\s\S]*?default: mod\.StudioDrawingPaletteStack/u
    );
    expect(registry.source).toMatch(
      /const StudioDrawingPaletteStack = lazyRetry\(\s*studioDrawingPaletteStackLoader\.load,\s*"StudioDrawingPaletteStack"\s*\)/u
    );
    expect(registry.source).toMatch(
      /function preloadStudioDrawingPaletteStack\(\): void \{\s*studioDrawingPaletteStackLoader\.preload\(\);\s*\}/u
    );
    expect(registry.source).toMatch(
      /export \{[\s\S]*?\bStudioDrawingPaletteStack,[\s\S]*?\}/u
    );
    expect(registry.source).toMatch(
      /export \{[\s\S]*?\bpreloadStudioDrawingPaletteStack,[\s\S]*?\}/u
    );
  });

  it("loads one comments session boundary without a nested panel waterfall", () => {
    const registry = moduleEdges("./studio-page-lazy-ui.ts");
    const session = moduleEdges("./StudioCommentsPanelSession.tsx");

    expect(
      registry.dynamicImports.filter(
        (specifier) => specifier === "./StudioCommentsPanelSession"
      )
    ).toEqual(["./StudioCommentsPanelSession"]);
    expect(registry.dynamicImports).not.toContain("./StudioCommentsPanel");
    expect(registry.valueImports).not.toContain("./StudioCommentsPanelSession");
    expect(
      session.valueImports.filter((specifier) => specifier === "./StudioCommentsPanel")
    ).toEqual(["./StudioCommentsPanel"]);
    expect(session.dynamicImports).toEqual([]);
    expect(session.valueImports).not.toContain("./studio-page-lazy-ui");
    expect(registry.source).toContain("studioCommentsPanelSessionLoader.load");
    expect(registry.source).toContain("studioCommentsPanelSessionLoader.preload()");
    expect(registry.source).toContain("preloadStudioCommentsPanelSession");
    expect(moduleEdges("./StudioCuttoonEditorHost.tsx").source).toContain(
      "preloadStudioCommentsPanelSession();"
    );
  });
});
