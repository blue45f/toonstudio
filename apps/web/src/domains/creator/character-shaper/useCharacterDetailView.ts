import { useLayoutEffect, useRef, useState } from "react";

import type { CharacterHandSide, CharacterSlotKind } from "./character-shaper-contract";
import type { CharacterShaperBinding } from "./character-shaper-ui-contract";
import type { StudioVrmPoserHost } from "../vrm/StudioVrmPoserHost";
import type { StudioVrmDetailCamera, StudioVrmDetailPreset } from "../vrm/studio-vrm-detail-camera";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Region = "face" | "hair" | "hand";

function detailRegion(slot: CharacterSlotKind): Region | null {
  switch (slot) {
    case "face-shape": case "eyes": case "irises": case "nose": case "mouth": case "ears": case "expression":
      return "face";
    case "hair": return "hair";
    case "hand-pose": return "hand";
    default: return null;
  }
}

function partPreset(region: Region, side: CharacterHandSide, active: unknown): StudioVrmDetailPreset {
  if (region === "face") return "closeup";
  if (region === "hair") return active === "hairBack" || active === "hairProfile" ? active : "hairFront";
  return side === "right" || (side === "both" && active === "inspectRightHand") ? "inspectRightHand" : "inspectLeftHand";
}

function belongsToRegion(id: string, region: Region): id is StudioVrmDetailPreset {
  if (region === "face") return id === "closeup";
  if (region === "hair") return id === "hairFront" || id === "hairProfile" || id === "hairBack";
  return id === "inspectLeftHand" || id === "inspectRightHand";
}

interface DetailSession {
  readonly camera: StudioVrmDetailCamera;
  readonly region: Region;
  readonly presetId: StudioVrmDetailPreset;
  readonly owner: object | undefined;
  readonly scene: unknown;
  readonly model: unknown;
}

export function useCharacterDetailView(
  h: StudioVrmPoserHost,
  binding: Pick<CharacterShaperBinding, "handSide" | "busyReason" | "compareActive" | "previewEntryId" | "precisionEditor">,
  slot: CharacterSlotKind, suspended: boolean, onError: (message: string) => void,
) {
  const bt = useBilingual("CharacterDetailView");
  const [session, setSession] = useState<DetailSession | null>(null);
  const previousSide = useRef(binding.handSide);
  const region = detailRegion(slot);
  const unavailable = Boolean(suspended || !region || h.status !== "ready" || h.vrmContextLost
    || h.broadcastPreviewActive || h.turntable || h.webcamLoading || h.webcamActive);
  const locked = Boolean(unavailable || binding.compareActive || binding.previewEntryId || binding.busyReason
    || h.viewportCameraInteractionLocked || h.isSharingPose || h.isThumbnailCapturing || h.isCapturing
    || h.isViewportHandIkDragging || h.jointHandleInteracting || h.persistentIkReconciling || h.texturePaintStrokeActive);
  const blocked = () => locked || h.captureOperationRef?.current != null;
  function inspect(presetId: StudioVrmDetailPreset) {
    if (blocked() || !region) return;
    const camera: StudioVrmDetailCamera | undefined = h.viewportApiRef?.current?.detailView;
    const returned = () => setSession(current => current?.camera === camera ? null : current);
    if (!camera?.inspect(presetId, returned)) {
      session?.camera.restore();
      onError(bt("이 부위의 위치를 확인할 수 없어요.", "This part could not be located."));
      return;
    }
    setSession({ camera, region, presetId, owner: binding.precisionEditor?.owner, scene: h.initialScene, model: h.vrm });
  }
  // 시트와 비교 상태는 시점을 바꾸지 않는다. 부위 편집을 벗어나거나 원고가 바뀌면 기존 카메라만 회수한다.
  useLayoutEffect(() => {
    if (!session) { previousSide.current = binding.handSide; return; }
    if (unavailable || session.region !== region || session.owner !== binding.precisionEditor?.owner
      || session.scene !== h.initialScene || session.model !== h.vrm || session.camera !== h.viewportApiRef?.current?.detailView) {
      session.camera.restore();
      return;
    }
    if (blocked() || previousSide.current === binding.handSide) return;
    previousSide.current = binding.handSide;
    if (region === "hand" && binding.handSide !== "both") {
      const next = partPreset(region, binding.handSide, session.presetId);
      if (session.presetId !== next) inspect(next);
    }
  });

  return {
    region, locked, presetId: session?.presetId,
    open: () => { if (region) inspect(partPreset(region, binding.handSide, h.activeCameraId)); },
    restore: () => !blocked() && Boolean(session?.camera.restore()),
    // 부위 안에서는 각도만 바꾸고 전신 등 일반 시점은 원래의 카메라 명령으로 넘긴다.
    handlePreset: (id: string) => {
      if (!session) return false;
      if (blocked()) return true;
      if (belongsToRegion(id, session.region)) { inspect(id); return true; }
      session.camera.restore();
      return false;
    },
  };
}

export type CharacterDetailView = ReturnType<typeof useCharacterDetailView>;
