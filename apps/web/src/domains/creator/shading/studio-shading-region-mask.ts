import { rasterizeStudioLassoFillMask, type StudioLassoFillPoint } from "../studio-lasso-fill";
import { SHADING_ASSIST_MAX_PIXELS, type StudioShadingOutputMask } from "../studio-shading-assist";

import type { StudioImageDataLike } from "../studio-filters";

export type StudioShadingRegionSelection =
  | { readonly kind: "all" }
  | { readonly kind: "lasso"; readonly points: readonly StudioLassoFillPoint[] };

export interface StudioShadingRegionSettings {
  readonly selection: StudioShadingRegionSelection;
  readonly background: {
    readonly enabled: boolean;
    readonly color: readonly [number, number, number];
    readonly tolerance: number;
  };
}
export const STUDIO_SHADING_REGION_MAX_POINTS = 4096;
export const DEFAULT_STUDIO_SHADING_REGION: StudioShadingRegionSettings = Object.freeze({
  selection: { kind: "all" as const },
  background: { enabled: false, color: [255, 255, 255] as const, tolerance: 0 },
});

/** 라소는 정규화 좌표로 저장하고 정본 픽셀 중심 규칙으로 원본 크기에서 다시 만든다. */
export function buildStudioShadingRegionMask(
  source: StudioImageDataLike,
  settings: StudioShadingRegionSettings,
): StudioShadingOutputMask | null {
  if (settings.selection.kind === "all" && !settings.background.enabled) return null;
  const { width, height, data } = source;
  const count = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
    || count > SHADING_ASSIST_MAX_PIXELS || data.length < count * 4) {
    throw new RangeError("studio-shading-region-source");
  }
  const points = settings.selection.kind === "lasso" ? settings.selection.points : null;
  if (points && (points.length > STUDIO_SHADING_REGION_MAX_POINTS
    || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y)
      || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1))) {
    throw new RangeError("studio-shading-region-polygon");
  }
  let mask: Uint8Array;
  if (!points) mask = new Uint8Array(count).fill(1);
  else if (new Set(points.map(point => String(point.x) + "," + String(point.y))).size < 3) mask = new Uint8Array(count);
  else mask = rasterizeStudioLassoFillMask(points.map(point => ({ x: point.x * width, y: point.y * height })), width, height);

  if (settings.background.enabled) {
    const { color, tolerance } = settings.background;
    if (color.some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)
      || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 64) {
      throw new RangeError("studio-shading-region-background");
    }
    // 가장자리와 이어진 지정색만 제거한다. 같은 색의 닫힌 내부 영역은 보존한다.
    // 방문 표식은 마스크의 상위 비트를 사용해 별도 전체 크기 방문 버퍼를 만들지 않는다.
    const queue = new Uint32Array(count);
    let head = 0, tail = 0;
    const visit = (index: number) => {
      const flag = mask[index] ?? 0;
      if (flag & 128) return;
      const offset = index * 4;
      const matches = data[offset + 3] === 0 || Math.max(
        Math.abs((data[offset] ?? 0) - color[0]),
        Math.abs((data[offset + 1] ?? 0) - color[1]),
        Math.abs((data[offset + 2] ?? 0) - color[2]),
      ) <= tolerance;
      if (!matches) return;
      mask[index] = flag | 128;
      queue[tail++] = index;
    };
    for (let x = 0; x < width; x += 1) { visit(x); visit((height - 1) * width + x); }
    for (let y = 1; y + 1 < height; y += 1) { visit(y * width); visit(y * width + width - 1); }
    while (head < tail) {
      const index = queue[head++];
      if (index === undefined) throw new Error("studio-shading-region-queue");
      const x = index % width;
      if (x > 0) visit(index - 1);
      if (x + 1 < width) visit(index + 1);
      if (index >= width) visit(index - width);
      if (index + width < count) visit(index + width);
    }
  }
  for (let index = 0; index < count; index += 1) mask[index] = mask[index] === 1 ? 255 : 0;
  return { width, height, data: mask };
}
