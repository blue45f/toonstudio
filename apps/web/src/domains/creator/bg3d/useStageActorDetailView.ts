import { useLayoutEffect, useMemo, useState } from "react";

import { resolveStageActorDetail, type StageActorDetailPreview, type StageActorDetailResult, type StageActorDetailShot } from "./studio-bg3d-actor-detail";
import type { StageDetailAngle } from "./studio-bg3d-actor-detail-fit";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { copyStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { readStageHeldProps } from "./studio-stage-grip-occupancy";
import { resolveStageHumanoidJointMap, type StageHumanoidBoneSlot } from "./studio-stage-pose-presets";

export type StageDetailFailure = Extract<StageActorDetailResult, { ok: false }>["reason"];
type Host = Pick<StudioBg3dSceneAssistantHost,
  "open" | "cameraFrameLocked" | "isTransforming" | "isRestoringScene" | "frozenCut"
  | "actorDetailPreview" | "setActorDetailPreview" | "isCapturing" | "captureInFlightRef" | "placementActive" | "transformMode"
  | "sharedStageSessionScopeKey" | "operation" | "cutWorkId" | "cutDocumentKey" | "selectedModelJoints"
> & Parameters<typeof resolveStageActorDetail>[0];
type Scope = Pick<Host, "open" | "isRestoringScene" | "sharedStageSessionScopeKey" | "operation" | "cutWorkId" | "cutDocumentKey">;
interface Bookmark {
  readonly scope: string;
  readonly owner: string;
  readonly view: StudioBg3dCameraSettings;
  readonly angle?: StageDetailAngle;
  readonly handAligned?: boolean;
  readonly faceAligned?: boolean;
  readonly faceYaw?: number;
}

type Slots = ReturnType<typeof resolveStageHumanoidJointMap> | undefined;

// 손가락이나 표정을 바꿔도 확대를 유지한다. 해당 부위와 몸통을 잇는 관절의 회전만 추적한다.
function jointTurns(h: Host, slots: Slots, targets: readonly StageHumanoidBoneSlot[]) {
  const pose = h.selectedCustomModel?.pose;
  if (!pose?.enabled || !pose.weight || !slots) return [];
  const keys = new Set<string>();
  for (const slot of targets) {
    let joint = slots.get(slot);
    while (joint && !keys.has(joint.key)) {
      keys.add(joint.key);
      const parent = joint.parentKey;
      joint = parent ? h.selectedModelJoints?.find(item => item.key === parent) : undefined;
    }
  }
  return Array.from(keys).flatMap(key => {
    const rotation = pose.joints.find(turn => turn.jointKey === key)?.rotationOffset;
    if (!rotation || (!rotation[0] && !rotation[1] && !rotation[2])) return [];
    // 같은 회전의 부호 반전과 정규화 오차는 무시한다.
    const sign = (rotation[3] || rotation[0] || rotation[1] || rotation[2]) < 0 ? -1 : 1;
    return [[key, pose.weight, ...rotation.map(value => Math.round(value * sign * 1e6))]];
  });
}

function handTarget(h: Host, shot: StageActorDetailShot | undefined, slots: Slots) {
  const actor = h.selectedCustomModel;
  if (!actor || (shot !== "leftHand" && shot !== "rightHand")) return;
  const side = shot === "leftHand" ? "left" : "right";
  const prop = readStageHeldProps(h, actor.id)[side];
  const held = prop && prop.visible !== false && h.effectivelyVisibleLayerIds?.has(prop.id) !== false
    ? [prop.id, prop.modelId, prop.position, prop.rotation, prop.scale] : null;
  return [held, jointTurns(h, slots, [shot, `${side}LowerArm`, `${side}UpperArm`])];
}

function visibleHandProps(h: Host) {
  const held = readStageHeldProps(h, h.selectedCustomModel?.id);
  return Object.values(held).flatMap(prop => prop && prop.visible !== false
    && h.effectivelyVisibleLayerIds?.has(prop.id) !== false ? [prop.id] : []);
}

function detailSelection(h: Host, shot: StageActorDetailShot | undefined, slots: Slots) {
  const model = h.selectedCustomModel, source = h.effectiveSelectedSharedCharacter;
  // 같은 키와 관절 회전에서도 체형을 바꾸면 손목이나 얼굴이 확대 영역을 벗어날 수 있다.
  const body = model?.bodyProportions;
  return JSON.stringify([model?.id, model?.modelId, model?.position, model?.rotation, model?.scale,
    body?.headScale ?? 1, body?.legRatio ?? 1, body?.torsoRatio ?? 1, body?.shoulderRatio ?? 1, body?.armRatio ?? 1,
    source?.elementId, source?.runtimeKey, source?.placementHash, [...(h.selectedIds ?? [])], h.transformMode,
    shot === "headshot"
      ? [visibleHandProps(h), jointTurns(h, slots, ["head", "neck", "chest", "spine", "hips"])]
      : handTarget(h, shot, slots)]);
}

function detailScope(h: Scope) {
  return h.open && !h.isRestoringScene
    ? JSON.stringify([h.sharedStageSessionScopeKey, h.operation, h.cutWorkId, h.cutDocumentKey]) : null;
}

/** 정밀 편집 중에는 간편 도구가 사라져도 같은 컷의 확대 전 구도를 보관한다. */
export function useStageActorDetailMemory(h: Scope, owner = "") {
  "use no memo";
  const [saved, setSaved] = useState<Bookmark | null>(null);
  const scope = detailScope(h);
  const bookmark = saved?.scope === scope && saved.owner === owner ? saved : null;
  if (saved && !bookmark) setSaved(null);
  return { bookmark, setSaved, owner };
}

export type StageActorDetailMemory = ReturnType<typeof useStageActorDetailMemory>;

// 렌즈 명령은 부분 갱신이므로 확대 때만 생긴 평행투영 높이 등 선택값도 명시적으로 되돌린다.
function apply(h: Host, view: StudioBg3dCameraSettings) {
  return h.updateCameraLens && h.updateCameraLens(() => ({
    position: view.position, target: view.target, fovDegrees: view.fovDegrees,
    projection: view.projection, zoom: view.zoom, orthographicHeight: view.orthographicHeight,
    lensShift: view.lensShift, nearClip: view.nearClip, up: view.up, twoPointLocked: view.twoPointLocked,
  })) !== false;
}

/** 첫 확대 직전의 실제 카메라만 보관한다. 소품을 쥐거나 다른 인물로 전환해도 원래 구도로 돌아갈 수 있다. */
export function useStageActorDetailView(h: Host, busy: boolean, onApplied: () => void, memory?: StageActorDetailMemory) {
  "use no memo";
  const local = useStageActorDetailMemory(h);
  const { bookmark, setSaved, owner } = memory ?? local;
  const scope = detailScope(h);
  const [localPreview, setLocalPreview] = useState<StageActorDetailPreview | null>(null);
  const preview = h.setActorDetailPreview ? h.actorDetailPreview : localPreview;
  const setPreview = h.setActorDetailPreview ?? setLocalPreview;
  const joints = h.selectedModelJoints;
  const slots = useMemo(() => joints?.length ? resolveStageHumanoidJointMap(joints) : undefined, [joints]);
  const target = detailSelection(h, preview?.shot, slots);
  const active = preview && bookmark && preview.target === target && !h.isTransforming && !h.placementActive;
  // 직접 카메라를 옮기거나 편집을 재개해도 최초 구도는 남긴다. 임시 촬영용 카메라는 비교하지 않는다.
  useLayoutEffect(() => {
    if (!preview || h.isCapturing || h.captureInFlightRef?.current) return;
    const live = h.viewportApiRef?.current?.readView?.();
    if (!active || (live && !sameStudioBg3dNavigationView(live, preview.view))) setPreview(null);
  });
  // 같은 호스트의 컷과 잠금이 버튼보다 먼저 갱신될 수 있어 클릭할 때도 확인한다.
  const blocked = () => busy || !h.updateCameraLens || Boolean(h.frozenCut || h.cameraFrameLocked || h.isTransforming);
  const disabled = !scope || blocked();
  const canApply = () => !blocked() && scope === detailScope(h);
  const focus = (shot: StageActorDetailShot, align = true, faceYaw = 0): StageDetailFailure | null => {
    if (!scope || !canApply()) return "unavailable";
    if (target !== detailSelection(h, preview?.shot, slots)) return "selection";
    const previous = bookmark?.angle;
    const face = shot === "headshot";
    const result = resolveStageActorDetail(h, shot, {
      handView: align,
      ...(face && { faceView: align }),
      ...(face && align && faceYaw !== 0 && { faceYaw }),
      previous,
    });
    if (!result.ok) return result.reason;
    // 수평 잠금 등으로 선택한 방향을 못 잡으면 직전 화면과 각도를 함께 유지한다.
    if (face && faceYaw && !result.angleApplied) return "framing";
    if (!apply(h, result.camera)) return "framing";
    const hand = shot === "leftHand" || shot === "rightHand";
    const angled = (shot === "sideView" || align && (hand || face)) && result.angleApplied !== false;
    const actorId = h.selectedCustomModel?.id, objects = h.primitiveObjectsRef;
    const propIds = face && align && result.angleApplied ? visibleHandProps(h) : [];
    setPreview({ shot, target: detailSelection(h, shot, slots),
      ...(actorId && objects && propIds.length && { portrait: { actorId, propIds, objects } }),
      view: copyStudioBg3dNavigationView(h.viewportApiRef?.current?.readView?.() ?? result.camera) });
    setSaved(first => ({
      scope, owner,
      view: first?.scope === scope && first.owner === owner ? first.view : result.original,
      handAligned: hand ? align : first?.handAligned,
      faceAligned: face ? align : first?.faceAligned,
      faceYaw: face && align && angled ? faceYaw : undefined,
      ...(angled ? { angle: { before: result.original, after: result.camera } } : {}),
    }));
    onApplied();
    return null;
  };
  const clear = () => { setPreview(null); setSaved(null); };
  const restore = () => {
    if (!bookmark || !canApply() || !apply(h, bookmark.view)) return false;
    clear();
    onApplied();
    return true;
  };
  const activeShot = active ? preview.shot : null;
  return { disabled, focus, clear, restore: bookmark ? restore : null, activeShot,
    activeHandAligned: bookmark?.handAligned,
    activeFaceAligned: bookmark?.faceAligned,
    activeFaceYaw: activeShot === "headshot" ? bookmark?.faceYaw : undefined,
    facePropsHidden: Boolean(active && preview.portrait),
    faceAngleKept: activeShot === "headshot" && bookmark?.faceAligned === true && !bookmark.angle,
    handAngleKept: (activeShot === "leftHand" || activeShot === "rightHand") && bookmark?.handAligned === true && !bookmark.angle };
}

export type StageActorDetailView = Omit<ReturnType<typeof useStageActorDetailView>, "activeShot" | "activeHandAligned" | "handAngleKept" | "activeFaceAligned" | "faceAngleKept" | "facePropsHidden" | "activeFaceYaw"> & {
  readonly activeFaceYaw?: number;
  readonly facePropsHidden?: boolean;
  readonly activeShot?: StageActorDetailShot | null;
  readonly activeFaceAligned?: boolean;
  readonly faceAngleKept?: boolean;
  readonly activeHandAligned?: boolean;
  readonly handAngleKept?: boolean;
};
