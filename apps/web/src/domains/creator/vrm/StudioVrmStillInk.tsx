import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Mesh, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";

import { deferBusyStageDisplay, watchStageSoftwareFrames } from "../scene-3d/studio-3d-software-frame-queue";
import { isStudioVrmSoftwareContext } from "./studio-vrm-gpu-capability";
import {
  isStudioVrmWorldOutline, STUDIO_VRM_STILL_OUTLINE_PX, studioVrmOutlineWorldUnit, studioVrmStillOutlineWidth,
  type StudioVrmWorldOutline,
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

function applyInk(entries: Target[], limit: number) {
  if (!Number.isFinite(limit) || limit <= 0) return;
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

function restoreInk(entries: Target[] | undefined) {
  if (!entries) return;
  for (const entry of entries) {
    if (!entry.changed) continue;
    entry.changed.outlineWidthFactor = entry.width;
    if (entry.dirty !== undefined) entry.changed.uniformsNeedUpdate = entry.dirty;
    entry.changed = undefined;
  }
}

/** 소프트웨어 화면은 조작 중에도 같은 제출 대기를 쓴다. 선은 정지 화면을 그리는 순간에만 보정한다. */
export function StudioVrmStillInk({ vrm, captureOperationRef, refineInk = true, movingPreview = false }: {
  readonly vrm: Actor;
  readonly captureOperationRef?: RefObject<string | null>;
  readonly refineInk?: boolean;
  readonly movingPreview?: boolean;
}) {
  const renderer = useThree(state => state.gl);
  const scene = useThree(state => state.scene);
  const invalidate = useThree(state => state.invalidate);
  const targets = useRef<Target[] | null>(null);
  const submitted = useRef<{ width: number; height: number; frame: number; movingActor?: Actor } | null>(null);
  const [softwareRenderer, setSoftwareRenderer] = useState<typeof renderer | null>(null);
  const ownsFrame = refineInk || renderer === softwareRenderer;
  const point = useMemo(() => new Vector3(), []);
  const anchor = useMemo(() => vrm.humanoid.getRawBoneNode("head") ?? vrm.humanoid.getRawBoneNode("chest"), [vrm]);
  useLayoutEffect(() => {
    const stop = watchStageSoftwareFrames(renderer, invalidate, context => {
      const active = isStudioVrmSoftwareContext(context);
      submitted.current = active ? { width: 0, height: 0, frame: -1 } : null;
      setSoftwareRenderer(active ? renderer : null);
      return active;
    });
    if (!stop) return;
    const lost = () => { submitted.current = null; setSoftwareRenderer(null); };
    const redraw = () => invalidate();
    const canvas = renderer.domElement;
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", redraw);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", redraw);
      stop();
      submitted.current = null;
    };
  }, [renderer, invalidate]);

  useLayoutEffect(() => {
    if (!ownsFrame) return;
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
  }, [scene, vrm, invalidate, ownsFrame, refineInk, movingPreview]);

  useFrame(({ gl, camera, internal, frameloop }) => {
    if (!ownsFrame) return;
    // R3F는 양수 구독 수만큼 priority를 올린다. 후처리가 화면을 맡으면 거기서만 그린다.
    const view = submitted.current;
    if (internal.priority !== 1) {
      if (view) view.frame = -1;
      return;
    }
    const moving = movingPreview && frameloop === "always";
    const preview = frameloop === "demand" || moving;
    if (!preview || !anchor || !vrm.scene.visible || vrm.scene.parent !== scene
      || gl.getRenderTarget() || gl.xr.isPresenting
      || !(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)) {
      if (view) view.frame = -1;
      gl.render(scene, camera);
      return;
    }
    const independentPass = Boolean(captureOperationRef?.current || scene.overrideMaterial);
    const dirtyShadow = Boolean(view && !independentPass && gl.shadowMap.enabled && gl.shadowMap.needsUpdate);
    if (view && !independentPass) {
      // 물리·관절 조작은 매 프레임 그림자 갱신을 요청한다. 같은 배우의 연속 미리보기만
      // 기존 제출을 기다리고, 다음 실제 그리기에서 최신 자세와 함께 굽도록 needsUpdate를 유지한다.
      const refreshShadow = dirtyShadow && (!moving || view.movingActor !== vrm);
      const refresh = view.width !== gl.domElement.width || view.height !== gl.domElement.height
        || view.frame !== gl.info.render.frame || refreshShadow;
      if (deferBusyStageDisplay(gl, refresh)) {
        // 화면 제출을 미뤄도 다음 펜 표본의 광선과 화면 좌표에는 방금 돌린 카메라를 쓴다.
        camera.updateWorldMatrix(true, false);
        return;
      }
    }
    // 별도 촬영이나 제출 실패 뒤에는 직전 화면의 신호를 재사용하지 않는다.
    if (view) view.frame = -1;
    // 촬영 잠금 직후, 편집 화면이 내려가기 전의 한 프레임에도 원본 선 굵기를 쓴다.
    const entries = !independentPass && frameloop === "demand" && refineInk
      ? (targets.current ??= collectTargets(vrm, scene)) : undefined;
    try {
      if (entries) {
        camera.updateWorldMatrix(true, false);
        const depth = camera instanceof PerspectiveCamera
          ? -anchor.getWorldPosition(point).applyMatrix4(camera.matrixWorldInverse).z : 1;
        applyInk(entries, studioVrmOutlineWorldUnit(camera, gl.domElement.height, STUDIO_VRM_STILL_OUTLINE_PX) * depth);
      }
      gl.render(scene, camera);
      if (view && !independentPass) {
        view.width = gl.domElement.width;
        view.height = gl.domElement.height;
        view.frame = gl.info.render.frame;
        view.movingActor = moving && dirtyShadow ? vrm : undefined;
      }
    } finally {
      restoreInk(entries);
    }
  }, ownsFrame ? 1 : 0);
  return null;
}
