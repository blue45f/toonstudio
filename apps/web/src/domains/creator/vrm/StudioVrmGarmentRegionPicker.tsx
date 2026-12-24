/**
 * 뷰포트 의상 영역 고르기(G09). 셰이퍼 패널이 고르기를 켰을 때만 캔버스 클릭 한 번(끌기 아님)을 판정한다.
 * 궤도 회전 · 관절 핸들 끌기는 그대로 동작한다 — 4px 넘게 움직인 포인터는 고르기로 보지 않는다.
 * 함께 닿은 손가락 · 손바닥은 3D 펜선 · 표면 드로잉과 같은 규칙으로 가린다. 두 손가락이면 화면 조작이라 고르지 않는다.
 */
import { useThree } from "@react-three/fiber";
import { useEffect, useSyncExternalStore } from "react";

import { planCharacterViewportContact } from "../character-platform/sculpt-workspace/character-viewport-contacts";
import { collectStudioVrmCostumeMeshes } from "./studio-vrm-costume-runtime";
import {
  getGarmentRegionPickSnapshot,
  pickGarmentRegion,
  publishGarmentRegionPick,
  subscribeGarmentRegionPick,
} from "./studio-vrm-garment-region-pick";

import type { VRM } from "@pixiv/three-vrm";
import type * as THREE from "three";

const CLICK_SLOP_PX = 4;

export function StudioVrmGarmentRegionPicker({ vrm }: { readonly vrm: VRM }) {
  const armed = useSyncExternalStore(subscribeGarmentRegionPick, () => getGarmentRegionPickSnapshot().armed, () => false);
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    if (!armed) return;
    const element = gl.domElement;
    const previousCursor = element.style.getPropertyValue("cursor");
    element.style.setProperty("cursor", "crosshair");
    let down: PointerEvent | null = null;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const plan = planCharacterViewportContact(down, event, !event.isPrimary);
      if (plan === "hand-over") down = null;
      if (plan === "start" || plan === "take-over") down = event;
    };
    const onCancel = (event: PointerEvent) => { if (down?.pointerId === event.pointerId) down = null; };
    const onUp = (event: PointerEvent) => {
      const start = down;
      if (start?.pointerId !== event.pointerId) return;
      down = null;
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > CLICK_SLOP_PX) return;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const pointer = { x: ((event.clientX - rect.left) / rect.width) * 2 - 1, y: -((event.clientY - rect.top) / rect.height) * 2 + 1 };
      const costumeKeys = new Map<THREE.Object3D, string>(collectStudioVrmCostumeMeshes(vrm).map((entry) => [entry.mesh, entry.key]));
      vrm.scene.updateMatrixWorld(true);
      publishGarmentRegionPick(vrm, pickGarmentRegion(vrm.scene, camera, pointer, costumeKeys));
    };
    element.addEventListener("pointerdown", onDown);
    // 화면 밖에서 떼도 누름이 남지 않아야 다음 접촉을 받는다.
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("lostpointercapture", onCancel);
    return () => {
      element.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("lostpointercapture", onCancel);
      if (previousCursor) element.style.setProperty("cursor", previousCursor);
      else element.style.removeProperty("cursor");
    };
  }, [armed, camera, gl, vrm]);
  return null;
}
