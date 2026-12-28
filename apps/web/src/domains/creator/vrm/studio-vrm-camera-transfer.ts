import { PerspectiveCamera } from "three";

import { restoreStudioVrmCameraFrame, type StudioVrmCameraFrame } from "./studio-vrm-detail-camera";

import type { OrbitLike, StudioVrmCutCamera } from "./StudioVrmPoserTypes";
import type { VRM } from "@pixiv/three-vrm";
import type { Camera } from "three";

type CameraOwner = { current: StudioVrmCutCamera | null };
type ManualView = { frame: StudioVrmCameraFrame; resetNonce: number };
type Viewport = { vrm: VRM; presetId: string } & ({ read: () => ManualView | null } | { saved: ManualView });

// 원고에서 불러온 custom 시점과 달리, 일반 프리셋의 조절값은 같은 작업실 안에서만 유효하다.
const viewports = new WeakMap<CameraOwner, Viewport>();

function values({ original, rotation, zoom }: StudioVrmCameraFrame) {
  return [...original.position, ...rotation.toArray(), ...original.up, ...original.target, original.fovDegrees, zoom];
}

export function sameStudioVrmCameraFrame(a: StudioVrmCameraFrame, b: StudioVrmCameraFrame) {
  const previous = values(a);
  return values(b).every((value, i) => Math.abs(value - previous[i]) < 1e-6);
}

/** 두 화면의 마운트 순서에 관계없이 이전 조작기가 직접 맞춘 구도만 한 번 가져온다. */
export function bindStudioVrmCameraTransfer(
  owner: CameraOwner, vrm: VRM | null, presetId: string, resetNonce: number, camera: Camera, controls: OrbitLike,
  readFrame: () => StudioVrmCameraFrame | null, invalidate: () => void,
) {
  const previous = viewports.get(owner);
  if (previous && (previous.vrm !== vrm || previous.presetId !== presetId)) viewports.delete(owner);
  if (!vrm || presetId === "custom" || !(camera instanceof PerspectiveCamera) || !controls?.target) return;
  const source = viewports.get(owner);
  const saved = !source ? null : "saved" in source ? source.saved : source.read();
  // onReady 직후 삽입이 시작되면 첫 프레임부터 카메라가 잠긴다. 그 전에 렌더 카메라를 복원한다.
  const manual = saved && saved.resetNonce === resetNonce ? saved.frame : null;
  if (manual) restoreStudioVrmCameraFrame(camera, controls, manual, invalidate);
  let restored = Boolean(manual);
  let automatic: StudioVrmCameraFrame | null = null;
  const ready = () => Boolean(manual || automatic);
  const viewport = {
    vrm, presetId,
    read() {
      if (!ready()) return null;
      const frame = readFrame();
      if (!frame || (automatic && sameStudioVrmCameraFrame(automatic, frame))) return null;
      return { frame, resetNonce };
    },
  };
  viewports.set(owner, viewport);
  return {
    ready,
    consumeRestored(frameCamera: Camera, nonce: number) {
      if (!restored || camera !== frameCamera || resetNonce !== nonce || viewports.get(owner) !== viewport) return false;
      restored = false;
      return true;
    },
    rememberFit(frameCamera: Camera, nonce: number) {
      if (camera !== frameCamera || resetNonce !== nonce || viewports.get(owner) !== viewport) return;
      automatic = readFrame();
    },
    release() {
      if (viewports.get(owner) !== viewport) return;
      // 늦게 해제되는 화면은 다음 화면을 덮지 않는다. 먼저 해제될 때도 카메라와 DOM 참조는 남기지 않는다.
      const outgoing = viewport.read();
      if (outgoing) viewports.set(owner, { vrm, presetId, saved: outgoing });
      else viewports.delete(owner);
    },
  };
}
