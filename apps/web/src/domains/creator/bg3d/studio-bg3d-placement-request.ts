import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";

export interface StudioBg3dPlacementRequestHost {
  readonly placementSessionRef?: { readonly current: StudioBg3dPlacementSessionState };
  readonly placementTokenSequenceRef?: { current: number };
  readonly selectedIdsRef?: { readonly current: ReadonlySet<string> };
  readonly selectedIds?: ReadonlySet<string>;
  readonly effectiveSelectedSharedCharacterElementId?: string | null;
}

/** 다운로드와 미리보기는 장면 이력을 만들지 않는다. 다른 모드에서 고른 대상도 함께 확인한다. */
export function captureStudioBg3dPlacementRequest(host: StudioBg3dPlacementRequestHost) {
  const sequence = host.placementTokenSequenceRef;
  const request = sequence && ++sequence.current;
  const initial = host.placementSessionRef?.current;
  const selected = () => host.selectedIdsRef?.current ?? host.selectedIds;
  const ids = [...(selected() ?? [])];
  const linked = host.effectiveSelectedSharedCharacterElementId;
  return (allowDismissed = false) => {
    const active = host.placementSessionRef?.current;
    const current = selected();
    // 기존 미리보기를 같은 요청의 가져오기 단계가 닫은 경우에만 확정을 계속한다.
    const dismissed = allowDismissed && initial?.phase === "preview" && active?.phase === "cancelled"
      && active.identity.placementToken === initial.identity.placementToken;
    return host.placementTokenSequenceRef?.current === request && (initial === active || dismissed)
      && linked === host.effectiveSelectedSharedCharacterElementId
      && (current?.size ?? 0) === ids.length && ids.every(id => current?.has(id));
  };
}

/** 새 장면에서 카메라만 직접 바꾼 경우에는 배역을 놓되 자동 구도를 건너뛴다. */
export function captureStageActorPlacement(host: StudioStageSpawnerHostLike) {
  const selected = captureStudioBg3dPlacementRequest(host);
  const scene = host.physicsRuntimeSourceRef?.current;
  return (allowDismissed = false) => {
    if (!selected(allowDismissed)) return false;
    const current = host.physicsRuntimeSourceRef?.current;
    if (current === scene) return true;
    if (!scene?.document || !current?.document || scene.customModels?.length || scene.primitives?.length
      || scene.customModels !== current.customModels || scene.primitives !== current.primitives
      || current.document.camera === scene.document.camera) return false;
    return jsonStructuresEqual({ ...scene.document, camera: current.document.camera }, current.document);
  };
}
