import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import type { Object3D } from "three";
import type { StudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";
import {
  createStudioBg3dSkpInteractionController, hasStudioBg3dSkpInteractiveSource, type StudioBg3dSkpInteractionController,
} from "./studio-bg3d-skp-interaction-runtime";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";

/** 정본 단계의 화면 보간은 소유 클론에서만 수행하고 출력은 확정 상태를 사용한다. */
export function useStudioBg3dSkpInteractionRuntime(clone: Object3D | undefined,
  state: StudioBg3dSkpInteractionState | undefined, capturing: boolean, incompatibleRigging = false): { readonly status: "pending" | "ready" | "failed"; readonly boundsRevision: number } {
  const gl = useThree((s) => s.gl);
  // 구성요소가 없는 GLB는 촬영·포즈 전환 때 스킨 정점 전체를 다시 측정할 필요가 없다.
  // 저장된 단계가 있으면 원본에 해당 경로가 없어도 컨트롤러에서 검증한다.
  const root = clone && (state !== undefined || hasStudioBg3dSkpInteractiveSource(clone)) ? clone : undefined;
  const controllerRef = useRef<StudioBg3dSkpInteractionController | null>(null), initialized = useRef(false), moving = useRef(false);
  const [receipt, setReceipt] = useState<{ root: Object3D; state: StudioBg3dSkpInteractionState | undefined; incompatibleRigging: boolean; ok: boolean } | null>(null);
  const [boundsRevision, setBoundsRevision] = useState(0);
  useLayoutEffect(() => {
    initialized.current = false; moving.current = false;
    if (!root) {
      setReceipt(null);
      return;
    }
    try {
      const controller = createStudioBg3dSkpInteractionController(root); controllerRef.current = controller;
      return () => { controllerRef.current = null; controller.dispose(); };
    } catch { controllerRef.current = null; }
  }, [root]);
  useLayoutEffect(() => {
    if (!root) return;
    const controller = controllerRef.current;
    try {
      if (!controller) throw new Error("구성요소 상태를 준비하지 못했어요.");
      if (state && incompatibleRigging) throw new Error("구성요소 조작과 리깅·클립을 동시에 적용할 수 없어요.");
      controller.setState(state, initialized.current && !capturing);
      if (capturing) controller.settle();
      initialized.current = true;
      moving.current = controller.tick(0);
      markStudioBg3dShadowMapDirty(gl);
      if (!moving.current) setBoundsRevision((value) => value + 1);
      setReceipt({ root, state, incompatibleRigging, ok: true });
    } catch { setReceipt({ root, state, incompatibleRigging, ok: false }); }
  }, [gl, root, state, capturing, incompatibleRigging]);
  useFrame(({ invalidate }, delta) => {
    if (!moving.current) return;
    const pending = !capturing && (controllerRef.current?.tick(delta) ?? false);
    markStudioBg3dShadowMapDirty(gl);
    if (pending) invalidate();
    else setBoundsRevision((value) => value + 1);
    moving.current = pending;
  });
  if (!root) return { status: clone ? "ready" : "pending", boundsRevision };
  return { status: receipt?.root === root && receipt?.state === state && receipt?.incompatibleRigging === incompatibleRigging
    ? receipt?.ok ? "ready" : "failed" : "pending", boundsRevision };
}
