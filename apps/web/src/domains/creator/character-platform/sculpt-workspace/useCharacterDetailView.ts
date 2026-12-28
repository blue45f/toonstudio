import { useLayoutEffect, useRef, useState } from "react";

import { CHARACTER_GROOM_PREVIEW_PREFIX } from "./character-sculpt-ui-model";

import type { CharacterHandSide, CharacterSlotKind } from "./character-sculpt-contract";
import type { CharacterOutputHost, CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { StudioVrmDetailAngle, StudioVrmFaceAngle } from "../../vrm/studio-vrm-camera-fit";
import type { StudioVrmDetailCamera, StudioVrmDetailPreset } from "../../vrm/studio-vrm-detail-camera";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const OUTFIT_VIEWS = {
  top: ["inspectTorso", "inspectTorsoBack"],
  bottom: ["inspectLowerBody"],
  shoes: ["inspectFeet"],
} as const satisfies Partial<Record<CharacterSlotKind, readonly StudioVrmDetailPreset[]>>;

type OutfitRegion = keyof typeof OUTFIT_VIEWS;
type Region = "face" | "hair" | "hand" | OutfitRegion;

function isOutfit(region: Region | null): region is OutfitRegion {
  return region !== null && region in OUTFIT_VIEWS;
}

function sameArea(from: Region, to: Region) {
  return from === to || ((from === "face" || from === "hair") && (to === "face" || to === "hair"));
}

function detailRegion(slot: CharacterSlotKind): Region | null {
  switch (slot) {
    case "face-shape": case "eyes": case "irises": case "nose": case "mouth": case "ears": case "expression":
      return "face";
    case "hair": return "hair";
    case "hand-pose": return "hand";
    case "top": case "bottom": case "shoes": return slot;
    default: return null;
  }
}

function partPreset(region: Region, side: CharacterHandSide, active: unknown): StudioVrmDetailPreset {
  if (isOutfit(region)) return OUTFIT_VIEWS[region].find(id => id === active) ?? OUTFIT_VIEWS[region][0];
  if (region === "face") return "closeup";
  if (region === "hair") return active === "hairBack" || active === "hairProfile" ? active : "hairFront";
  return side === "right" || (side === "both" && active === "inspectRightHand") ? "inspectRightHand" : "inspectLeftHand";
}

function belongsToRegion(id: string, region: Region): id is StudioVrmDetailPreset {
  if (isOutfit(region)) return OUTFIT_VIEWS[region].some(preset => id === preset);
  if (region === "face") return id === "closeup";
  if (region === "hair") return id === "hairFront" || id === "hairProfile" || id === "hairBack";
  return id === "inspectLeftHand" || id === "inspectRightHand";
}

interface DetailSession {
  readonly camera: StudioVrmDetailCamera;
  readonly openedForGroom: boolean;
  readonly region: Region;
  readonly presetId: StudioVrmDetailPreset;
  readonly angle?: StudioVrmDetailAngle;
  readonly owner: object | undefined;
  readonly scene: unknown;
  readonly model: unknown;
}

export function useCharacterDetailView(
  h: CharacterOutputHost,
  binding: Pick<CharacterShaperBinding, "handSide" | "setHandSide" | "busyReason" | "compareActive" | "previewEntryId" | "precisionEditor" | "poseEditor">,
  slot: CharacterSlotKind, suspended: boolean, onError: (message: string) => void,
) {
  const bt = useBilingual("CharacterDetailView");
  const [session, setSession] = useState<DetailSession | null>(null);
  const previousSide = useRef(binding.handSide);
  const previousItem = useRef(h.selectedVrmPropUid);
  const handAngle = session?.region === "hand" && session.angle === "grip" ? "grip" : undefined;
  const previousBones = useRef(h.customBones);
  const stageDetailUsed = useRef(false);
  const groomStarted = useRef(false);
  const returningToStage = h.returningToStage === true;
  const groomPreview = binding.previewEntryId?.startsWith(CHARACTER_GROOM_PREVIEW_PREFIX) === true;
  const region: Region | null = groomPreview ? "hair" : detailRegion(slot);
  const outfitViews = isOutfit(region) ? OUTFIT_VIEWS[region] : undefined;
  const unavailable = Boolean(suspended || h.status !== "ready" || h.vrmContextLost
    || h.broadcastPreviewActive || h.turntable || h.webcamLoading || h.webcamActive);
  const locked = Boolean(unavailable || binding.compareActive || (binding.previewEntryId && !groomPreview) || binding.busyReason
    || h.viewportCameraInteractionLocked || h.isSharingPose || h.isThumbnailCapturing || h.isCapturing
    || h.isViewportHandIkDragging || h.jointHandleInteracting || h.persistentIkReconciling || h.texturePaintStrokeActive);
  const blocked = () => locked || h.captureOperationRef?.current != null;
  function inspect(target: Region, presetId: StudioVrmDetailPreset,
    angle: StudioVrmDetailAngle | undefined = presetId === "closeup" ? "front" : undefined, automatic = false) {
    if (blocked()) return false;
    if (returningToStage && (!automatic || target === "hand")) stageDetailUsed.current = true;
    const camera: StudioVrmDetailCamera | undefined = h.viewportApiRef?.current?.detailView;
    const returned = () => setSession(current => current?.camera === camera ? null : current);
    const opened = automatic
      ? camera?.inspect(presetId, returned, angle, "if-wider")
      : camera?.inspect(presetId, returned, angle);
    if (!camera || !opened) {
      if (automatic) return false;
      session?.camera.restore();
      onError(bt("이 부위의 위치를 확인할 수 없어요.", "This part could not be located."));
      return false;
    }
    setSession({ camera, region: target, presetId, angle, openedForGroom: session?.openedForGroom ?? groomPreview,
      owner: binding.precisionEditor?.owner, scene: h.initialScene, model: h.vrm });
    return true;
  }
  // 눈동자 세부 편집을 직접 열 때만 넓은 구도를 맞춘다. 이미 잡아 둔 얼굴 각도는 유지한다.
  const inspectIris = (nextSlot: CharacterSlotKind) => {
    if (nextSlot === "irises" && !session && !groomPreview && !returningToStage) inspect("face", "closeup", "front", true);
  };
  // 얼굴과 헤어 사이에서는 수동 각도를 유지한다. 다른 부위로 이동하면 확대 전 구도로 돌아간다.
  useLayoutEffect(() => {
    // 가이드가 바뀌어도 수동 회전과 직접 복귀를 덮어쓰지 않도록 첫 프레임에만 맞춘다.
    if (!groomPreview) groomStarted.current = false;
    else if (session) groomStarted.current = true;
    else if (!groomStarted.current && !blocked() && h.viewportApiRef?.current?.detailView) {
      groomStarted.current = true;
      inspect("hair", partPreset("hair", binding.handSide, h.activeCameraId), undefined, true);
    }
    // 원고의 본이 바뀌고 대기 표시가 사라지는 시점이 한 렌더씩 어긋날 수 있다.
    // 뷰포트가 변경을 확인하기 전에 손을 따라갈 신호를 소진하면 허리만 확대된다.
    const poseReady = !binding.busyReason && h.customBones !== previousBones.current;
    const moved = poseReady ? binding.poseEditor?.takeMovedHand?.() : null;
    if (poseReady) previousBones.current = h.customBones;
    const itemChanged = previousItem.current !== h.selectedVrmPropUid;
    previousItem.current = h.selectedVrmPropUid;
    if (!session) { previousSide.current = binding.handSide; return; }
    if (!region || unavailable || (session.openedForGroom && !groomPreview)
      || !sameArea(session.region, region) || session.owner !== binding.precisionEditor?.owner
      || session.scene !== h.initialScene || session.model !== h.vrm || session.camera !== h.viewportApiRef?.current?.detailView) {
      session.camera.restore();
      return;
    }
    if (blocked()) return;
    // 양손 편집에서는 새로 선택한 소품만 따라간다. 사용자가 정한 손과 포즈 적용 범위는 그대로 둔다.
    if (itemChanged && region === "hand" && binding.handSide === "both" && h.selectedVrmPropUid) {
      const bone = h.vrmPropItems?.find(item => item.uid === h.selectedVrmPropUid)?.bone;
      if (bone === "leftHand" || bone === "rightHand") {
        const next = bone === "leftHand" ? "inspectLeftHand" : "inspectRightHand";
        if (session.presetId !== next) {
          previousSide.current = binding.handSide;
          inspect("hand", next, handAngle);
          return;
        }
      }
    }
    if (moved && region === "hand" && session.presetId === partPreset("hand", moved, session.presetId)
      && (binding.handSide === moved || binding.handSide === "both")) inspect("hand", session.presetId, handAngle);
    if (previousSide.current === binding.handSide) return;
    previousSide.current = binding.handSide;
    if (region === "hand" && binding.handSide !== "both") {
      const next = partPreset(region, binding.handSide, session.presetId);
      if (session.presetId !== next) inspect(region, next, handAngle);
    }
  });

  return {
    region, groomPreview, outfitViews, compactDetail: groomPreview || region === "hand" || Boolean(outfitViews),
    handDetail: region === "hand" && session?.region === "hand",
    handSide: region === "hand" ? binding.handSide : undefined,
    locked: !region || locked, presetId: session?.presetId, angle: session?.angle,
    inspectingStageCharacter: returningToStage && Boolean(session),
    toggleGripAngle: () => {
      if (region === "hand" && session?.region === "hand") inspect("hand", session.presetId, handAngle ? undefined : "grip");
    },
    compareFace: (angle: StudioVrmFaceAngle) => {
      if (session && (region === "face" || region === "hair")) inspect(region, "closeup", angle);
    },
    open: () => { if (region) inspect(region, partPreset(region, binding.handSide, h.activeCameraId)); },
    openIrisInspector: () => inspectIris(slot),
    // 캡처나 조작 잠금이 끝났을 때 뒤늦게 확대하지 않는다.
    openForSlot: (nextSlot: CharacterSlotKind, inspecting = false) => {
      if (session || groomPreview || (returningToStage && stageDetailUsed.current)) return;
      const target = detailRegion(nextSlot);
      // 장면에서 돌아온 경우에도 옷을 고르는 동안은 직접 확대할 때까지 구도를 유지한다.
      if (!target || isOutfit(target)) return;
      const next = partPreset(target, binding.handSide, h.activeCameraId);
      if (target === "hand") {
        if (nextSlot !== slot) inspect(target, next, undefined, true);
      } else if (returningToStage) inspect(target, next);
      else if (inspecting) inspectIris(nextSlot);
    },
    restore: () => !blocked() && Boolean(session?.camera.restore()),
    // 부위 안에서는 각도만 바꾸고 전신 등 일반 시점은 원래의 카메라 명령으로 넘긴다.
    handlePreset: (id: string) => {
      if (returningToStage) stageDetailUsed.current = true;
      const shortcut = region && belongsToRegion(id, region) &&
        (isOutfit(region) || (region === "hand" && h.viewportApiRef?.current?.detailView));
      if (!session && !groomPreview && !shortcut) return false;
      if (blocked()) return true;
      if (region && belongsToRegion(id, region)) {
        // 임시 시점이 열려야 편집 손을 바꿔도 원래 카메라를 건드리지 않는다.
        if (inspect(region, id, handAngle) && region === "hand" && binding.handSide !== "both") {
          const side = id === "inspectLeftHand" ? "left" : "right";
          if (side !== binding.handSide) binding.setHandSide(side);
        }
        return true;
      }
      session?.camera.restore();
      return false;
    },
  };
}

export type CharacterDetailView = ReturnType<typeof useCharacterDetailView>;
