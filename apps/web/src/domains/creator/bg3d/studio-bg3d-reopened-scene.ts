import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { resolveStudioBg3dCameraUpVector } from "./studio-bg3d-camera-orientation";
import { canonicalizeStudioBg3dCommandState } from "./studio-bg3d-command-core";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

type Host = Pick<StudioBg3dEditorHostBag,
  "operation" | "modalAssetSessionRef" | "physicsRuntimeSourceRef" | "sharedSceneSession" | "sharedCharacters"
  | "pendingInitialCameraRef" | "viewportApiRef" | "cameraNavigation" | "isRestoringScene" | "effectiveIsQuadView"
  | "immersiveSceneActive"
>;

function different(before: unknown, after: unknown) {
  return before !== after && canonicalizeStudioBg3dCommandState(before) !== canonicalizeStudioBg3dCommandState(after);
}

function sameCamera(before: StudioBg3dCameraSettings, view: StudioBg3dCameraSettings) {
  // 직교 카메라는 원근 화각을 읽을 수 없고 높이를 지정하지 않으면 뷰포트에서 결정한다.
  return sameStudioBg3dNavigationView({
    ...before,
    up: resolveStudioBg3dCameraUpVector(before),
    ...(before.projection === "orthographic" ? {
      fovDegrees: view.fovDegrees,
      orthographicHeight: before.orthographicHeight ?? view.orthographicHeight,
    } : {}),
  }, view);
}

function changedScene(before: StudioBg3dCanonicalDocumentSnapshot, after: StudioBg3dCanonicalDocumentSnapshot) {
  if (different(before.primitives, after.primitives) || different(before.customModels, after.customModels)) return true;
  if (before.document === after.document) return false;
  // 구도 목록과 출력 설정은 원고에 남지만 현재 선택과 카메라의 부동소수점 오차는 편집이 아니다.
  const { camera: _from, activeShotId: _oldSelection, ...original } = before.document;
  const { camera: _to, activeShotId: _selection, ...current } = after.document;
  return different(original, current);
}

/** 복원 직후의 불변 문서만 보관한다. 닫을 때 한 번 비교하므로 실행 취소 한도나 지연 기록에 의존하지 않는다. */
export function createStudioBg3dReopenedSceneCheck(h: Host) {
  const owner = h.modalAssetSessionRef.current;
  const opening = h.physicsRuntimeSourceRef.current;
  return () => {
    if (h.operation !== "update" || !owner || h.modalAssetSessionRef.current !== owner) return false;
    const live = h.physicsRuntimeSourceRef.current;
    if (changedScene(opening, live)) return true;
    // 원고 인물은 배경 문서와 별도로 배치한다. 로딩·선택·원본의 변경은 작업 중인 배치와 구분한다.
    const sources = h.sharedSceneSession?.characters;
    if (sources?.length && h.sharedCharacters.some(actor => {
      const source = sources.find(item => item.runtimeKey === actor.runtimeKey);
      return source && source.placementHash !== actor.placementHash;
    })) return true;
    const readViewport = !h.isRestoringScene && !h.effectiveIsQuadView && !h.immersiveSceneActive
      && h.cameraNavigation?.state.ready && !h.cameraNavigation.state.restoring;
    const view = h.pendingInitialCameraRef.current
      ?? (readViewport ? h.viewportApiRef.current?.readView() : null)
      ?? live.document.camera;
    return !sameCamera(opening.document.camera, view);
  };
}
