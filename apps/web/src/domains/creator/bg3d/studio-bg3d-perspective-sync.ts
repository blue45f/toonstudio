/**
 * BG3D 3D 카메라(화각·피치·요·롤·렌즈 시프트) → 2D 원고 투시 자(1점/2점/3점 소실점) 원클릭 동기화 브리지.
 */
import {
  perspectiveAssistFrom3dCameraProjection,
  perspectiveGuideStateFrom3dCameraProjection,
  perspectiveRigFrom3dCameraProjection,
  project3dCameraToPerspective,
  type Studio3dCameraPerspectiveProjection,
  type Studio3dViewportSize,
} from "../ruler/studio-3d-camera-perspective-bridge";

import type { StudioPerspectiveAssistDocument } from "../brush/studio-drawing-assist-document";
import type { StudioSyncedPerspectiveRig } from "../drawing/studio-perspective-3d-camera-sync";
import type { StudioPerspectiveGuideState } from "../drawing/StudioRulersPanel";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export const STUDIO_BG3D_PERSPECTIVE_SYNC_EVENT = "toonstudio:bg3d-perspective-sync" as const;

export interface StudioBg3dCameraPerspectiveInput {
  readonly position?: readonly [number, number, number];
  readonly target?: readonly [number, number, number];
  readonly up?: readonly [number, number, number];
  readonly projection?: "perspective" | "orthographic";
  readonly fovDegrees?: number;
  readonly zoom?: number;
  readonly orthoHalfHeight?: number;
  readonly nearClip?: number;
  readonly lensShift?: readonly [number, number];
}

export interface StudioBg3dCameraPerspectiveSyncPayload {
  readonly projection: Studio3dCameraPerspectiveProjection;
  readonly rig: StudioSyncedPerspectiveRig;
  readonly assist: StudioPerspectiveAssistDocument;
  readonly guideState: StudioPerspectiveGuideState;
  readonly fovDegrees: number;
  readonly aspect: number;
  readonly viewport: Studio3dViewportSize;
}

export type StudioBg3dCameraPerspectiveSyncBuildResult =
  | { readonly ok: true; readonly payload: StudioBg3dCameraPerspectiveSyncPayload }
  | { readonly ok: false; readonly reason: string };

function normalizeAspectRatio(aspect: number | null | undefined): number {
  return typeof aspect === "number" && Number.isFinite(aspect) && aspect > 0.1 && aspect < 10
    ? aspect
    : 16 / 9;
}

function resolveViewport(aspect: number, width?: number, height?: number): Studio3dViewportSize {
  if (typeof width === "number" && Number.isFinite(width) && width > 0 && typeof height === "number" && Number.isFinite(height) && height > 0) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const safeWidth = 1280;
  return { width: safeWidth, height: Math.max(160, Math.round(safeWidth / aspect)) };
}

function toCompleteBg3dCamera(camera: StudioBg3dCameraPerspectiveInput): StudioBg3dCameraSettings {
  return {
    position: camera.position ?? [0, 1.6, 5],
    target: camera.target ?? [0, 1.0, 0],
    up: camera.up ?? [0, 1, 0],
    projection: camera.projection === "orthographic" ? "orthographic" : "perspective",
    fovDegrees: typeof camera.fovDegrees === "number" && Number.isFinite(camera.fovDegrees) ? camera.fovDegrees : 45,
    zoom: typeof camera.zoom === "number" && Number.isFinite(camera.zoom) ? camera.zoom : 1,
    orthographicHeight: typeof camera.orthoHalfHeight === "number" && Number.isFinite(camera.orthoHalfHeight) ? camera.orthoHalfHeight : 4,
    nearClip: typeof camera.nearClip === "number" && Number.isFinite(camera.nearClip) ? camera.nearClip : 0.1,
    lensShift: camera.lensShift ?? [0, 0],
  };
}

export function buildStudioBg3dCameraPerspectiveSync(input: {
  readonly camera?: StudioBg3dCameraPerspectiveInput | null;
  readonly exportAspectRatio?: number | null;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
}): StudioBg3dCameraPerspectiveSyncBuildResult {
  if (!input.camera) {
    return { ok: false, reason: "카메라 구도 정보를 찾을 수 없어 2D 투시 자를 맞출 수 없어요." };
  }
  if (input.camera.projection === "orthographic") {
    return { ok: false, reason: "정사영 투영에서는 원근 소실점을 계산할 수 없어요. 원근 카메라로 전환해 주세요." };
  }
  const aspect = normalizeAspectRatio(input.exportAspectRatio);
  const viewport = resolveViewport(aspect, input.viewportWidth, input.viewportHeight);
  const settings = toCompleteBg3dCamera(input.camera);
  const projection = project3dCameraToPerspective(
    { kind: "bg3d-settings", settings, aspect },
    viewport,
  );
  if (projection.projectionKind !== "perspective" || projection.vanishingPoints.length === 0) {
    return { ok: false, reason: "현재 3D 카메라 구도로 유효한 소실점을 계산하지 못했어요." };
  }
  return {
    ok: true,
    payload: {
      projection,
      rig: perspectiveRigFrom3dCameraProjection(projection),
      assist: perspectiveAssistFrom3dCameraProjection(projection),
      guideState: perspectiveGuideStateFrom3dCameraProjection(projection),
      fovDegrees: settings.fovDegrees,
      aspect,
      viewport,
    },
  };
}

export function dispatchStudioBg3dPerspectiveSync(
  payload: StudioBg3dCameraPerspectiveSyncPayload,
  onSync?: (payload: StudioBg3dCameraPerspectiveSyncPayload) => void,
): void {
  onSync?.(payload);
  if (typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(STUDIO_BG3D_PERSPECTIVE_SYNC_EVENT, { detail: payload }));
  }
}

export function formatStudioBg3dPerspectiveSyncStatus(
  payload: StudioBg3dCameraPerspectiveSyncPayload,
  locale: "ko" | "en" = "ko",
): string {
  const modeLabel = payload.projection.mode === "3p"
    ? (locale === "en" ? "3-Point" : "3점 투시")
    : payload.projection.mode === "2p"
      ? (locale === "en" ? "2-Point" : "2점 투시")
      : (locale === "en" ? "1-Point" : "1점 투시");
  const vpCount = payload.projection.vanishingPoints.length;
  const fov = Math.round(payload.fovDegrees);
  return locale === "en"
    ? `Applied to 2D ruler · ${modeLabel} · ${vpCount} VPs · FOV ${fov}°`
    : `2D 투시 자 적용됨 · ${modeLabel} · 소실점 ${vpCount}개 · 화각 ${fov}°`;
}
