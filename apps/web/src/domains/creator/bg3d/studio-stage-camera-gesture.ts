import type { Camera, Vector3 } from "three";

interface StageCameraControls {
  readonly object: Camera;
  readonly target: Vector3;
  readonly autoRotate: boolean;
  enableDamping: boolean;
  addEventListener(type: "start" | "change" | "end", callback: () => void): void;
  removeEventListener(type: "start" | "change" | "end", callback: () => void): void;
}

const pixelsPerTurn = 1_440;
const clearance = 0.08;

/** 간편 편집에서 드래그할 때만 감도를 낮춘다. 저장해 둔 로우 앵글과 구도 전환은 그대로 둔다. */
export function bindStudioStageCameraGesture(controls: StageCameraControls) {
  if (!isManualOrbit(controls)) return;
  return bindOrbit(controls);
}

function isManualOrbit(controls: StageCameraControls): controls is ManualOrbit {
  return "rotateSpeed" in controls && typeof controls.rotateSpeed === "number"
    && "maxPolarAngle" in controls && typeof controls.maxPolarAngle === "number"
    && "domElement" in controls && controls.domElement instanceof HTMLElement;
}

interface ManualOrbit extends StageCameraControls {
  readonly domElement: HTMLElement;
  rotateSpeed: number;
  maxPolarAngle: number;
}

function bindOrbit(controls: ManualOrbit) {
  const { object: camera, target, domElement } = controls;
  let saved: { rotateSpeed: number; enableDamping: boolean; maxPolarAngle: number; floor: number | null } | null = null;

  function start() {
    if (saved || controls.autoRotate) return;
    // 지하 구도와 기울인 카메라에는 월드 Y축 바닥을 강제하지 않는다.
    const floor = camera.up.y > 0.99999 && camera.position.y >= 0 ? Math.min(clearance, camera.position.y) : null;
    saved = { rotateSpeed: controls.rotateSpeed, enableDamping: controls.enableDamping, maxPolarAngle: controls.maxPolarAngle, floor };
    // OrbitControls는 화면 높이만큼 끌면 한 바퀴 돈다. 좁은 화면에서도 40px가 약 10도가 되게 조정한다.
    controls.rotateSpeed = Math.min(saved.rotateSpeed, Math.max(1, domElement.clientHeight) / pixelsPerTurn);
    controls.enableDamping = false;
    if (floor === null) return;
    const radius = target.distanceTo(camera.position);
    if (radius > 0 && target.y >= floor) {
      controls.maxPolarAngle = Math.min(saved.maxPolarAngle, Math.acos(Math.max(-1, (floor - target.y) / radius)));
    }
  }

  function change() {
    if (saved?.floor == null || camera.position.y >= saved.floor) return;
    // 두 손가락 이동·확대에서는 거리도 변하므로 회전 제한만으로 부족하다. 시선 방향과 배율을 유지한다.
    const lift = saved.floor - camera.position.y;
    camera.position.y = saved.floor;
    target.y += lift;
    camera.updateMatrixWorld();
  }

  function end() {
    if (!saved) return;
    controls.rotateSpeed = saved.rotateSpeed;
    controls.enableDamping = saved.enableDamping;
    controls.maxPolarAngle = saved.maxPolarAngle;
    saved = null;
  }

  controls.addEventListener("start", start);
  controls.addEventListener("change", change);
  controls.addEventListener("end", end);
  domElement.addEventListener("pointercancel", end);
  window.addEventListener("blur", end);
  return () => {
    end();
    controls.removeEventListener("start", start);
    controls.removeEventListener("change", change);
    controls.removeEventListener("end", end);
    domElement.removeEventListener("pointercancel", end);
    window.removeEventListener("blur", end);
  };
}
