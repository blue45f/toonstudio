import { isStudioBg3dDepthProjection, studioBg3dDepthMeters } from "./studio-bg3d-depth-projection";
import type { StudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import type { StudioBg3dLineOutputSettings } from "./studio-bg3d-scene-document-types";

export interface StudioBg3dDistanceRaster {
  readonly depth?: Float32Array;
  readonly depthProjection?: StudioBg3dDepthProjection;
  readonly linearDepth?: Float32Array;
  readonly linearDepthNearMeters?: number;
  readonly linearDepthFarMeters?: number;
}

export function assertStudioBg3dDistanceRaster(input: StudioBg3dDistanceRaster, pixels: number): void {
  if (input.depth?.length === pixels && isStudioBg3dDepthProjection(input.depthProjection)) return;
  if (input.linearDepth instanceof Float32Array && input.linearDepth.length === pixels
    && input.linearDepth.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
    && typeof input.linearDepthNearMeters === "number"
    && Number.isFinite(input.linearDepthNearMeters) && input.linearDepthNearMeters >= 0
    && typeof input.linearDepthFarMeters === "number" && Number.isFinite(input.linearDepthFarMeters)
    && input.linearDepthFarMeters > input.linearDepthNearMeters) return;
  throw new Error("거리별 선·톤에는 실제 카메라 거리 정보가 있는 깊이 캡처가 필요해요.");
}

export function studioBg3dLtPixelMeters(input: StudioBg3dDistanceRaster, index: number): number {
  if (input.depth && input.depthProjection) return studioBg3dDepthMeters(input.depth[index] ?? 1, input.depthProjection);
  const near = input.linearDepthNearMeters ?? 0;
  return near + (input.linearDepth?.[index] ?? 1) * ((input.linearDepthFarMeters ?? near) - near);
}

/** 원본 보간식은 비공개다. 전방 거리 0..기준 거리에서 선형 보간하고 그 이후 값을 고정한다. */
export function interpolateStudioBg3dDistance(near: number, far: number, meters: number, referenceMeters: number): number {
  const t = Math.min(1, Math.max(0, meters / referenceMeters));
  return near + (far - near) * t;
}

export function studioBg3dLtWidthScale(line: Pick<StudioBg3dLineOutputSettings, "widthReferenceHeight">, fullHeight: number): number {
  return line.widthReferenceHeight ? fullHeight / line.widthReferenceHeight : 1;
}

/** 정규화 전 unknown도 안전하게 처리한다. 잘못된 설정은 별도 렌더 검증이 거부한다. */
export function studioBg3dLtStyleHalo(line: unknown, fullHeight: number): number {
  if (typeof line !== "object" || line === null) return 12;
  const base = "widthPx" in line && typeof line.widthPx === "number" ? line.widthPx : 8;
  const reference = "widthReferenceHeight" in line && typeof line.widthReferenceHeight === "number"
    ? Math.max(64, line.widthReferenceHeight) : null;
  const profile = "distanceWidth" in line ? line.distanceWidth : null;
  const near = profile && typeof profile === "object" && "nearPx" in profile && typeof profile.nearPx === "number" ? profile.nearPx : base;
  const far = profile && typeof profile === "object" && "farPx" in profile && typeof profile.farPx === "number" ? profile.farPx : base;
  const scale = reference ? fullHeight / reference : 1;
  const widest = Math.min(8, Math.max(base, near, far)) * scale;
  // 안쪽 알파 윤곽과, 주선 주변 비움→재질선 확장을 모두 포함한다. 후자는 얇은 주선일 때 더 넓을 수 있다.
  const textureReach = (Math.min(8, Math.max(3, base + 2)) + Math.max(1, base - 2)) * scale / 2 + 7;
  return Number.isFinite(widest) && Number.isFinite(textureReach)
    ? Math.max(12, Math.ceil(widest) + 4, scale === 1 ? 12 : Math.ceil(textureReach)) : 12;
}
