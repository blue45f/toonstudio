import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";

import {
  isStudioVrmWorldOutline, STUDIO_VRM_MAX_OUTLINE_GAIN, studioVrmOutlineWorldUnit, type StudioVrmWorldOutline,
} from "./studio-vrm-outline-projection";

import type { VRM } from "@pixiv/three-vrm";
import type { Material, Scene } from "three";

type Actor = Pick<VRM, "scene" | "materials"> & { readonly humanoid: Pick<VRM["humanoid"], "getRawBoneNode"> };
type Target = {
  readonly material: Material;
  changed?: StudioVrmWorldOutline;
  width: number;
  dirty?: boolean;
};

/** 작업실의 한 배우가 실제로 불러온 재질만 쓴다. 숨은 비교 대상과 공유한 선도 제외한다. */
function collectTargets(vrm: Actor, scene: Scene): Target[] {
  const owned = new Set(vrm.materials);
  for (const child of scene.children) {
    if (child === vrm.scene) continue;
    child.traverse(object => {
      if (!(object instanceof Mesh)) return;
      if (Array.isArray(object.material)) {
        for (const material of object.material) owned.delete(material);
      } else owned.delete(object.material);
    });
  }
  return Array.from(owned, material => ({ material, width: 0 }));
}

/** 정지한 작업실에만 마운트한다. 기본 화면을 한 번 그리는 동안만 선을 보정한다. */
export function StudioVrmStillInk({ vrm }: { readonly vrm: Actor }) {
  const scene = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const targets = useRef<Target[] | null>(null);
  const point = useMemo(() => new Vector3(), []);
  const anchor = useMemo(() => vrm.humanoid.getRawBoneNode("head") ?? vrm.humanoid.getRawBoneNode("chest"), [vrm]);
  useLayoutEffect(() => {
    const reset = () => { targets.current = null; };
    scene.addEventListener("childadded", reset);
    scene.addEventListener("childremoved", reset);
    invalidate();
    return () => {
      scene.removeEventListener("childadded", reset);
      scene.removeEventListener("childremoved", reset);
      reset();
      invalidate();
    };
  }, [scene, vrm, invalidate]);

  useFrame(({ gl, camera, internal, frameloop }) => {
    // R3F는 양수 구독 수만큼 priority를 올린다. 후처리가 화면을 맡으면 거기서만 그린다.
    if (internal.priority !== 1) return;
    if (!anchor || !vrm.scene.visible || vrm.scene.parent !== scene || frameloop !== "demand"
      || gl.getRenderTarget() || gl.xr.isPresenting
      || !(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)) {
      gl.render(scene, camera);
      return;
    }
    camera.updateWorldMatrix(true, false);
    const depth = camera instanceof PerspectiveCamera
      ? -anchor.getWorldPosition(point).applyMatrix4(camera.matrixWorldInverse).z : 1;
    const limit = studioVrmOutlineWorldUnit(camera, gl.domElement.height, 2) * depth;
    const entries = targets.current ??= collectTargets(vrm, scene);
    try {
      if (Number.isFinite(limit) && limit > 0) {
        for (const entry of entries) {
          const { material } = entry;
          if (!isStudioVrmWorldOutline(material) || material.outlineWidthFactor >= limit) continue;
          entry.changed = material;
          entry.width = material.outlineWidthFactor;
          entry.dirty = material.uniformsNeedUpdate;
          // 2픽셀까지 모자란 폭의 절반만 보완해 가는 선끼리도 사용자가 정한 굵기 순서를 지킨다.
          material.outlineWidthFactor = Math.min(entry.width * STUDIO_VRM_MAX_OUTLINE_GAIN, (entry.width + limit) / 2);
          if (entry.dirty !== undefined) material.uniformsNeedUpdate = true;
        }
      }
      gl.render(scene, camera);
    } finally {
      for (const entry of entries) {
        if (!entry.changed) continue;
        entry.changed.outlineWidthFactor = entry.width;
        if (entry.dirty !== undefined) entry.changed.uniformsNeedUpdate = entry.dirty;
        entry.changed = undefined;
      }
    }
  }, 1);
  return null;
}
