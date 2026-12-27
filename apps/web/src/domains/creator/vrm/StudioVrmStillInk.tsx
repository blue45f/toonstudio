import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Matrix4, Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";

import { deferBusyStageDisplay, watchStageSoftwareFrames } from "../scene-3d/studio-3d-software-frame-queue";
import { isStudioVrmSoftwareContext } from "./studio-vrm-gpu-capability";
import {
  isStudioVrmWorldOutline, STUDIO_VRM_STILL_OUTLINE_PX, studioVrmOutlineWorldUnit, studioVrmStillOutlineWidth,
  type StudioVrmWorldOutline,
} from "./studio-vrm-outline-projection";

import type { VRM } from "@pixiv/three-vrm";
import type { Camera, Material, Scene } from "three";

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

function createStillView() {
  return {
    camera: null as Camera | null, world: new Matrix4(), projection: new Matrix4(), layers: 0,
    width: 0, height: 0, frame: 0,
  };
}

/** 정지한 작업실에만 마운트한다. 기본 화면을 한 번 그리는 동안만 선을 보정한다. */
export function StudioVrmStillInk({ vrm, captureOperationRef }: {
  readonly vrm: Actor;
  readonly captureOperationRef?: RefObject<string | null>;
}) {
  const renderer = useThree(state => state.gl);
  const scene = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const targets = useRef<Target[] | null>(null);
  const submitted = useRef<ReturnType<typeof createStillView> | null>(null);
  const point = useMemo(() => new Vector3(), []);
  const anchor = useMemo(() => vrm.humanoid.getRawBoneNode("head") ?? vrm.humanoid.getRawBoneNode("chest"), [vrm]);
  useLayoutEffect(() => {
    const stop = watchStageSoftwareFrames(renderer, invalidate, context => {
      submitted.current = isStudioVrmSoftwareContext(context) ? createStillView() : null;
      return submitted.current !== null;
    });
    const reset = () => { targets.current = null; };
    scene.addEventListener("childadded", reset);
    scene.addEventListener("childremoved", reset);
    invalidate();
    return () => {
      scene.removeEventListener("childadded", reset);
      scene.removeEventListener("childremoved", reset);
      stop?.();
      submitted.current = null;
      reset();
      invalidate();
    };
  }, [renderer, scene, vrm, invalidate]);

  useFrame(({ gl, camera, internal, frameloop }) => {
    // R3F는 양수 구독 수만큼 priority를 올린다. 후처리가 화면을 맡으면 거기서만 그린다.
    const view = submitted.current;
    if (internal.priority !== 1) {
      if (view) view.camera = null;
      return;
    }
    if (!anchor || !vrm.scene.visible || vrm.scene.parent !== scene || frameloop !== "demand"
      || gl.getRenderTarget() || gl.xr.isPresenting
      || !(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)) {
      if (view) view.camera = null;
      gl.render(scene, camera);
      return;
    }
    camera.updateWorldMatrix(true, false);
    const independentPass = Boolean(captureOperationRef?.current || scene.overrideMaterial);
    if (view && !independentPass) {
      // 다른 촬영이 끼거나 카메라·버퍼가 바뀐 첫 화면은 즉시 그린다. 조작과 본 계산은 항상 유지한다.
      const refresh = view.camera !== camera || view.layers !== camera.layers.mask
        || view.width !== gl.domElement.width || view.height !== gl.domElement.height
        || view.frame !== gl.info.render.frame || !view.world.equals(camera.matrixWorld)
        || !view.projection.equals(camera.projectionMatrix)
        || (gl.shadowMap.enabled && gl.shadowMap.needsUpdate);
      if (deferBusyStageDisplay(gl, refresh)) return;
    }
    // 별도 촬영이나 제출 실패 뒤에는 직전 화면의 신호를 재사용하지 않는다.
    if (view) view.camera = null;
    const depth = camera instanceof PerspectiveCamera
      ? -anchor.getWorldPosition(point).applyMatrix4(camera.matrixWorldInverse).z : 1;
    const limit = studioVrmOutlineWorldUnit(camera, gl.domElement.height, STUDIO_VRM_STILL_OUTLINE_PX) * depth;
    const entries = targets.current ??= collectTargets(vrm, scene);
    try {
      if (Number.isFinite(limit) && limit > 0) {
        for (const entry of entries) {
          const { material } = entry;
          if (!isStudioVrmWorldOutline(material) || material.outlineWidthFactor >= limit) continue;
          entry.changed = material;
          entry.width = material.outlineWidthFactor;
          entry.dirty = material.uniformsNeedUpdate;
          material.outlineWidthFactor = studioVrmStillOutlineWidth(entry.width, limit);
          if (entry.dirty !== undefined) material.uniformsNeedUpdate = true;
        }
      }
      gl.render(scene, camera);
      if (view && !independentPass) {
        view.camera = camera;
        view.layers = camera.layers.mask;
        view.width = gl.domElement.width;
        view.height = gl.domElement.height;
        view.frame = gl.info.render.frame;
        view.world.copy(camera.matrixWorld);
        view.projection.copy(camera.projectionMatrix);
      }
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
