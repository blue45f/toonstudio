import type { Object3D } from "three";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { readStudioBg3dObjectWorldBounds, type StudioBg3dViewportFramingState } from "./studio-bg3d-camera-application";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { getStudioBg3dEnvironmentAssetByHash } from "./studio-bg3d-environment-catalog";
import type { StudioBg3dEnvironmentCamera } from "./studio-bg3d-environment-definition";
import { frameStudioBg3dEnvironmentCamera } from "./studio-bg3d-environment-camera";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { stageDialogueFrameRequest, supportsStageDialoguePair } from "./studio-stage-dialogue-frame";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";

/** 복원이나 미리보기 렌더가 진행 중일 때는 실제로 실행되지 않는 카메라 버튼을 활성화하지 않는다. */
export function StudioBg3dSelectionCamera({
  h, compact = false, addPair,
}: {
  h: StudioBg3dEditorHostBag;
  compact?: boolean;
  addPair?: { readonly disabled: boolean; readonly onAdd: () => void };
}) {
  "use no memo";
  // 같은 호스트의 선택과 로딩 상태가 바뀌어도 이전 장소의 버튼을 남기지 않는다.
  const bt = useBilingual("StudioBg3dSelectionCamera");
  const selected = h.selectedIds?.size === 1 ? h.selectedIds.values().next().value : undefined;
  const hint = selected && h.stageCastFrameHint?.actorId === selected ? h.stageCastFrameHint : undefined;
  const subject = hint?.roomId ?? selected;
  const model = subject ? h.customModelById?.get(subject) : undefined;
  if (h.hidePlacementTools || h.isCapturing || h.immersiveSceneActive) return null;
  const preparing = h.renderingThumbnail || h.isBatchRenderingShots || h.isUploadingModel || h.isRestoringScene
    || (hint && (!h.readyCloneIds.has(hint.actorId) || !h.readyCloneIds.has(hint.roomId)));
  const blocked = h.cameraFrameLocked ? bt("구도 고정을 먼저 풀어 주세요.", "Unlock framing first.")
    : preparing ? bt("장면을 준비하고 있어요.", "Preparing the scene.")
    : h.selectedIds?.size ? h.focusSelectionDisabledReason : undefined;
  const simple = !hint && !h.primitives?.length && !h.sharedCharacters?.length && !h.sharedCharacterCaptureElementIds?.length;
  const request = simple && h.customModels ? stageDialogueFrameRequest(h, h.customModels) : undefined;
  const emptyRoom = simple && addPair && model && h.customModels?.length === 1 && h.customModels[0].id === model.id
    && supportsStageDialoguePair(h, model) ? model : undefined;
  // 다시 연 컷의 빈 선택, 인물, 장소 어느 쪽에서도 대화 구도를 시작할 수 있다.
  let dialogue = null;
  if (emptyRoom || (request && (!h.selectedIds?.size || [...h.selectedIds].every(id =>
    request.room.id === id || request.actors.some(actor => actor.id === id))))) {
    const label = emptyRoom ? bt("이 장소에 두 사람 추가", "Add two actors here") : bt("대화 구도로 배치", "Frame dialogue");
    const pending = (id: string) => !h.readyCloneIds?.has(id) || h.failedCloneIds?.has(id);
    const busy = h.frozenCut || h.isTransforming || h.physicsInteractionLocked || h.applyingTemplateId || h.deletingModelId
      || h.placementActive || (emptyRoom ? preparing || addPair?.disabled || pending(emptyRoom.id)
        : blocked || !request || [request.room, ...request.actors].some(item => pending(item.id)));
    dialogue = (
      <button type="button" aria-label={label} disabled={Boolean(busy)}
        data-bg3d-environment-camera-action="true"
        title={emptyRoom ? bt("장소의 바닥에 두 사람을 마주 세워요. 카메라는 그대로 둬요.", "Place two actors face to face without moving the camera.")
          : blocked || bt("같은 공간에서 두 사람을 마주 세우고 카메라를 맞춰요.", "Place both actors face to face and frame them together.")}
        className="inline-flex min-h-11 min-w-11 touch-manipulation items-center justify-center rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg shadow-sm hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 [word-break:keep-all]"
        onClick={() => {
          if (busy || h.captureInFlightRef.current) return;
          if (emptyRoom) return addPair?.onAdd();
          if (request && !h.commitStageDialogueFrame(request)) {
            h.setError(bt("장소와 두 사람의 배치를 확인한 뒤 다시 시도해 주세요.", "Check the location and both characters, then try again."));
          }
        }}>
        {emptyRoom ? bt("2인 추가", "Add pair") : compact && selected === request?.room.id ? bt("대화 배치", "Pair") : label}
      </button>
    );
  }
  if (!model || (dialogue && !emptyRoom && model.id !== request?.room.id)) return dialogue;
  const environment = <StudioBg3dEnvironmentCameraButton
    assetHash={h.attachmentByStorageModelIdRef.current.get(model.modelId)?.hash}
    blockedReason={blocked}
    compact={compact}
    shortLabels={compact && Boolean(dialogue)}
    isCaptureActive={() => h.captureInFlightRef.current}
    readFramingState={() => h.viewportApiRef.current?.readFramingState()}
    exportAspectRatio={h.sceneBaseDocument.output.exportAspectRatio}
    readInstance={() => h.primitiveObjectsRef.current.get(model.id)}
    readSource={() => readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend)?.root}
    onRevealCast={hint ? () => h.setStageCastFrameHint(null) : undefined}
    onCommit={h.commitCameraViewCommand}
    onError={h.setError}
  />;
  return <>{environment}{dialogue}</>;
}

interface Props {
  readonly assetHash?: string;
  readonly compact?: boolean;
  readonly shortLabels?: boolean;
  readonly onRevealCast?: () => void;
  readonly blockedReason?: string | null;
  readonly readFramingState: () => StudioBg3dViewportFramingState | null | undefined;
  readonly exportAspectRatio?: number | null;
  readonly readInstance: () => Object3D | undefined;
  readonly readSource: () => Object3D | undefined;
  readonly isCaptureActive: () => boolean;
  readonly onCommit: (before: StudioBg3dCameraSettings, next: StudioBg3dCameraSettings) => boolean;
  readonly onError: (error: string) => void;
}

/** 소품은 추천 방향을 유지하면서 현재 화면과 원고의 잘리지 않는 영역에 맞춘다. */
function fitPropCamera(
  camera: StudioBg3dCameraSettings,
  instance: Object3D,
  viewportAspect: number,
  exportAspectRatio?: number | null,
) {
  const bounds = readStudioBg3dObjectWorldBounds(instance, { visibleOnly: true });
  if (!bounds) return null;
  // 직교 카메라는 추천 구도가 정한 새 높이를 기준으로 확대율을 계산한다.
  const height = camera.orthographicHeight;
  return fitStudioBg3dCameraToBounds({
    camera, bounds, viewportAspect, exportAspectRatio, padding: 1.1,
    ...(camera.projection === "orthographic" && height !== undefined && {
      orthographicFrustumAtZoomOne: { width: height * viewportAspect, height },
    }),
  });
}

export function StudioBg3dEnvironmentCameraButton({
  assetHash, onRevealCast, compact, shortLabels, blockedReason, readFramingState, exportAspectRatio, readInstance, readSource, isCaptureActive, onCommit, onError,
}: Props) {
  const bt = useBilingual("StudioBg3dEnvironmentCameraButton");
  const asset = assetHash ? getStudioBg3dEnvironmentAssetByHash(assetHash) : undefined;
  if (!asset) return null;
  const prop = asset.kind === "prop";
  const label = prop
    ? bt("선택한 소품 전체 맞춤", "Fit the selected prop in frame")
    : bt("선택한 공간의 추천 구도 적용", "Apply the selected location’s suggested framing");
  const apply = (camera: StudioBg3dEnvironmentCamera) => {
    if (isCaptureActive() || blockedReason) return;
    const frame = readFramingState();
    const instance = readInstance();
    const root = readSource();
    const suggested = frame && instance && root && frameStudioBg3dEnvironmentCamera(camera, frame.view, instance, root);
    const next = prop && frame && instance && suggested
      ? fitPropCamera(suggested, instance, frame.viewportAspect, exportAspectRatio)
      : suggested;
    if (!frame || !next) {
      onError(prop
        ? bt("소품과 화면 크기를 확인할 수 없어 현재 구도를 유지했어요.", "The prop or frame is unavailable. The camera stayed in place.")
        : bt("공간 모델과 카메라가 준비된 뒤 다시 시도해 주세요.", "Try again when the location and camera are ready."));
      return;
    }
    if (onCommit(frame.view, next)) onRevealCast?.();
  };
  const shotButton = (camera: StudioBg3dEnvironmentCamera, text: string, description: string, subject?: string) => (
    <button type="button" aria-label={description} title={blockedReason || description}
      data-bg3d-environment-camera-action="true"
      disabled={Boolean(blockedReason)} onClick={() => apply(camera)}
      className="inline-flex min-h-11 min-w-11 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg shadow-sm hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
      {text}
      {subject && !compact && <span className="max-w-24 text-balance text-xs leading-tight text-fg-2">{subject}</span>}
    </button>
  );
  if (onRevealCast) {
    const reveal = bt("인물 구도로 보기", "Show cast in frame");
    return prop ? null : shotButton(asset.camera, reveal, reveal);
  }
  return <>
    {shotButton(asset.camera, prop ? bt("소품 전체 맞춤", "Fit prop") : shortLabels ? bt("전체", "Wide") : bt("추천 구도", compact ? "Wide" : "Suggested shot"), label)}
    {asset.detailCamera && shotButton(asset.detailCamera, shortLabels ? bt("세부", "Detail") : bt("세부 구도", compact ? "Detail" : "Detail shot"),
      bt(`세부 구도 적용 · ${asset.detailCamera.subject.ko}`, `Apply detail shot · ${asset.detailCamera.subject.en}`),
      bt(asset.detailCamera.subject.ko, asset.detailCamera.subject.en))}
  </>;
}
