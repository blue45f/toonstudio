import type { StudioOilRibbonPaintInput, StudioOilRibbonPath } from "../brush/studio-oil-ribbon-carrier-types";
import type { StudioOilAffineTransform, StudioOilDeviceRect } from "../brush/studio-oil-readback-plan";

const cachedBounds = new WeakMap<StudioOilRibbonPath, readonly [number, number, number, number]>();

function runBounds(run: StudioOilRibbonPath): readonly [number, number, number, number] {
  const cached = cachedBounds.get(run);
  if (cached) return cached;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i + 1 < run.points.length; i += 2) {
    const x = run.points[i]!, y = run.points[i + 1]!;
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  const bounds = [left, top, right, bottom] as const;
  cachedBounds.set(run, bounds);
  return bounds;
}

/** 혼색에 쓴 사각형과 강모·임파스토 선의 보수적인 출력 범위를 합친다. */
export function studioLiveOilOutputBounds(
  input: StudioOilRibbonPaintInput,
  wet: StudioOilDeviceRect,
  { a, b, c, d, e, f }: StudioOilAffineTransform,
): StudioOilDeviceRect | null {
  if (b !== 0 || c !== 0 || a === 0 || d === 0 || ![a, d, e, f].every(Number.isFinite)) return null;
  if (!input.carrier.body || input.includeBristleOverlay === false) return wet;
  let left = wet.x, top = wet.y, right = wet.x + wet.width, bottom = wet.y + wet.height;
  for (const lanes of [input.carrier.bristleLanes, input.carrier.impastoReliefLanes ?? []]) {
    for (const lane of lanes) {
      const radius = Math.max(0.12, lane.lineWidth) / 2;
      if (!Number.isFinite(radius)) return null;
      // 둥근 stroke 끝과 이음새의 반지름에 기기 픽셀 단위 안티앨리어싱 여유를 더한다.
      const padX = Math.abs(a) * radius + 3, padY = Math.abs(d) * radius + 3;
      for (const run of lane.runs) {
        if (run.points.length < 4) continue;
        const [x0, y0, x1, y1] = runBounds(run);
        if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
        left = Math.min(left, Math.floor(Math.min(a * x0, a * x1) + e - padX));
        top = Math.min(top, Math.floor(Math.min(d * y0, d * y1) + f - padY));
        right = Math.max(right, Math.ceil(Math.max(a * x0, a * x1) + e + padX));
        bottom = Math.max(bottom, Math.ceil(Math.max(d * y0, d * y1) + f + padY));
      }
    }
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function intersectStudioLiveOilOutput(tile: StudioOilDeviceRect, bounds: StudioOilDeviceRect): StudioOilDeviceRect {
  const x = Math.max(tile.x, bounds.x), y = Math.max(tile.y, bounds.y);
  return { x, y, width: Math.min(tile.x + tile.width, bounds.x + bounds.width) - x,
    height: Math.min(tile.y + tile.height, bounds.y + bounds.height) - y };
}
