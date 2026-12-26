import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { canSelectStudioBg3dBundledAsset, getStudioBg3dEnvironmentAssetByHash } from "./studio-bg3d-environment-catalog";
import { STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE } from "./studio-bg3d-placement-session";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { captureStageImportLayout, placeStageImport } from "./studio-stage-scene-offset";
import { stageTabletop } from "./studio-stage-tabletop";

/** 독립된 인물만 있는 새 장면에서 책상 미리보기의 첫 바닥점만 제안한다. */
export function suggestStudioBg3dDeskFloorPoint(
  h: StudioBg3dEditorHostBag, asset: StudioBg3dPlacementPreviewAsset, view: StudioBg3dCameraSettings | undefined,
) {
  if (h.operation !== "insert" || h.initialScene || h.initialDataUrl || h.openedUnappliedDraft
    || h.sharedCharacters?.length || h.sharedCharacterCaptureElementIds?.length) return;
  const attachment = h.attachmentByStorageModelIdRef.current.get(asset.modelId);
  if (attachment?.source !== "bundled" || !stageTabletop(attachment.hash)) return;
  const entry = getStudioBg3dEnvironmentAssetByHash(attachment.hash);
  if (entry?.kind !== "prop" || entry.id !== asset.modelId || entry.byteSize !== attachment.byteSize
    || !canSelectStudioBg3dBundledAsset(entry.id)) return;

  const live = h.physicsRuntimeSourceRef.current;
  if (live.primitives.length || live.document.pinnedVersionedCut || live.document.sceneRecipe) return;
  const actors = live.customModels.filter(model => model.visible !== false && h.effectivelyVisibleLayerIds?.has(model.id) !== false);
  if (!actors.length) return;
  const identify = createStageModelResolver(h);
  if (actors.some(actor => actor.parentId || actor.linkedSourceId || actor.handGrip || identify(actor).kind !== "character")) return;
  if (!view) return "unavailable";
  for (const actor of actors) {
    const root = h.primitiveObjectsRef?.current.get(actor.id);
    if (h.failedCloneIds?.has(actor.id) || h.readyCloneIds?.has(actor.id) === false
      || !root || !stageModelTransformCurrent(actor, root)) return "unavailable";
  }

  // 고스트는 월드 회전 0에서 시작한다. 이미 비어 있는 카메라 목표점은 그대로 둔다.
  const layout = captureStageImportLayout({ customModels: actors, primitiveObjectsRef: h.primitiveObjectsRef },
    "prop", view, () => "cast", { position: view.target, rotationYRadians: 0 });
  if (!layout) return;
  const [width, height, depth] = asset.size;
  const c = Math.abs(layout.right.x), s = Math.abs(layout.right.z);
  const halfWidth = (width * c + depth * s) / 2, halfDepth = (depth * c + width * s) / 2;
  if (!layout.obstacles.some(box => Math.abs(box.x) < box.halfWidth + halfWidth
    && Math.abs(box.z) < box.halfDepth + halfDepth && (box.bottom ?? 0) <= height)) return;
  const { position: [x, , z] } = placeStageImport(layout, width, depth, height);
  if (Math.abs(x) + width / 2 <= STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE
    && Math.abs(z) + depth / 2 <= STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE) return [x, z] as const;
}
