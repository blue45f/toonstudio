import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { usesStudioBg3dSurfaceMaterialEditing } from "../contracts/studio-bg3d-material-dependencies";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { StudioBg3dAssistantAssetItem as Asset } from "./StudioBg3dSceneAssistantChrome";
import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";
import { copyStudioBg3dNavigationView, isFiniteStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { getStudioBg3dBundledAssetKind, getStudioBg3dEnvironmentAssetByHash } from "./studio-bg3d-environment-catalog";
import { isStudioBg3dModelChangeReady, type StudioBg3dLocationHost } from "./studio-bg3d-location-offer";
import { captureStudioBg3dPlacementRequest } from "./studio-bg3d-placement-request";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";
import { createStageModelResolver, stageCatalogEntryForHash } from "./studio-stage-model-identity";
import { isStageHeldArtwork, stageHeldArtworkNotice } from "./studio-stage-held-artwork-edit";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

export type StagePropSwapHost = StudioBg3dLocationHost & Pick<StudioBg3dEditorHostBag,
  "genericModelSourceFormats" | "canRecastStageFamily" | "placementTokenSequenceRef">;

export interface StagePropSwapOffer {
  readonly name: string;
  readonly blocked?: string;
  readonly accepts: (asset: Asset) => boolean;
  readonly restricted: (asset: Asset) => boolean;
  readonly replace: (asset: Asset, signal: AbortSignal) => Promise<boolean>;
}

function message(ko: string, en: string) {
  return translateBilingualPair("StudioStagePrivateAssets", ko, en);
}

function disabled(name: string, blocked: string): StagePropSwapOffer {
  return { name, blocked, accepts: () => false, restricted: () => false, replace: async () => false };
}

/** 원고의 ID를 유지하므로 컷별 가시성·출력 범위는 허용한다. 모델에 직접 연결한 편집은 버리지 않는다. */
function selectedProp(h: StagePropSwapHost, selection: ReadonlySet<string>) {
  if (selection.size !== 1 || h.frozenCut || h.sharedStageUpdateBlockedReason || h.sceneRecoveryError
    || h.effectiveSelectedSharedCharacterElementId) return;
  const live = h.physicsRuntimeSourceRef.current;
  const prop = live.customModels.find(item => selection.has(item.id));
  if (!prop || h.sharedCharacters.some(actor => actor.elementId === prop.id)) return;
  const { id, modelId } = prop;
  const identity = createStageModelResolver(h)(prop);
  const attachment = h.attachmentByStorageModelIdRef.current.get(modelId);
  if (identity.kind !== "prop" || !attachment || identity.contentHash !== attachment.hash
    || h.storageModelIdByAttachmentIdRef.current.get(attachment.id) !== modelId) return;
  const declared = h.genericModelClassifications.get(modelId);
  const workflow = parseStudioGeneric3dWorkflowMetadata(attachment);
  const kind = getStudioBg3dBundledAssetKind(modelId);
  if (declared && declared !== "prop" || workflow?.classification && workflow.classification !== "prop"
    || kind && kind !== "prop") return;
  const name = prop.name?.trim() || attachment.name;
  if (isStageHeldArtwork(h, id)) return disabled(name, stageHeldArtworkNotice());
  if (prop.handGrip) return disabled(name, message("손에 든 소품은 인물을 선택해 손에서 분리한 뒤 바꿔 주세요.",
    "Select the character and detach the prop from their hand before replacing it."));
  if (prop.parentId || prop.linkedSourceId || [...live.primitives, ...live.customModels].some(item =>
    item.parentId === id || item.linkedSourceId === id)) {
    return disabled(name, message("연결된 소품은 그룹이나 연결을 해제한 뒤 바꿔 주세요.",
      "Ungroup or unlink the prop before replacing it."));
  }
  if (identity.locked || stageLiveSelectionIssue(live, selection) || !h.readyCloneIds.has(id)
    || prop.billboard || prop.animation || prop.pose || prop.morph || prop.constraints || prop.bodyProportions
    || prop.componentRef || prop.skpInteractions || prop.materialSlots?.length || prop.modelTexturePaint || prop.materialOverride
    || usesStudioBg3dSurfaceMaterialEditing(live.document.materialEditing, prop, attachment.hash)) return;
  return { live, prop, attachment, name };
}

/** 타일에 표시한 버전과 동일한 기기 보관함 모델만 선택한다. 원본은 클릭 후 한 번만 불러온다. */
function destination(h: StagePropSwapHost, asset: Asset, oldHash: string) {
  const rows = h.modelLibrary.filter(item => item.id === asset.id);
  const row = rows[0];
  if (!asset.canUse || rows.length !== 1 || !row?.canUse || row.source === "sample" || row.status !== "verified"
    || row.format !== "glb" || !row.contentHash || !row.byteSize || row.contentHash !== asset.contentHash
    || row.contentHash === oldHash || row.name !== asset.name) return;
  const classification = h.genericModelClassifications.get(row.id);
  const known = stageCatalogEntryForHash(row.contentHash);
  const bundled = getStudioBg3dEnvironmentAssetByHash(row.contentHash);
  if (classification && classification !== "prop" || known && known.kind !== "stage-prop"
    || bundled && getStudioBg3dBundledAssetKind(bundled.id) !== "prop") return;
  return row;
}

const running = new WeakSet<StagePropSwapHost["physicsRuntimeSourceRef"]>();

export function offerStagePropSwap(h: StagePropSwapHost): StagePropSwapOffer | undefined {
  const target = selectedProp(h, h.selectedIds);
  if (!target || !("prop" in target)) return target;
  const { live, prop, attachment, name } = target;
  const row = (asset: Asset) => destination(h, asset, attachment.hash);
  const signature = (entry: Bg3dModelLibraryEntry) => JSON.stringify([
    h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, h.operation, live.revision,
    prop.id, prop.modelId, prop.name, prop.position, prop.rotation, prop.scale, attachment.hash,
    entry.id, entry.contentHash, entry.byteSize, entry.updatedAt, entry.commercialUse,
    h.genericModelClassifications.get(entry.id), h.genericModelSourceFormats.get(entry.id),
  ]);
  return {
    name, accepts: asset => !!row(asset), restricted: asset => row(asset)?.commercialUse === false,
    async replace(asset, signal) {
      const ref = h.physicsRuntimeSourceRef;
      const entry = row(asset);
      const session = h.modalAssetSessionRef.current;
      if (signal.aborted || !session || !entry || running.has(ref) || !isStudioBg3dModelChangeReady(h)) return false;
      const previous = signature(entry);
      const selection = h.selectedIdsRef.current;
      const viewport = h.viewportApiRef.current;
      const viewRevision = readStudioBg3dViewportMutationRevision(viewport);
      const readView = () => viewport?.readView() ?? h.pendingInitialCameraRef.current ?? live.document.camera;
      const view = copyStudioBg3dNavigationView(readView());
      const history = h.historyCommandTimelineRef?.current;
      const revision = history?.revision;
      const backend = h.materialBackend, renderer = h.modelRenderer;
      const currentRequest = captureStudioBg3dPlacementRequest(h);
      const isCurrent = () => {
        if (signal.aborted || !currentRequest() || h.selectedIdsRef.current !== selection
          || h.modalAssetSessionRef.current !== session || !h.isModalAssetSessionCurrent(session)
          || h.physicsRuntimeSourceRef !== ref || ref.current !== live
          || h.modelRenderer !== renderer || h.materialBackend !== backend || h.viewportApiRef.current !== viewport
          || readStudioBg3dViewportMutationRevision(viewport) !== viewRevision || !sameStudioBg3dNavigationView(view, readView())
          || h.historyCommandTimelineRef?.current !== history || history?.revision !== revision
          || !isStudioBg3dModelChangeReady(h) || !h.canRecastStageFamily([prop.id])) return false;
        const current = selectedProp(h, selection);
        const next = row(asset);
        return !!next && signature(next) === previous && !!current && "prop" in current
          && current.prop === prop && current.attachment === attachment;
      };
      if (!isFiniteStudioBg3dNavigationView(view) || !isCurrent()) return false;
      running.add(ref);
      try {
        const { swapStageProp } = await import("./studio-stage-prop-swap");
        return isCurrent() && await swapStageProp(h, { live, prop, entry, session, signal, view, isCurrent });
      } catch {
        if (isCurrent()) h.setError(message("소품의 원본, 사용 권한 또는 크기를 확인할 수 없어 장면을 유지했어요.",
          "The model, permissions or size could not be verified. The scene is unchanged."));
        return false;
      } finally {
        running.delete(ref);
      }
    },
  };
}
