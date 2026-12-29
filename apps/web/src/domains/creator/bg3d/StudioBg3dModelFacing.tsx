import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type * as THREE from "three";
import { registerStudioBg3dBillboard, updateStudioBg3dBillboard, type StudioBg3dBillboardMode } from "./studio-bg3d-billboard";
import { studioBg3dImageCharacterFoot } from "./studio-bg3d-image-character-source";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";

/** 변환 핸들과 이력이 읽는 부모 group은 두고 표시용 자식만 회전한다. */
export function StudioBg3dModelFacing({ mode, root, children }: {
  readonly mode?: StudioBg3dBillboardMode; readonly root?: THREE.Object3D | null; readonly children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null), camera = useThree((state) => state.camera), gl = useThree((state) => state.gl), invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    const group = ref.current;
    if (!group || !mode || root === null) return;
    const release = registerStudioBg3dBillboard(group, mode, root ? studioBg3dImageCharacterFoot(root) : undefined);
    try { updateStudioBg3dBillboard(group, camera); markStudioBg3dShadowMapDirty(gl); invalidate(); } catch (error) { release(); throw error; }
    return release;
  }, [camera, gl, invalidate, mode, root]);
  useFrame(({ camera: current }) => {
    const group = ref.current;
    if (!group || !mode) return;
    const { x, y, z, w } = group.quaternion;
    updateStudioBg3dBillboard(group, current);
    const q = group.quaternion;
    if (Math.abs(q.x - x) > 1e-5 || Math.abs(q.y - y) > 1e-5 || Math.abs(q.z - z) > 1e-5 || Math.abs(q.w - w) > 1e-5) {
      markStudioBg3dShadowMapDirty(gl);
    }
  }, -1);
  return <group ref={ref}>{children}</group>;
}
