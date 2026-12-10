/** 장치 깊이를 카메라 전방 거리(m)로 되돌리는, 엔진과 무관한 캡처 메타데이터. */
export interface StudioBg3dDepthProjection {
  readonly kind: "perspective" | "orthographic";
  readonly nearMeters: number;
  readonly farMeters: number;
}

export function isStudioBg3dDepthProjection(value: unknown): value is StudioBg3dDepthProjection {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  if (!("kind" in value) || !("nearMeters" in value) || !("farMeters" in value)) return false;
  return Object.keys(value).length === 3 && (value.kind === "perspective" || value.kind === "orthographic")
    && typeof value.nearMeters === "number" && Number.isFinite(value.nearMeters) && value.nearMeters >= 0
    && (value.kind !== "perspective" || value.nearMeters > 0)
    && typeof value.farMeters === "number" && Number.isFinite(value.farMeters)
    && value.farMeters > value.nearMeters && value.farMeters <= 100_000;
}

export function studioBg3dDepthMeters(depth: number, projection: StudioBg3dDepthProjection): number {
  const { nearMeters: near, farMeters: far } = projection;
  return projection.kind === "orthographic" ? near + depth * (far - near)
    : near * far / (far - depth * (far - near));
}
