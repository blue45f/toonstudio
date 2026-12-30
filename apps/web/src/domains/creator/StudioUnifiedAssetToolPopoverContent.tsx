import { Suspense, useEffect, useState } from "react";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { assetWorkspaceText as bi } from "./asset-workspace/studio-unified-asset-workspace-model";
import { r3c07StatusText } from "./studio-panel-extended-status-i18n";

import { STUDIO_RASTER_ASSETS } from "./render/studio-raster-assets";

import { StudioAssetLegacyPanel } from "./StudioAssetLegacyPanel";
import { useStudioArtworkPropAction } from "./cuttoon-editor/useStudioArtworkPropAction";
import { readSerialReverseAssetMetadata } from "./assets/serial-reverse-asset-store";
import {
  insertStudioAssetWithProvenance,
  studioBundleSourceCreditProperties,
} from "./catalog/studio-bundle-source-credit";
import { StudioUnifiedAssetWorkspace } from "./StudioUnifiedAssetWorkspace";
import { studioPageCanvasWidth } from "./canvas/studio-page-canvas-size";
import { BG_SCENES } from "./studio-bg-scenes";
import { BG_SCENES_EXTRA } from "./workspace/bg-scenes-extra";
import { elBounds } from "./workspace/element-geometry";
import { listStudioElementLibrary } from "./workspace/elements-catalog";
import {
  decorateStudioGenerated2dAsset,
  STUDIO_GENERATED_BG_SCENES,
  STUDIO_GENERATED_ELEMENT_ITEMS,
} from "./workspace/generated-2d-catalog";
import { createCanvasImageElement } from "./studio-image-placement";
import {
  resolveStudioInsertPlacement,
  type StudioInsertActionId,
  type StudioInsertPlacementMode,
} from "./workspace/insert-hub-model";
import { SCENE_TEMPLATES } from "./workspace/scene-templates";
import {
  buildStudioUnifiedAssetCatalog,
  type StudioUnifiedAssetItem,
} from "./workspace/unified-asset-catalog";

import type { StudioToolBeltContentProps } from "./StudioToolBeltContent";

const StudioProductionAssets = lazyRetry(
  () => import("./asset-workspace/StudioProductionAssets").then(module => ({ default: module.StudioProductionAssets })),
  "StudioProductionAssets",
);

const INSERT_REVIEW_LOCKED_MESSAGE =
  "이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 항목을 삽입해 주세요.";

export interface StudioUnifiedAssetToolPopoverContentProps {
  readonly toolBelt: StudioToolBeltContentProps;
}

interface InsertSelectionBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function assertInsertMutationAllowed(
  toolBelt: StudioToolBeltContentProps,
): void {
  if (toolBelt.activeSurfaceReviewLocked) {
    throw new Error(INSERT_REVIEW_LOCKED_MESSAGE);
  }
}

function resolveSelectionBounds(
  toolBelt: StudioToolBeltContentProps,
): InsertSelectionBounds | null {
  if (!toolBelt.selected) return null;
  const bounds = elBounds(toolBelt.selected);
  if (
    !Number.isFinite(bounds.x)
    || !Number.isFinite(bounds.y)
    || !Number.isFinite(bounds.w)
    || !Number.isFinite(bounds.h)
    || bounds.w <= 0
    || bounds.h <= 0
  ) return null;
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.w,
    height: bounds.h,
  };
}

function routeUnifiedAsset(
  item: StudioUnifiedAssetItem,
  toolBelt: StudioToolBeltContentProps,
  placementMode: StudioInsertPlacementMode,
  selectionBounds: InsertSelectionBounds | null,
): boolean | void | Promise<boolean | void> {
  const handlers = toolBelt.stableHandlers;
  switch (item.source.kind) {
    case "background":
      assertInsertMutationAllowed(toolBelt);
      return handlers.addBgScene(item.source.value);
    case "scene-template":
      assertInsertMutationAllowed(toolBelt);
      return handlers.addSceneTemplate(item.source.value).then((result) => result !== false);
    case "element":
      assertInsertMutationAllowed(toolBelt);
      return handlers.addCatalogElement(item.source.value);
    case "builtin-raster":
      assertInsertMutationAllowed(toolBelt);
      return handlers.addBuiltinRasterAsset(item.source.value);
    case "object-3d":
      assertInsertMutationAllowed(toolBelt);
      toolBelt.setMenu(null);
      handlers.openStudioObjectInsert({
        openTarget: item.source.value.openTarget,
        sourceId: item.source.value.sourceId,
      });
      return true;
    case "local": {
      assertInsertMutationAllowed(toolBelt);
      const asset = item.source.value;
      const canvasWidth = studioPageCanvasWidth(toolBelt.activePage);
      const placement = resolveStudioInsertPlacement(placementMode, {
        canvasWidth,
        canvasHeight: toolBelt.canvasH,
        selectionBounds,
      });
      if (asset.kind === "bg3d" && handlers.insertSavedBg3dMaterial) {
        return handlers.insertSavedBg3dMaterial(asset, { placement });
      }
      if (!placement) {
        return insertStudioAssetWithProvenance(asset, handlers.addRenderedImage);
      }
      const placed = createCanvasImageElement({
        id: `insert-preview:${asset.id}`,
        src: asset.dataUrl,
        canvasWidth,
        canvasHeight: toolBelt.canvasH,
        sourceWidth: asset.width,
        sourceHeight: asset.height,
        placement,
      });
      return (async () => {
        const serialMeta = (await readSerialReverseAssetMetadata(asset.id))
          ?? (asset.contentHash ? await readSerialReverseAssetMetadata(asset.contentHash) : null);
        return handlers.addRenderedImage(
          asset.dataUrl,
          asset.width,
          asset.height,
          serialMeta?.aiProvenance,
          undefined,
          {
            ...studioBundleSourceCreditProperties(asset),
            ...(serialMeta ? {
              name: serialMeta.name,
              sourceRights: serialMeta.sourceRights,
              ...(serialMeta.aiProvenance ? { aiProvenance: serialMeta.aiProvenance } : {}),
            } : {}),
            x: placed.x,
            y: placed.y,
            width: placed.width,
            height: placed.height,
          },
        );
      })();
    }
    case "native-tool":
      toolBelt.setMenu(item.source.value.menu);
      return true;
    default:
      throw new Error(r3c07StatusText("studio.panelStatus.r3c07.unifiedPopover.unsupportedKind", { id: item.id }, "지원하지 않는 통합 소재 종류예요: {id}"));
  }
}

function routeInsertAction(
  actionId: StudioInsertActionId,
  toolBelt: StudioToolBeltContentProps,
): boolean {
  const handlers = toolBelt.stableHandlers;
  switch (actionId) {
    case "text":
      assertInsertMutationAllowed(toolBelt);
      handlers.addText(undefined, true);
      toolBelt.setMenu(null);
      return true;
    case "bubble":
      toolBelt.setMenu("bubble");
      return true;
    case "upload":
      return true;
    case "stock":
      toolBelt.setMenu("stockImage");
      return true;
    case "template":
      toolBelt.setMenu("template");
      return true;
    case "collage":
      toolBelt.setMenu("collage");
      return true;
    case "elements":
      toolBelt.setMenu("elements");
      return true;
    case "scene":
      toolBelt.setMenu("scene");
      return true;
    case "clip":
      toolBelt.setMenu("clip");
      return true;
    case "sticker":
      toolBelt.setMenu("sticker");
      return true;
    case "emeres":
      toolBelt.setMenu("emeres");
      return true;
    case "background3d":
      toolBelt.setMenu(null);
      toolBelt.setBg3dOpen(true);
      return true;
    case "ai":
      toolBelt.setMenu("aiAssist");
      return true;
    default: {
      const neverAction: never = actionId;
      throw new Error(r3c07StatusText("studio.panelStatus.r3c07.unifiedPopover.unsupportedAction", { action: String(neverAction) }, "지원하지 않는 삽입 동작이에요: {action}"));
    }
  }
}

export function StudioUnifiedAssetToolPopoverContent({
  toolBelt,
}: StudioUnifiedAssetToolPopoverContentProps) {
  const [, setSerialCacheVersion] = useState(0);
  useEffect(() => {
    let active = true;
    void import("./assets/serial-reverse-asset-store")
      .then((mod) => mod.loadSerialReverseAssetCache())
      .then(() => {
        if (active) setSerialCacheVersion((version) => version + 1);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const selectionBounds = resolveSelectionBounds(toolBelt);
  const items = buildStudioUnifiedAssetCatalog({
    rasterAssets: STUDIO_RASTER_ASSETS,
    backgrounds: [
      ...STUDIO_GENERATED_BG_SCENES,
      ...BG_SCENES,
      ...BG_SCENES_EXTRA,
      ...toolBelt.studioOptionalAssets.bgSceneSections.flatMap(
        (section) => section.scenes,
      ),
    ],
    elements: [
      ...STUDIO_GENERATED_ELEMENT_ITEMS,
      ...listStudioElementLibrary(),
    ],
    sceneTemplates: [
      ...SCENE_TEMPLATES,
      ...toolBelt.sceneTemplates.templates,
    ],
    localAssets: toolBelt.assets,
  }).map(decorateStudioGenerated2dAsset);
  const begin = toolBelt.stableHandlers.beginSourceInsert;
  const initialView = toolBelt.assetTab === "community" ? "library" : "discover";
  const artwork = useStudioArtworkPropAction();

  return (
    <>
      {artwork.entry}
      <div className={artwork.open ? "hidden" : "contents"}>
      <StudioUnifiedAssetWorkspace
        initialView={initialView}
        productionContent={begin ? (
          <Suspense fallback={<p role="status">{bi("보관함 여는 중…", "Opening library…")}</p>}>
            <StudioProductionAssets
              key={JSON.stringify([toolBelt.activePage.id, toolBelt.masterEditMode])}
              begin={begin}
              locked={toolBelt.activeSurfaceReviewLocked || toolBelt.pageEditLocked || toolBelt.collaborationDocumentLocked}
              onDone={() => toolBelt.setMenu(null)}
            />
          </Suspense>
        ) : undefined}
        items={items}
        legacyContent={<StudioAssetLegacyPanel toolBelt={toolBelt} />}
        selectionPlacementAvailable={selectionBounds !== null}
        reviewLocked={toolBelt.activeSurfaceReviewLocked}
        onUseItem={(item, placementMode = "auto") =>
          routeUnifiedAsset(item, toolBelt, placementMode, selectionBounds)}
        onUseAction={(actionId) => routeInsertAction(actionId, toolBelt)}
        onUploadImage={async (event) => {
          assertInsertMutationAllowed(toolBelt);
          await toolBelt.stableHandlers.onPickImage(event);
        }}
        onOpenAi={(prompt) => {
          if (prompt) {
            toolBelt.stableHandlers.applyAiAssistPresetPrompt("background", prompt);
          }
          toolBelt.setMenu("aiAssist");
        }}
      />
      </div>
    </>
  );
}
