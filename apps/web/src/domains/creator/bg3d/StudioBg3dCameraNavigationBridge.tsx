import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Camera, Quaternion, Vector3 } from "three";

import { collectStudioBg3dMinimapSnapshot } from "./studio-bg3d-minimap-geometry";
import { withoutStudioBg3dOrbitMomentum } from "./studio-bg3d-camera-application";
import { bindStudioStageCameraGesture } from "./studio-stage-camera-gesture";
import type { StudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";

const _bridgeLockPos = new Vector3();
const _bridgeLockQuat = new Quaternion();
const _bridgeLockTarget = new Vector3();
const _momentumNoOp = () => true;

interface OrbitNavigationSignals {
  readonly object: Camera;
  readonly target: Vector3;
  enableDamping: boolean;
  autoRotate: boolean;
  update(): void;
  addEventListener(type: "start" | "end" | "change", callback: () => void): void;
  removeEventListener(type: "start" | "end" | "change", callback: () => void): void;
}
function isOrbitNavigationSignals(value: unknown): value is OrbitNavigationSignals {
  return value !== null && typeof value === "object" && "object" in value && value.object instanceof Camera
    && "target" in value && value.target instanceof Vector3
    && "enableDamping" in value && typeof value.enableDamping === "boolean" && "autoRotate" in value && typeof value.autoRotate === "boolean"
    && "update" in value && typeof value.update === "function"
    && "addEventListener" in value && typeof value.addEventListener === "function"
    && "removeEventListener" in value && typeof value.removeEventListener === "function";
}

/** 주 뷰의 실제 카메라에서 Drei OrbitControls의 우선순위 -1 갱신 뒤 실행한다. */
export function StudioBg3dCameraNavigationBridge({ navigation, frameLocked = false, simplified = false }: {
  readonly navigation: StudioBg3dCameraNavigation;
  readonly frameLocked?: boolean;
  readonly simplified?: boolean;
}) {
  const camera = useThree(state => state.camera), controls = useThree(state => state.controls);
  const scene = useThree(state => state.scene), invalidate = useThree(state => state.invalidate);
  const owner = useMemo(() => ({ camera, controls }), [camera, controls]);
  const mapTime = useRef(0), connected = useRef(false), waitingSince = useRef<number | null>(null);
  const { controller, readViewFor, blocked } = navigation;
  useLayoutEffect(() => {
    if (!simplified || frameLocked || !isOrbitNavigationSignals(controls) || controls.object !== camera) return;
    return bindStudioStageCameraGesture(controls);
  }, [camera, controls, frameLocked, simplified]);
  const stopMomentum = useCallback(() => {
    if (isOrbitNavigationSignals(controls)) withoutStudioBg3dOrbitMomentum(controls, _momentumNoOp);
    return readViewFor(camera);
  }, [camera, controls, readViewFor]);
  useLayoutEffect(() => {
    if (!frameLocked || blocked() || !isOrbitNavigationSignals(controls) || controls.object !== camera) return;
    // 마지막 터치의 관성을 비우되 그 과정에서 밀려난 위치·시선은 고정 직전의 구도로 되돌린다.
    controller.endGesture();
    _bridgeLockPos.copy(camera.position);
    _bridgeLockQuat.copy(camera.quaternion);
    _bridgeLockTarget.copy(controls.target);
    withoutStudioBg3dOrbitMomentum(controls, () => {
      controls.target.copy(_bridgeLockTarget);
      camera.position.copy(_bridgeLockPos);
      camera.quaternion.copy(_bridgeLockQuat);
      camera.updateMatrixWorld();
      return true;
    });
    invalidate();
  }, [blocked, camera, controller, controls, frameLocked, invalidate]);
  useEffect(() => {
    if (!isOrbitNavigationSignals(controls) || controls.object !== camera) return;
    const disconnect = controller.connect(owner); connected.current = true; waitingSince.current = null;
    const start = () => { controller.beginGesture(); invalidate(); };
    const end = () => { controller.endGesture(); invalidate(); };
    controls.addEventListener("start", start); controls.addEventListener("end", end); controls.addEventListener("change", invalidate);
    const unsubscribe = controller.subscribe(() => invalidate()); invalidate();
    return () => { connected.current = false; disconnect(); unsubscribe();
      controls.removeEventListener("start", start); controls.removeEventListener("end", end); controls.removeEventListener("change", invalidate); };
  }, [camera, controls, controller, invalidate, owner]);
  useFrame(() => {
    if (!connected.current || blocked()) return;
    const now = performance.now();
    const view = readViewFor(camera);
    if (!view) {
      waitingSince.current ??= now;
      if (now - waitingSince.current < 5_000) invalidate();
      return;
    }
    waitingSince.current = null;
    if (controller.observe(owner, view, now, stopMomentum)) invalidate();
    if (controller.getSnapshot().mapOpen && (controller.getSnapshot().map === null || now - mapTime.current > 500) && !controller.getSnapshot().restoring) {
      mapTime.current = now; controller.setMap(collectStudioBg3dMinimapSnapshot(scene));
    }
  });
  return null;
}
