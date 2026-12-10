import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import type { Object3D } from "three";
import type { StudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";
import { createStudioBg3dSkpInteractionController, type StudioBg3dSkpInteractionController } from "./studio-bg3d-skp-interaction-runtime";

/** 정본 단계의 화면 보간은 소유 클론에서만 수행하고 출력은 확정 상태를 사용한다. */
export function useStudioBg3dSkpInteractionRuntime(root: Object3D | undefined,
  state: StudioBg3dSkpInteractionState | undefined, capturing: boolean, incompatibleRigging = false): { readonly status: "pending" | "ready" | "failed"; readonly boundsRevision: number } {
  const controllerRef = useRef<StudioBg3dSkpInteractionController | null>(null), initialized = useRef(false), moving = useRef(false);
  const [receipt, setReceipt] = useState<{ root: Object3D; state: StudioBg3dSkpInteractionState | undefined; incompatibleRigging: boolean; ok: boolean } | null>(null);
  const [boundsRevision, setBoundsRevision] = useState(0);
  useLayoutEffect(() => {
    initialized.current = false; moving.current = false;
    if (!root) return;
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
      if (!moving.current) setBoundsRevision((value) => value + 1);
      setReceipt({ root, state, incompatibleRigging, ok: true });
    } catch { setReceipt({ root, state, incompatibleRigging, ok: false }); }
  }, [root, state, capturing, incompatibleRigging]);
  useFrame(({ invalidate }, delta) => {
    const pending = !capturing && (controllerRef.current?.tick(delta) ?? false);
    if (pending) invalidate();
    if (moving.current && !pending) setBoundsRevision((value) => value + 1);
    moving.current = pending;
  });
  return { status: receipt?.root === root && receipt?.state === state && receipt?.incompatibleRigging === incompatibleRigging
    ? receipt?.ok ? "ready" : "failed" : "pending", boundsRevision };
}
