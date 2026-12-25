import type { StudioCc0Asset, StudioCc0SceneObjectInstance } from "../assets/cc0-asset-delivery";
import type { StudioMarketplacePackApplyOptions } from "../assets/marketplace-deep-link-auto-apply";
import type { StudioMarketplaceApplyContextValue } from "../assets/StudioMarketplaceApplyContext";
import type { StudioBg3dSceneDocument } from "../bg3d/studio-bg3d-scene-document";
import type { StudioSavedBrush } from "../brush/studio-brush-library";
import type { StudioFilterDraft, StudioFilterKind } from "../filter/studio-filter-menu";
import type { El } from "../studio-element-model";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import type { StudioInspectorRoute } from "../studio-inspector-layout";
import type { DrawMode } from "../workspace/editor-tool-model";
import { bi } from "../cuttoon-editor/host/bi";

export interface CreateStudioHostMarketplaceApplyDeps {
  readonly applySavedBrush: (saved: StudioSavedBrush) => void;
  readonly setMenu: (menu: "scene" | null) => void;
  readonly setColor: (hex: string) => void;
  readonly rememberColor: (hex: string) => void;
  readonly activatePrimaryCanvasTool: (tool: "draw" | "select", drawMode?: DrawMode) => unknown;
  readonly openInspectorRoute: (
    route: StudioInspectorRoute,
    mobileSheet: "draw" | null,
  ) => void;
  readonly isMobile: boolean;
  readonly selected: El | null;
  readonly openStudioFilter: (
    kind: StudioFilterKind,
    draft?: StudioFilterDraft,
  ) => Promise<boolean>;
  readonly setError: (message: string | null) => void;
  readonly setStatusNotice: (message: string | null) => void;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly collaborationDocumentLocked: boolean;
  readonly activeSurfaceReviewLocked: boolean;
  readonly setSceneSimilarAnchorId: (id: string | null) => void;
  readonly openBackground3dFromMenu: () => void;
  readonly setBg3dInitialScene: (scene: StudioBg3dSceneDocument | undefined) => void;
  readonly messages: {
    readonly filterPreviewFailed: () => string;
    readonly modelOpening: (name: string) => string;
    readonly modelOpened: (name: string) => string;
    readonly modelOpenFailed: () => string;
  };
}

export function createStudioHostMarketplaceApplyValue(
  deps: CreateStudioHostMarketplaceApplyDeps,
): StudioMarketplaceApplyContextValue {
  return {
    applyInstalledPack: async (
      pack: StudioCreatorPackDefinition,
      options?: StudioMarketplacePackApplyOptions,
    ) => {
      const { applyInstalledStudioCreatorPackNow } = await import(
        "../assets/marketplace-deep-link-auto-apply"
      );
      let redirectedToAdjustmentLayer = false;
      const result = await applyInstalledStudioCreatorPackNow(pack, {
        applySavedBrush: (saved) => {
          deps.applySavedBrush(saved);
          deps.setMenu(null);
        },
        applyColor: (hex) => {
          deps.setColor(hex);
          deps.rememberColor(hex);
          deps.activatePrimaryCanvasTool("draw", "pen");
          deps.setMenu(null);
          deps.openInspectorRoute({ primary: "properties" }, deps.isMobile ? "draw" : null);
        },
        openStudioFilter: async (kind, draft) => {
          if (deps.selected?.type === "image" && deps.selected.adjustmentLayer) {
            redirectedToAdjustmentLayer = true;
            await deps.openStudioFilter(kind, draft);
            deps.setMenu(null);
            return true;
          }
          const opened = await deps.openStudioFilter(kind, draft);
          if (opened) deps.setMenu(null);
          return opened;
        },
      }, options);
      if (redirectedToAdjustmentLayer) {
        const message = bi(
          "보정 레이어의 필터 관리 패널을 열었어요. 여기에서 효과를 추가하거나 편집하세요.",
          "Opened the adjustment layer's filter controls. Add or edit effects there.",
        );
        deps.setError(null);
        deps.setStatusNotice(message);
        return { status: "applied" as const, message };
      }
      if (result.status === "applied") {
        deps.setError(null);
        deps.setStatusNotice(result.message);
        deps.announceDrawingShortcut(result.message);
        return result;
      }
      if (result.status === "skipped") {
        return {
          status: "error" as const,
          message: deps.messages.filterPreviewFailed(),
        };
      }
      deps.setError(result.message);
      return result;
    },
    openBundledPack: async (
      pack: StudioCreatorPackDefinition,
      entryId?: string,
    ) => {
      const { openStudioMarketplaceCatalog } = await import(
        "../assets/marketplace-catalog-open"
      );
      let openedTemplate = false;
      const result = await openStudioMarketplaceCatalog(pack, {
        isCurrent: () => true,
        canMutate: () => !deps.collaborationDocumentLocked && !deps.activeSurfaceReviewLocked,
        openTemplate: (id) => {
          openedTemplate = true;
          deps.setMenu("scene");
          deps.setSceneSimilarAnchorId(id);
        },
        openBackground3d: deps.openBackground3dFromMenu,
        setInitialScene: deps.setBg3dInitialScene,
      }, entryId);
      if (result.status === "opened") {
        if (!openedTemplate) deps.setMenu(null);
        deps.setError(null);
        deps.setStatusNotice(result.message);
      } else {
        deps.setError(result.message);
      }
      return result;
    },
    placeCc0ModelIn3d: async (
      instance: StudioCc0SceneObjectInstance,
      asset: StudioCc0Asset,
    ): Promise<boolean> => {
      deps.setStatusNotice(deps.messages.modelOpening(asset.name));
      try {
        const { prepareStudioMarketplaceCc0ModelScene } = await import(
          "../assets/marketplace-cc0-model"
        );
        const scene = await prepareStudioMarketplaceCc0ModelScene(
          asset.id,
          { isCurrent: () => true },
          {
            id: asset.id,
            title: asset.name,
            glbUrl: instance.modelUrl,
            relativePath: asset.path,
            license: "CC0 1.0",
            author: asset.provider,
            bytes: asset.bytes,
            sha256: asset.sha256,
          },
        );
        deps.openBackground3dFromMenu();
        deps.setBg3dInitialScene(scene);
        deps.setMenu(null);
        deps.setError(null);
        deps.setStatusNotice(deps.messages.modelOpened(asset.name));
        return true;
      } catch (caught: unknown) {
        deps.setError(
          caught instanceof Error && caught.message.trim()
            ? caught.message
            : deps.messages.modelOpenFailed(),
        );
        return false;
      }
    },
  };
}
