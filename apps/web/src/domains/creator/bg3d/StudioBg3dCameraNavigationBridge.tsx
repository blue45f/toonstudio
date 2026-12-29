import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Camera, Quaternion, Vector3 } from "three";

import { collectStudioBg3dMinimapSnapshot } from "./studio-bg3d-minimap-geometry";
import { withoutStudioBg3dOrbitMomentum } from "./studio-bg3d-camera-application";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { bindStudioStageCameraGesture } from "./studio-stage-camera-gesture";
import type { StudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";
import { useStudioBg3dLiveSpatialPoseSync } from "./useStudioBg3dLiveSpatialPoseSync";

const _bridgeLockPos = new Vector3();
const _bridgeLockQuat = new Quaternion();
const _bridgeLockTarget = new Vector3();
const _momentumNoOp = () => true;

interface OrbitNavigationSignals {
  readonly object: Camera;
  readonly target: Vector3;
  enabled: boolean;
  enableDamping: boolean;
  autoRotate: boolean;
  update(): void;
  addEventListener(type: "start" | "end" | "change", callback: () => void): void;
  removeEventListener(type: "start" | "end" | "change", callback: () => void): void;
}
function isOrbitNavigationSignals(value: unknown): value is OrbitNavigationSignals {
  return value !== null && typeof value === "object" && "object" in value && value.object instanceof Camera
    && "target" in value && value.target instanceof Vector3
    && "enabled" in value && typeof value.enabled === "boolean"
    && "enableDamping" in value && typeof value.enableDamping === "boolean" && "autoRotate" in value && typeof value.autoRotate === "boolean"
    && "update" in value && typeof value.update === "function"
    && "addEventListener" in value && typeof value.addEventListener === "function"
    && "removeEventListener" in value && typeof value.removeEventListener === "function";
}

/** 주 뷰의 실제 카메라에서 Drei OrbitControls의 우선순위 -1 갱신 뒤 실행한다. */
export function StudioBg3dCameraNavigationBridge({
  navigation,
  captureInFlightRef,
  frameLocked = false,
  simplified = false,
  detailHost,
  liveSpatialPoseSync,
}: {
  readonly navigation: StudioBg3dCameraNavigation;
  readonly captureInFlightRef?: React.RefObject<boolean>;
  readonly frameLocked?: boolean;
  readonly simplified?: boolean;
  readonly detailHost?: Pick<StudioBg3dSceneAssistantHost, "actorDetailPreview" | "setActorDetailPreview" | "isCapturing">;
  readonly liveSpatialPoseSync?: {
    readonly enabled?: boolean;
    readonly applyRemoteCamera?: boolean;
  };
}) {
  const camera = useThree(state => state.camera), controls = useThree(state => state.controls);
  const scene = useThree(state => state.scene), invalidate = useThree(state => state.invalidate);
  const owner = useMemo(() => ({ camera, controls }), [camera, controls]);
  const mapTime = useRef(0), connected = useRef(false), waitingSince = useRef<number | null>(null);
  const localGesturingRef = useRef(false);
  const { controller, readViewFor, blocked } = navigation;
  const orbitControls = isOrbitNavigationSignals(controls) && controls.object === camera ? controls : null;
  const spatialPoseBlocked = useCallback(() => !connected.current || blocked(), [blocked]);
  const { publishCurrentCamera, notifyLocalGestureStart } = useStudioBg3dLiveSpatialPoseSync({
    camera,
    controls: orbitControls,
    invalidate,
    captureInFlightRef,
    frameLocked,
    blocked: spatialPoseBlocked,
    localGesturingRef,
    isPanning: controller.isPanning,
    enabled: liveSpatialPoseSync?.enabled,
    applyRemoteCamera: liveSpatialPoseSync?.applyRemoteCamera,
  });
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
    localGesturingRef.current = false;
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
    const start = () => {
      localGesturingRef.current = true;
      notifyLocalGestureStart();
      controller.beginGesture();
      invalidate();
    };
    const end = () => {
      localGesturingRef.current = false;
      controller.endGesture();
      invalidate();
    };
    controls.addEventListener("start", start); controls.addEventListener("end", end); controls.addEventListener("change", invalidate);
    const unsubscribe = controller.subscribe(() => invalidate()); invalidate();
    return () => {
      connected.current = false;
      localGesturingRef.current = false;
      disconnect();
      unsubscribe();
      controls.removeEventListener("start", start);
      controls.removeEventListener("end", end);
      controls.removeEventListener("change", invalidate);
    };
  }, [camera, controls, controller, invalidate, notifyLocalGestureStart, owner]);
  // DOM에서 출력을 잠근 뒤 R3F가 enabled를 반영하기 전 한 프레임도 구도를 바꾸면 안 된다.
  // 입력이 없어도 OrbitControls(-1)는 구면 좌표를 왕복하며 마지막 자릿수를 바꿀 수 있다.
  const pausedOrbit = useRef<OrbitNavigationSignals | null>(null);
  useFrame(() => {
    if (!captureInFlightRef?.current || !isOrbitNavigationSignals(controls) || controls.object !== camera || !controls.enabled) return;
    pausedOrbit.current = controls;
    controls.enabled = false;
  }, -2);
  useFrame(() => {
    if (pausedOrbit.current) {
      pausedOrbit.current.enabled = true;
      pausedOrbit.current = null;
    }
    if (captureInFlightRef?.current || !connected.current || blocked()) return;
    const now = performance.now();
    const view = readViewFor(camera);
    if (!view) {
      waitingSince.current ??= now;
      if (now - waitingSince.current < 5_000) invalidate();
      return;
    }
    waitingSince.current = null;
    // OrbitControls의 start는 손가락이 닿기만 해도 온다. 실제로 구도가 바뀐 프레임에서만 조작기를 복구한다.
    if (!frameLocked && detailHost?.actorDetailPreview && !detailHost.isCapturing) {
      const before = detailHost.actorDetailPreview.view;
      // 이력은 높이 없는 평행 카메라에 화면 높이를 채운다. 이 보정 자체는 이동이 아니다.
      const reference = before.projection === "orthographic" && before.orthographicHeight === undefined
        ? { ...before, orthographicHeight: view.orthographicHeight } : before;
      if (!sameStudioBg3dNavigationView(view, reference)) detailHost.setActorDetailPreview?.(null);
    }
    if (controller.observe(owner, view, now, stopMomentum)) invalidate();
    publishCurrentCamera(now);
    if (controller.getSnapshot().mapOpen && (controller.getSnapshot().map === null || now - mapTime.current > 500) && !controller.getSnapshot().restoring) {
      mapTime.current = now; controller.setMap(collectStudioBg3dMinimapSnapshot(scene));
    }
  });
  return null;
}
