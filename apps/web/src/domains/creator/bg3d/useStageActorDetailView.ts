import { useRef, useState } from "react";

import { resolveStageActorDetail, type StageActorDetailResult, type StageActorDetailShot } from "./studio-bg3d-actor-detail";
import type { StageHandAngle } from "./studio-bg3d-actor-detail-fit";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export type StageDetailFailure = Extract<StageActorDetailResult, { ok: false }>["reason"];
type Host = Pick<StudioBg3dSceneAssistantHost,
  "open" | "cameraFrameLocked" | "isTransforming" | "isRestoringScene" | "frozenCut"
  | "sharedStageSessionScopeKey" | "operation" | "cutWorkId" | "cutDocumentKey"
> & Parameters<typeof resolveStageActorDetail>[0];
interface Bookmark {
  readonly scope: string;
  readonly view: StudioBg3dCameraSettings;
}

function detailSelection(h: Host) {
  const model = h.selectedCustomModel, source = h.effectiveSelectedSharedCharacter;
  return JSON.stringify([model?.id, model?.modelId, source?.elementId, source?.runtimeKey, source?.placementHash]);
}

function detailScope(h: Host) {
  return h.open && !h.isRestoringScene
    ? JSON.stringify([h.sharedStageSessionScopeKey, h.operation, h.cutWorkId, h.cutDocumentKey]) : null;
}

// 렌즈 명령은 부분 갱신이므로 확대 때만 생긴 평행투영 높이 등 선택값도 명시적으로 되돌린다.
function apply(h: Host, view: StudioBg3dCameraSettings) {
  return h.updateCameraLens && h.updateCameraLens(() => ({
    position: view.position, target: view.target, fovDegrees: view.fovDegrees,
    projection: view.projection, zoom: view.zoom, orthographicHeight: view.orthographicHeight,
    lensShift: view.lensShift, nearClip: view.nearClip, up: view.up, twoPointLocked: view.twoPointLocked,
  })) !== false;
}

/** 첫 확대 직전의 실제 카메라만 보관한다. 소품을 쥐거나 다른 인물로 전환해도 원래 구도로 돌아갈 수 있다. */
export function useStageActorDetailView(h: Host, busy: boolean, onApplied: () => void) {
  "use no memo";
  const [saved, setSaved] = useState<Bookmark | null>(null);
  const angle = useRef<(StageHandAngle & { scope: string }) | null>(null);
  const scope = detailScope(h);
  const target = detailSelection(h);
  const bookmark = saved?.scope === scope ? saved : null;
  if (saved && !bookmark) setSaved(null);
  // 같은 호스트의 컷과 잠금이 버튼보다 먼저 갱신될 수 있어 클릭할 때도 확인한다.
  const blocked = () => busy || !h.updateCameraLens || Boolean(h.frozenCut || h.cameraFrameLocked || h.isTransforming);
  const disabled = !scope || blocked();
  const canApply = () => !blocked() && scope === detailScope(h);
  const focus = (shot: StageActorDetailShot, handView = true): StageDetailFailure | null => {
    if (!scope || !canApply()) return "unavailable";
    if (target !== detailSelection(h)) return "selection";
    const previous = angle.current?.scope === scope ? angle.current : undefined;
    const result = resolveStageActorDetail(h, shot, { handView, previous });
    if (!result.ok) return result.reason;
    if (!apply(h, result.camera)) return "framing";
    angle.current = handView && (shot === "leftHand" || shot === "rightHand")
      ? { scope, before: result.original, after: result.camera } : null;
    if (!bookmark) setSaved(previous => previous?.scope === scope ? previous : { scope, view: result.original });
    onApplied();
    return null;
  };
  const clear = () => { angle.current = null; setSaved(null); };
  const restore = () => {
    if (!bookmark || !canApply() || !apply(h, bookmark.view)) return false;
    clear();
    onApplied();
    return true;
  };
  return { disabled, focus, clear, restore: bookmark ? restore : null };
}

export type StageActorDetailView = ReturnType<typeof useStageActorDetailView>;
