import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

const wrapperSource = read("../StudioAssetToolPopoverWorkspace.tsx");
const contentSource = read("../StudioUnifiedAssetToolPopoverContent.tsx");
const workspaceSource = read("../StudioUnifiedAssetWorkspace.tsx");
const resultsSource = read("../asset-workspace/StudioUnifiedAssetWorkspaceResults.tsx");
const detailSource = read("../asset-workspace/StudioUnifiedAssetWorkspaceDetail.tsx");
const sessionSource = read("../asset-workspace/studio-unified-asset-workspace-state.ts");
const workspaceCss = read("../asset-workspace/studio-unified-asset-workspace.css");
const previewSource = read("../StudioUnifiedAssetPreviewSurface.tsx");
const gltfLoaderSource = read("../bg3d/studio-bg3d-gltf-loader.ts");
const previewModelSource = read("../workspace/unified-asset-preview.ts");
const insertModelSource = read("../workspace/insert-hub-model.ts");
const lazySource = read("../workspace/unified-asset-lazy-ui.ts");
const createModeGroupsSource = read("../StudioToolBeltCreateModeGroups.tsx");
// 스튜디오 전용 규칙의 정본은 studio-route.css다(globals.css 머리말 정책 — 스튜디오
// 규칙은 그쪽에만 두고 스튜디오 라우트 청크에서만 로드한다).
const studioRouteSource = read("../../../shared/styles/studio-route.css");
const floatingLayoutsSource = read("../studio-floating-menu-layouts.ts");

describe("Studio asset workspace boundaries", () => {
  it("loads unified catalogs and the visual workspace only after the asset menu is active", () => {
    expect(wrapperSource).toContain('if (toolBelt.menu !== "asset")');
    expect(wrapperSource).toContain(
      "<LazyStudioUnifiedAssetToolPopoverContent toolBelt={toolBelt} />",
    );
    expect(wrapperSource).toContain("<Suspense");
    expect(lazySource).toContain(
      'import("../StudioUnifiedAssetToolPopoverContent")',
    );

    for (const heavyModule of [
      "./studio-bg-scenes",
      "./workspace/bg-scenes-extra",
      "./workspace/scene-templates",
      "./workspace/unified-asset-catalog",
      "./workspace/insert-hub-model",
      "./StudioUnifiedAssetWorkspace",
    ]) {
      expect(wrapperSource).not.toContain(heavyModule);
      expect(contentSource).toContain(heavyModule);
    }
    expect(contentSource).not.toContain("./StudioInsertHubWorkspace");
  });

  it("keeps persisted browser storage lazy and transient state above responsive portal remounts", () => {
    expect(contentSource).not.toContain("window.localStorage");
    expect(workspaceSource).toContain("window.localStorage");
    expect(workspaceSource).toContain("loadStudioInsertHubPreferences");
    expect(workspaceSource).toContain("saveStudioInsertHubPreferences");
    expect(insertModelSource).toContain("STUDIO_INSERT_HUB_MAX_RECENTS");
    expect(insertModelSource).toContain("STUDIO_INSERT_HUB_MAX_FAVORITES");
    expect(sessionSource).not.toContain("window.localStorage");
    expect(sessionSource).toContain("claimPending");
    expect(createModeGroupsSource).toContain("<StudioUnifiedAssetWorkspaceSessionProvider>");
  });

  it("ships cold-entry 2D, template, and 3D catalogs without legacy tab visits", () => {
    expect(contentSource).toContain(
      'import { BG_SCENES } from "./studio-bg-scenes"',
    );
    expect(contentSource).toContain(
      'import { BG_SCENES_EXTRA } from "./workspace/bg-scenes-extra"',
    );
    expect(contentSource).toContain(
      'import { SCENE_TEMPLATES } from "./workspace/scene-templates"',
    );
    expect(contentSource).toContain("...BG_SCENES");
    expect(contentSource).toContain("...BG_SCENES_EXTRA");
    expect(contentSource).toContain("...SCENE_TEMPLATES");
    expect(previewModelSource).toContain('kind: "three"');
    expect(previewModelSource).toContain('kind: "scene-template"');
  });

  it("uses actual template maps and lazy Three.js previews instead of generic icons", () => {
    expect(previewSource).toContain("<StudioSceneTemplateMap");
    expect(previewSource).toContain('import("three")');
    expect(previewSource).toContain('await import("./bg3d/studio-bg3d-gltf-loader")');
    expect(previewSource).toContain("loader.loadAsync(source.url)");
    expect(gltfLoaderSource).toContain('import("three/examples/jsm/loaders/GLTFLoader.js")');
    expect(previewSource).toContain('canvasToDataUrlAsync(renderer.domElement, "image/webp", 0.86)');
    expect(previewSource).toContain("disposeObject");
    expect(resultsSource).toContain("<StudioUnifiedAssetPreviewSurface");
    expect(detailSource).toContain("<StudioUnifiedAssetPreviewSurface");
  });

  it("hands zero-result context to the prompt actually consumed by AI Assist", () => {
    expect(contentSource).toContain("applyAiAssistPresetPrompt(");
    expect(contentSource).toContain('"background"');
    expect(contentSource).not.toContain("setAssetPrompt(prompt)");
  });

  it("opens community deep links without unmounting the visual workspace", () => {
    expect(contentSource).toContain(
      'toolBelt.assetTab === "community" ? "library" : "discover"',
    );
    expect(contentSource).toContain(
      "<StudioAssetLegacyPanel toolBelt={toolBelt} />",
    );
    expect(contentSource).not.toContain(
      '{toolBelt.assetTab === "community" ? (',
    );
  });

  it("applies scene recipes directly after their visual preview", () => {
    expect(contentSource).toContain('case "scene-template":');
    expect(contentSource).toContain(
      "handlers.addSceneTemplate(item.source.value)",
    );
    expect(contentSource).not.toContain('useLabel: "장면 도구 열기"');
  });

  it("removes the duplicate pre-result tab and review stack", () => {
    expect(contentSource).not.toContain("StudioMenuSubtabs");
    expect(contentSource).not.toContain("StudioInsertBatchPreflight");
    expect(contentSource).not.toContain("StudioUnifiedAssetSmartLibrary");
    expect(contentSource).not.toContain("StudioAssetLibraryCollections");
    expect(contentSource).not.toContain("StudioMenuPopoverHeader");
    expect(workspaceSource).toContain('data-studio-asset-workspace-layout="results-first"');
  });

  it("routes native semantic assets to their owned editor", () => {
    expect(contentSource).toContain('case "native-tool":');
    expect(contentSource).toContain(
      "toolBelt.setMenu(item.source.value.menu)",
    );
  });

  it("keeps immediate mutations behind the existing review lock", () => {
    expect(contentSource).toContain("assertInsertMutationAllowed(toolBelt)");
    expect(contentSource).toContain("toolBelt.activeSurfaceReviewLocked");
    expect(contentSource).toContain(
      "await toolBelt.stableHandlers.onPickImage(event)",
    );
    expect(workspaceSource).toContain("reviewLocked");
  });

  it("sizes the desktop asset window for the visual workspace without forcing horizontal scroll", () => {
    // 처음 여는 크기다. 더 넓게 보고 싶으면 사용자가 아래 한계까지 키운다.
    expect(floatingLayoutsSource).toContain("asset: floatingMenuLayout(0.04, 0.12, 620, 720)");
    expect(createModeGroupsSource).toContain("maxWidth: 1320");
    expect(createModeGroupsSource).toContain(
      'contentClassName: "overflow-y-auto overflow-x-hidden"',
    );
  });

  it("uses the asset window as the responsive breakpoint owner", () => {
    expect(workspaceSource).toContain('data-studio-asset-workspace-grid="true"');
    expect(resultsSource).toContain('data-studio-asset-results-grid="true"');
    expect(workspaceSource).not.toContain(
      "lg:grid-cols-[11rem_minmax(22rem,1fr)_20rem]",
    );
    expect(studioRouteSource).toContain("container-name: studio-asset-workspace");
    expect(studioRouteSource).toContain("@container studio-asset-workspace (min-width: 46rem)");
    expect(studioRouteSource).toContain("@container studio-asset-workspace (min-width: 64rem)");
    expect(workspaceCss).toContain("@container studio-unified-assets (min-width: 20rem)");
    expect(workspaceCss).toContain("@container studio-unified-assets (min-width: 64rem)");
  });

  it("1440px 데스크톱 상세 패널이 이중 스크롤로 적용 푸터를 창 밖으로 클립하지 않는다 (AC-009b)", () => {
    const desktopSection = workspaceCss.slice(
      workspaceCss.indexOf("@container studio-unified-assets (min-width: 64rem)"),
    );
    expect(desktopSection).not.toContain("max-block-size: min(64dvh, 43rem)");
    expect(desktopSection).not.toContain("overflow-y: auto");
    expect(detailSource).toContain("data-unavailable-reason");
  });
});
