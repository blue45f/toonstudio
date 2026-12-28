import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { isHandBone } from "./studio-vrm-prop-hands";

import type { StudioVrmDetailCamera } from "./studio-vrm-detail-camera";
import type { StudioVrmPropInspectionPreset } from "./studio-vrm-inspection-framing";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

export interface StudioVrmPropInspectionState {
  readonly active: boolean;
  readonly locked: boolean;
  readonly failed: boolean;
}

/** 손에 든 소품을 확인하는 동안에도 출력과 원고에는 사용자가 잡아 둔 구도를 쓴다. */
export function useStudioVrmPropInspection(h: StudioVrmPoserHost) {
  const selected = h.vrmPropItems.find(item => item.uid === h.selectedVrmPropUid);
  const unavailable = !h.open || h.activePanelTab !== "props" || !h.vrm || h.status !== "ready"
    || h.vrmContextLost || h.broadcastPreviewActive || h.turntable || h.webcamLoading || h.webcamActive;
  const locked = Boolean(selected && isHandBone(selected.bone) && (unavailable || h.viewportCameraInteractionLocked
    || h.isCapturing || h.isSharingPose || h.isThumbnailCapturing || h.persistentIkReconciling
    || h.jointHandleInteracting || h.isViewportHandIkDragging || h.texturePaintStrokeActive));
  const [status, setStatus] = useState<"active" | "failed" | null>(null);
  const owner = useRef<{ camera: StudioVrmDetailCamera } | null>(null);
  const release = useCallback(() => {
    const previous = owner.current;
    owner.current = null;
    previous?.camera.restore();
  }, []);

  // 연필을 뒤집거나 위치를 미세 조정할 때는 확대를 유지하고, 소품·부착 손·화면이 바뀌면 돌려놓는다.
  useLayoutEffect(() => {
    setStatus(null);
    return release;
  }, [release, selected?.uid, selected?.propId, selected?.bone, unavailable, h.activeCameraId, h.viewResetNonce,
    h.initialScene, h.activeModelId, h.vrm, h.vrmCanvasRecoveryGeneration]);

  // 뷰포트가 교체된 프레임에는 새 카메라의 확인 상태를 건드리지 않는다.
  useLayoutEffect(() => {
    const session = owner.current;
    if (session && session.camera !== h.viewportApiRef.current?.detailView) {
      // 기존 카메라의 복귀 콜백이 소유자가 맞을 때만 확대 표시를 해제한다.
      session.camera.restore();
    }
  });

  function inspect(preset: StudioVrmPropInspectionPreset) {
    if (preset !== "inspectLeftHand" && preset !== "inspectRightHand") {
      h.setActiveCameraId(preset);
      return;
    }
    if (!selected || locked || h.captureOperationRef.current !== null || h.vrmRef.current !== h.vrm) return;
    if (owner.current) {
      release();
      setStatus(null);
      return;
    }
    const camera = h.viewportApiRef.current?.detailView;
    // 다른 도구가 시작한 임시 시점의 복귀 콜백을 가로채지 않는다.
    if (!camera || camera.active) {
      setStatus("failed");
      return;
    }
    const session = { camera };
    const onReturn = () => {
      if (owner.current !== session) return;
      owner.current = null;
      setStatus(null);
    };
    if (!camera.inspect(preset, onReturn, "grip")) {
      setStatus("failed");
      return;
    }
    owner.current = session;
    setStatus("active");
  }

  const state: StudioVrmPropInspectionState = { active: status === "active", locked, failed: status === "failed" };
  return { inspect, state };
}
