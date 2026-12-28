import * as THREE from "three";

import { STUDIO_STAMP_BRUSH_DEFAULTS } from "../brush/studio-brush-stamp-engine";

import type { StudioVrmPoserInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type {
  StudioVrmCreativeSqliteRepository,
  StudioVrmCustomPose,
} from "./studio-vrm-creative-sqlite-repository";
import type { StudioVrmFullBodyIkResult } from "./studio-vrm-full-body-ik";
import type { CameraPreset } from "./studio-vrm-poser-catalogs";
import type { FullVrmState, PoseBoneMap } from "./studio-vrm-poser-utils";
import type {
  StudioVrmCameraSettings,
  StudioVrmPoseTranslations,
  StudioVrmSceneDocument,
} from "./studio-vrm-scene-document";
import type { StudioVrmTexturePaintEnvironmentSignals } from "./studio-vrm-texture-paint-device-tier";
import type { StudioVrmTrackingCalibrationRepository } from "./studio-vrm-tracking-calibration-sqlite-repository";
import type { StudioVrmUserIkResult } from "./studio-vrm-user-ik";
import type {
  StudioVrmIkEffectorBone,
  StudioVrmIkHandleControl,
  StudioVrmJointHandleBone,
} from "./StudioVrmJointHandles";
import type { StudioVrmTexturePaintPanelSettings } from "./StudioVrmTexturePaintPanel";
import type { SharedAssetCatalogPage } from "@/platform/creator-client";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export type StudioVrmPoserProps = {
  open: boolean;
  onClose: () => void;
  onInsert: (result: StudioVrmPoserInsertResult) => boolean | void | Promise<boolean | void>;
  initialDataUrl?: string;
  initialScene?: StudioVrmSceneDocument;
  onApplyCutPaint?: (paint: StudioVrmSceneDocument["surfacePaint"], current: () => boolean) => Promise<boolean>;
  cutPaintSession?: import("./studio-vrm-cut-paint-session").StudioVrmCutPaintSession;
  /**
   * One-shot seed from Elements 3D rail: spawn a VRM prop after open, then call
   * `onSeedObjectInsertConsumed`.
   */
  seedPropId?: string | null;
  onSeedObjectInsertConsumed?: () => void;
  /** Async test seam. Product defaults to the shared studio-local-v12.db authority. */
  creativeRepository?: StudioVrmCreativeSqliteRepository;
  /** Async test seam. Product defaults to a dedicated namespace in studio-local-v12.db. */
  trackingCalibrationRepository?: StudioVrmTrackingCalibrationRepository;
};

export type LoadStatus = "empty" | "loading" | "ready" | "error";
export type LibraryStatus = "loading" | "ready" | "error";
export type TexturePaintPersistenceStatus = "idle" | "restoring" | "ready" | "error";
export type VrmCreativePersistenceStatus =
  | "hydrating"
  | "sqlite"
  | "saving"
  | "memory"
  | "read-error";

export type CaptureState = {
  gl: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.Camera | null;
};

export type CustomPose = StudioVrmCustomPose;

export const STUDIO_VRM_CAPTURE_PNG_TIMEOUT_MS = 20_000;
export const STUDIO_VRM_SHARE_TIMEOUT_MS = 30_000;
export const DEFAULT_VRM_CUSTOM_COLORS: Record<string, string> = {};

// 웹캠 솔버가 내보내는 몸 관절. 모두 quaternion 슬러프로 떨림을 줄여 따라가고, 추적이 끊기면 사용자 포즈로 돌아간다.
// 머리·목은 얼굴 채널이 따로 다룬다.
export const WEBCAM_BODY_BONES = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "leftShoulder",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightShoulder",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
] as const;

// 추적 끊김 시 사용자 포즈 복귀 속도(half-life, 초). 짧은 깜빡임엔 거의 흔들리지 않게 충분히 길게.
export const WEBCAM_FADE_HALF_LIFE = 0.5;

// vrm.lookAt 직접 구동 시 이중 적용을 막을 시선 표정 이름(lookAt 부재 모델 폴백용).
export const LOOK_EXPRESSION_NAMES = new Set(["lookUp", "lookDown", "lookLeft", "lookRight"]);

export const CONTROL_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";
export const ICON_BUTTON =
  "inline-grid size-11 place-items-center rounded-lg border border-line bg-card text-fg-3 transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
export const VIEWPORT_BTN =
  "grid size-11 place-items-center rounded-lg border border-line/70 bg-panel/80 text-fg-2 shadow-sm transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:size-9";

export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

export function isStudioVrmTexturePaintBrushProductBlocked(
  tool: StudioVrmTexturePaintPanelSettings["tool"],
): boolean {
  // The measured round surface provider is admitted; only the legacy stamp-brush state remains.
  return tool === "brush";
}

export const DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS: StudioVrmTexturePaintPanelSettings = {
  tool: "fill",
  brushKind: "ink",
  color: "#d85f48",
  sizeTexels: 48,
  opacity: 1,
  blend: "normal",
  fillScope: "contiguous",
  fillTolerance: 24,
  tuning: {
    flow: STUDIO_STAMP_BRUSH_DEFAULTS.ink.flow,
    hardness: STUDIO_STAMP_BRUSH_DEFAULTS.ink.hardness,
    minSize: STUDIO_STAMP_BRUSH_DEFAULTS.ink.minSizeRatio,
  },
};

export type StudioVrmTexturePaintSettingsUpdate =
  Partial<Omit<StudioVrmTexturePaintPanelSettings, "tuning">> & {
    readonly tuning?: Partial<StudioVrmTexturePaintPanelSettings["tuning"]>;
  };

export function readStudioVrmTexturePaintEnvironmentSignals(): StudioVrmTexturePaintEnvironmentSignals {
  if (typeof window === "undefined") {
    return {
      coarsePointer: false,
      viewportWidthCssPixels: null,
      deviceMemoryGb: null,
    };
  }
  const navigatorWithDeviceMemory = window.navigator as Navigator & {
    readonly deviceMemory?: number;
  };
  const deviceMemory = navigatorWithDeviceMemory.deviceMemory;
  return {
    coarsePointer:
      typeof window.matchMedia === "function"
      && window.matchMedia("(pointer: coarse)").matches,
    viewportWidthCssPixels:
      Number.isFinite(window.innerWidth) && window.innerWidth > 0
        ? window.innerWidth
        : null,
    deviceMemoryGb:
      typeof deviceMemory === "number" && Number.isFinite(deviceMemory)
        ? deviceMemory
        : null,
  };
}

export const VIEWPORT_POSE_BONES: readonly VRMHumanBoneName[] = Object.freeze([
  "hips", "spine", "chest", "upperChest", "neck", "head",
  "leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand",
  "rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand",
  "leftUpperLeg", "leftLowerLeg", "leftFoot", "leftToes",
  "rightUpperLeg", "rightLowerLeg", "rightFoot", "rightToes",
]);

export type StudioVrmDirectJointRotationTransaction = {
  vrm: VRM;
  bone: StudioVrmJointHandleBone;
  before: FullVrmState;
  originalPoseId: string;
  baselineBones: PoseBoneMap;
  baselineRotation: readonly [number, number, number];
  latestBones: PoseBoneMap;
  latestRotation: readonly [number, number, number];
  didPreview: boolean;
};

export type StudioVrmIkTransaction = {
  vrm: VRM;
  coordinateScene: THREE.Scene;
  effector: StudioVrmIkEffectorBone;
  control: StudioVrmIkHandleControl;
  revision: number;
  /** React-side pose/config snapshot that owns this pointer transaction. */
  authoritativeSignature: string;
  baseline: {
    bones: PoseBoneMap;
    yOffset: number;
    translations: StudioVrmPoseTranslations;
  };
  targetWorld: THREE.Vector3;
  poleWorld?: THREE.Vector3;
  latest: StudioVrmUserIkResult | StudioVrmFullBodyIkResult | null;
};

export type PendingStudioVrmPersistentIkCommand = {
  before: FullVrmState;
  candidateAfter: FullVrmState;
  inputSignature: string;
  historyGeneration: number;
  /** 새로 고른 자세다. 닿지 않는 고정점은 풀고 자세를 입힌다. 없으면 누르기 전으로 되돌린다. */
  releasesPins?: boolean;
};

export function applyCameraPreset(camera: THREE.Camera, preset: CameraPreset, invalidate: () => void) {
  camera.position.set(preset.position[0], preset.position[1], preset.position[2]);
  camera.lookAt(preset.target[0], preset.target[1], preset.target[2]);

  if (camera instanceof THREE.PerspectiveCamera) {
    camera.fov = preset.fov;
    camera.updateProjectionMatrix();
  }

  camera.updateMatrixWorld();
  invalidate();
}

export type OrbitLike = {
  enableDamping?: boolean;
  autoRotate?: boolean;
  enabled?: boolean;
  target?: THREE.Vector3;
  minDistance?: number;
  maxDistance?: number;
  update?: () => void;
} | null;

/** 원고 캡처 직후부터 댐핑을 멈춘다. React가 잠금 상태를 반영하기 전 프레임도 포함한다. */
export function pauseStudioVrmCaptureOrbit(controls: OrbitLike): () => void {
  if (!controls?.enabled) return () => undefined;
  controls.enabled = false;
  let released = false;
  return () => {
    if (!released) controls.enabled = true;
    released = true;
  };
}

export type StudioVrmCameraRestoreOptions = {
  /** 궤도 조작의 최소·최대 거리를 넓혀 복원한 거리가 잘리지 않게 한다(렌즈 돌리 줌처럼 거리를 일부러 바꿀 때). */
  readonly fitOrbitDistance?: boolean;
};

export function restorePerspectiveCamera(
  camera: THREE.Camera,
  controls: OrbitLike,
  settings: StudioVrmCameraSettings,
  invalidate: () => void,
  options: StudioVrmCameraRestoreOptions = {},
): void {
  if (camera.type !== "PerspectiveCamera") return;
  const perspective = camera as THREE.PerspectiveCamera;
  perspective.position.set(settings.position[0], settings.position[1], settings.position[2]);
  perspective.up.set(settings.up[0], settings.up[1], settings.up[2]).normalize();
  perspective.fov = settings.fovDegrees;
  perspective.near = settings.near;
  perspective.far = settings.far;
  perspective.lookAt(settings.target[0], settings.target[1], settings.target[2]);
  perspective.updateProjectionMatrix();
  perspective.updateMatrixWorld();
  if (controls?.target) {
    controls.target.set(settings.target[0], settings.target[1], settings.target[2]);
  }
  if (options.fitOrbitDistance && controls) {
    const distance = perspective.position.distanceTo(new THREE.Vector3(...settings.target));
    if (Number.isFinite(distance) && distance > 0) {
      if (typeof controls.minDistance === "number") controls.minDistance = Math.min(controls.minDistance, distance * 0.999);
      if (typeof controls.maxDistance === "number") controls.maxDistance = Math.max(controls.maxDistance, distance * 1.001);
    }
  }
  controls?.update?.();
  invalidate();
}

/** 같은 VRM의 셰이퍼·고급 편집 화면이 공유하는 재편집 시점. */
export interface StudioVrmCutCamera {
  readonly vrm: VRM;
  settings: StudioVrmCameraSettings;
  read?: ViewportApi["readCamera"];
}

export type ViewportApi = {
  readonly detailView?: import("./studio-vrm-detail-camera").StudioVrmDetailCamera;
  readonly framing?: {
    consumeRestored(camera: THREE.Camera, resetNonce: number): boolean;
    rememberFit(camera: THREE.Camera, resetNonce: number): void;
  };
  pauseOrbit?: () => () => void;
  zoomBy: (factor: number) => void;
  readCamera: () => StudioVrmCameraSettings | null;
  restoreCamera: (settings: StudioVrmCameraSettings, options?: StudioVrmCameraRestoreOptions) => void;
};

export type StudioVrmBroadcastCameraLease = Readonly<{
  settings: StudioVrmCameraSettings;
  restoreCamera: ViewportApi["restoreCamera"];
}>;

export function restoreStudioVrmBroadcastImperativeState(input: Readonly<{
  cameraLeaseRef: { current: StudioVrmBroadcastCameraLease | null };
  mutationLockSnapshotRef: {
    current: Readonly<{ texturePaint: boolean; wardrobe: boolean }> | null;
  };
  texturePaintMutationBlockedRef: { current: boolean };
  wardrobeMutationBlockedRef: { current: boolean };
}>): boolean {
  const cameraLease = input.cameraLeaseRef.current;
  input.cameraLeaseRef.current = null;
  const mutationSnapshot = input.mutationLockSnapshotRef.current;
  input.mutationLockSnapshotRef.current = null;
  let cameraRestored = true;
  try {
    if (cameraLease) cameraLease.restoreCamera(cameraLease.settings);
  } catch {
    cameraRestored = false;
  } finally {
    if (mutationSnapshot) {
      input.texturePaintMutationBlockedRef.current = mutationSnapshot.texturePaint;
      input.wardrobeMutationBlockedRef.current = mutationSnapshot.wardrobe;
    }
  }
  return cameraRestored;
}

export function normalizeCatalogNextOffset(currentOffset: number, page: SharedAssetCatalogPage): number | null {
  if (!page.hasMore || page.nextOffset === null) return null;
  if (typeof page.nextOffset !== "number" || !Number.isInteger(page.nextOffset)) return null;
  if (page.nextOffset < currentOffset + 1) return null;
  return page.nextOffset;
}

export type StudioVrmCaptureVisualAuthority = Readonly<{
  identity: string;
  fullState: FullVrmState;
}>;
