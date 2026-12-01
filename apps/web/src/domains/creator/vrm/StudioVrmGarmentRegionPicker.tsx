/**
 * 뷰포트 의상 영역 고르기(G09). 셰이퍼 패널이 고르기를 켰을 때만 캔버스 클릭 한 번(끌기 아님)을 판정한다.
 * 궤도 회전 · 관절 핸들 끌기는 그대로 동작한다 — 4px 넘게 움직인 포인터는 고르기로 보지 않는다.
 */
import { useThree } from "@react-three/fiber";
import { useEffect, useSyncExternalStore } from "react";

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
    let down: { x: number; y: number; id: number } | null = null;
    const onDown = (event: PointerEvent) => { if (event.button === 0) down = { x: event.clientX, y: event.clientY, id: event.pointerId }; };
    const onUp = (event: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || start.id !== event.pointerId) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP_PX) return;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const pointer = { x: ((event.clientX - rect.left) / rect.width) * 2 - 1, y: -((event.clientY - rect.top) / rect.height) * 2 + 1 };
      const costumeKeys = new Map<THREE.Object3D, string>(collectStudioVrmCostumeMeshes(vrm).map((entry) => [entry.mesh, entry.key]));
      vrm.scene.updateMatrixWorld(true);
      publishGarmentRegionPick(vrm, pickGarmentRegion(vrm.scene, camera, pointer, costumeKeys));
    };
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("pointerup", onUp);
    return () => {
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("pointerup", onUp);
      if (previousCursor) element.style.setProperty("cursor", previousCursor);
      else element.style.removeProperty("cursor");
    };
  }, [armed, camera, gl, vrm]);
  return null;
}
