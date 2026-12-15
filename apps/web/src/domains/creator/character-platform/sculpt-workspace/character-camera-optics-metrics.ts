/**
 * 3D 캐릭터 카메라 35mm 광학 초점거리·정면 조명 정렬·신체 계측 유틸리티.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 공개 35mm 풀프레임 센서 기하(세로 24mm)와
 * Three.js 광원·카메라 표준 속성만으로 작성했다.
 */
import type * as THREE from "three";
import type { StudioVrmProportions } from "../../vrm/studio-vrm-proportion-core";

export interface CameraFocalLengthPreset {
  readonly focalMm: number;
  readonly labelKo: string;
  readonly hintKo: string;
  readonly fovDeg: number;
}

const FULL_FRAME_SENSOR_HEIGHT_MM = 24;

/** 35mm 풀프레임 환산 초점거리(mm)를 수직 시야각(deg)으로 변환한다. */
export function focalLengthMmToVerticalFovDeg(focalMm: number): number {
  const safeMm = Number.isFinite(focalMm) ? Math.min(200, Math.max(14, focalMm)) : 50;
  const rad = 2 * Math.atan(FULL_FRAME_SENSOR_HEIGHT_MM / (2 * safeMm));
  return Number(((rad * 180) / Math.PI).toFixed(1));
}

export const CHARACTER_CAMERA_FOCAL_PRESETS: readonly CameraFocalLengthPreset[] = Object.freeze([
  { focalMm: 24, labelKo: "24mm 광각", hintKo: "역동적 원근감", fovDeg: focalLengthMmToVerticalFovDeg(24) },
  { focalMm: 35, labelKo: "35mm 스냅", hintKo: "자연스러운 전신", fovDeg: focalLengthMmToVerticalFovDeg(35) },
  { focalMm: 50, labelKo: "50mm 표준", hintKo: "기본 웹툰 시점", fovDeg: focalLengthMmToVerticalFovDeg(50) },
  { focalMm: 85, labelKo: "85mm 인물", hintKo: "왜곡 적은 클로즈업", fovDeg: focalLengthMmToVerticalFovDeg(85) },
  { focalMm: 135, labelKo: "135mm 망원", hintKo: "평면적 일러스트 구도", fovDeg: focalLengthMmToVerticalFovDeg(135) },
]);

interface PerspectiveCameraTarget {
  fov?: number;
  isPerspectiveCamera?: boolean;
  updateProjectionMatrix?: () => void;
  position?: { readonly x: number; readonly y: number; readonly z: number };
}

/** 뷰포트 원근 카메라에 초점거리(mm) 기반 수직 FOV를 즉시 반영한다. */
export function applyCameraFocalLengthToCamera(
  camera: PerspectiveCameraTarget | null | undefined,
  focalMm: number,
): number | null {
  if (!camera || typeof camera.fov !== "number") return null;
  const fovDeg = focalLengthMmToVerticalFovDeg(focalMm);
  camera.fov = fovDeg;
  camera.updateProjectionMatrix?.();
  return fovDeg;
}

type LightPosition = readonly [number, number, number];
const frontLightPositions = new WeakMap<object, { original: LightPosition; applied: LightPosition }>();

interface DirectionalLightCandidate {
  readonly isDirectionalLight?: boolean;
  readonly position?: {
    x: number;
    y: number;
    z: number;
    set?: (x: number, y: number, z: number) => void;
  };
}

/**
 * 씬의 방향광을 카메라 정면 약간 위쪽 오프셋에 맞춰 얼굴 그림자를 정돈하거나 원래 위치로 되돌린다.
 */
export function applyFrontLightLockToScene(
  scene: { readonly traverse?: (cb: (obj: THREE.Object3D) => void) => void } | null | undefined,
  cameraPosition: { readonly x: number; readonly y: number; readonly z: number } | null | undefined,
  enabled: boolean,
): number {
  if (!scene || typeof scene.traverse !== "function") return 0;
  let updated = 0;
  scene.traverse((node) => {
    const light: DirectionalLightCandidate = node;
    if (!light.isDirectionalLight || !light.position) return;
    const { position } = light;
    const previous = frontLightPositions.get(node);
    const unchanged = previous !== undefined && previous.applied[0] === position.x
      && previous.applied[1] === position.y && previous.applied[2] === position.z;
    let next: LightPosition;
    if (enabled && cameraPosition) {
      const cx = Number.isFinite(cameraPosition.x) ? cameraPosition.x : 0;
      const cy = Number.isFinite(cameraPosition.y) ? cameraPosition.y : 1.5;
      const cz = Number.isFinite(cameraPosition.z) ? cameraPosition.z : 2.5;
      next = [cx * 0.9 + 0.25, Math.max(1.2, cy + 0.35), cz * 0.9 + 0.4];
      frontLightPositions.set(node, {
        original: unchanged ? previous.original : [position.x, position.y, position.z],
        applied: next,
      });
    } else {
      frontLightPositions.delete(node);
      // 잠금 중 사용자가 조명을 다시 조정했다면 그 값을 덮어쓰지 않는다.
      if (!unchanged) return;
      next = previous.original;
    }
    if (position.set) position.set(...next);
    else [position.x, position.y, position.z] = next;
    updated += 1;
  });
  return updated;
}

export interface CharacterBodyMetrics {
  readonly heightCm: number;
  readonly headRatio: number;
  readonly summaryKo: string;
}

/** 체형 비율 파라미터로부터 기준 신장(cm)과 등신비를 산출한다. */
export function computeCharacterBodyMetrics(
  proportions: Partial<StudioVrmProportions> | null | undefined,
): CharacterBodyMetrics {
  const overall =
    typeof proportions?.overallHeight === "number" && Number.isFinite(proportions.overallHeight)
      ? proportions.overallHeight
      : 1;
  const headBodyRatio =
    typeof proportions?.headBodyRatio === "number" && Number.isFinite(proportions.headBodyRatio)
      ? proportions.headBodyRatio
      : 1;
  const heightCm = Math.round(165 * Math.min(1.4, Math.max(0.55, overall)));
  const headRatio = Number(Math.min(9.0, Math.max(2.5, 7.0 * headBodyRatio)).toFixed(1));
  return Object.freeze({
    heightCm,
    headRatio,
    summaryKo: `신장 약 ${heightCm}cm · ${headRatio.toFixed(1)}등신`,
  });
}


export type EyeballHighlightMode = "fix" | "cam" | "light" | "world";

export interface EyeballHighlightSettings {
  readonly mode: EyeballHighlightMode;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly alpha: number;
}

export const DEFAULT_EYEBALL_HIGHLIGHT: EyeballHighlightSettings = Object.freeze({
  mode: "cam",
  offsetX: 0,
  offsetY: 0,
  alpha: 1,
});

export const EYEBALL_HIGHLIGHT_MODE_OPTIONS: readonly {
  readonly id: EyeballHighlightMode;
  readonly labelKo: string;
  readonly hintKo: string;
}[] = Object.freeze([
  { id: "cam", labelKo: "카메라 추종", hintKo: "시점 회전에 맞춰 자연스럽게 반짝임 유지" },
  { id: "fix", labelKo: "고정 위치", hintKo: "지정한 좌표를 그대로 유지" },
  { id: "light", labelKo: "주광원 연동", hintKo: "메인 조명 방향에 맞춰 반사광 정렬" },
  { id: "world", labelKo: "월드 기준", hintKo: "월드 좌표계 방향 고정" },
]);

const EYE_HIGHLIGHT_NAME_RE = /eye.*highlight|highlight.*eye|catchlight|eyehighlight/iu;

/** VRM 안구 캐치라이트/하이라이트 메시·재질에 투명도 및 오프셋을 적용한다. */
export function applyEyeballHighlightSettingsToVrm(
  vrm: { readonly scene?: { readonly traverse?: (cb: (node: THREE.Object3D) => void) => void } } | null | undefined,
  settings: EyeballHighlightSettings,
): number {
  const scene = vrm?.scene;
  if (!scene || typeof scene.traverse !== "function") return 0;
  const clampedAlpha = Math.min(1, Math.max(0, Number.isFinite(settings.alpha) ? settings.alpha : 1));
  const ox = Math.min(0.5, Math.max(-0.5, Number.isFinite(settings.offsetX) ? settings.offsetX : 0));
  const oy = Math.min(0.5, Math.max(-0.5, Number.isFinite(settings.offsetY) ? settings.offsetY : 0));
  let updated = 0;

  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    const rawMat = mesh.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    const nodeMatches = EYE_HIGHLIGHT_NAME_RE.test(node.name ?? "");
    for (const mat of mats) {
      if (!nodeMatches && !EYE_HIGHLIGHT_NAME_RE.test(mat.name ?? "")) continue;
      const m = mat as THREE.Material & {
        opacity?: number;
        transparent?: boolean;
        map?: { offset?: { set?: (x: number, y: number) => void } } | null;
        userData?: Record<string, unknown>;
      };
      m.transparent = true;
      m.opacity = clampedAlpha;
      m.visible = clampedAlpha > 0.001;
      m.map?.offset?.set?.(ox, oy);
      m.userData = { ...(m.userData ?? {}), eyeballHighlight: settings };
      updated += 1;
    }
  });
  return updated;
}
