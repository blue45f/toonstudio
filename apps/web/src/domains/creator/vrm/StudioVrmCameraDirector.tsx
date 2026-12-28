import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { frameStudioVrmCamera } from "./studio-vrm-camera-fit";
import { findCameraPreset, findPoseById } from "./studio-vrm-poser-helpers";

import type { OrbitLike, ViewportApi } from "./StudioVrmPoserTypes";
import type { VRM } from "@pixiv/three-vrm";

// 회전·팬·확대·렌즈 조절은 활성 프리셋 이름을 그대로 두므로 실제 구도를 비교한다.
function readCameraFrame(camera: THREE.Camera, orbit: OrbitLike) {
  if (!(camera instanceof THREE.PerspectiveCamera) || !orbit?.target) return null;
  return [
    ...camera.position.toArray(), ...camera.quaternion.toArray(), ...camera.up.toArray(),
    ...orbit.target.toArray(), camera.fov, camera.zoom,
  ];
}

export function CameraDirector({ presetId, poseId, resetNonce, vrm, interactionLocked = false, viewportApiRef }: {
  presetId: string;
  poseId?: string;
  resetNonce: number;
  vrm?: VRM | null;
  interactionLocked?: boolean;
  viewportApiRef?: { readonly current: ViewportApi | null };
}) {
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useThree((state) => state.controls) as OrbitLike;
  const pendingRef = useRef<"preset" | "pose" | null>(null);
  const automaticFrame = useRef<{ poseId?: string; view: number[] } | null>(null);
  const preset = findCameraPreset(presetId);
  const wholeBody = presetId === "front" || presetId === "threeQuarter" || presetId === "fullBody";

  useEffect(() => {
    automaticFrame.current = null;
    pendingRef.current = presetId !== "custom" ? "preset" : null;
    if (pendingRef.current) invalidate();
  }, [camera, controls, invalidate, preset, presetId, resetNonce, vrm]);
  useEffect(() => {
    // 모델·시점 전환이나 초기화가 우선이다. 관절·손가락 편집과 추적 프레임은 제외한다.
    if (pendingRef.current === "preset") return;
    // 팔을 들었다가 되돌리면 같은 전신 포즈로 복귀한다. 그동안 달라진 손끝의
    // 외곽만 보고 카메라를 다시 맞추면 실행 취소와 동시에 인물 전체가 밀린다.
    const last = automaticFrame.current;
    pendingRef.current = wholeBody && last && poseId && poseId !== last.poseId && findPoseById(poseId) ? "pose" : null;
    if (pendingRef.current) invalidate();
  }, [invalidate, poseId, wholeBody]);
  useEffect(() => {
    if (!interactionLocked && pendingRef.current) invalidate();
  }, [interactionLocked, invalidate]);

  // Measure after base pose (-3), prop IK (-2), grip refinement (-1.5) and raw
  // commit (-1). Resizing a panel or editing a finger is not a framing command.
  // Read mutable Three objects from the current frame, not a useThree snapshot.
  useFrame(({ camera: frameCamera, controls: frameControls, size }) => {
    if (!pendingRef.current || presetId === "custom" || interactionLocked || viewportApiRef?.current?.detailView?.active
      || size.width <= 0 || size.height <= 0) return;
    const reason = pendingRef.current;
    pendingRef.current = null;
    const orbit = frameControls as OrbitLike;
    if (reason === "pose") {
      const previous = automaticFrame.current?.view;
      const current = readCameraFrame(frameCamera, orbit);
      if (!previous || !current?.every((value, i) => Math.abs(value - previous[i]) < 1e-6)) {
        automaticFrame.current = null;
        return;
      }
    }
    const fitted = frameStudioVrmCamera(frameCamera, orbit, invalidate, presetId, vrm, size.width / size.height, reason);
    if (reason === "pose" && !fitted) return;
    const view = wholeBody && fitted ? readCameraFrame(frameCamera, orbit) : null;
    automaticFrame.current = view ? { poseId, view } : null;
  });
  return null;
}
