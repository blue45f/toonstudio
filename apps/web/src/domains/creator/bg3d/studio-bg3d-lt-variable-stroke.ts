import { studioBg3dLtStrokeCoverage } from "./studio-bg3d-lt-line-stroke";

/**
 * 중심선 표본별 폭을 칠한다. 영상 전체의 평균 폭을 쓰지 않으며, 입력·출력 타일 밖을 참조하지 않는다.
 * 최대 내부 폭 1024px는 4096px 출력 / 최소 기준 높이 64px × 최대 설정 8px의 안쪽 윤곽을 포함한다.
 */
export function strokeStudioBg3dLtVariableResponse(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  widthAt: (index: number) => number,
  midpoints = true,
): Uint8ClampedArray {
  if (source.length !== width * height) throw new RangeError("가변 선 입력의 크기가 맞지 않아요.");
  const result = new Uint8ClampedArray(source.length);
  const paint = (cx: number, cy: number, value: number, lineWidth: number): void => {
    if (!Number.isFinite(lineWidth) || lineWidth <= 0 || lineWidth > 1024) throw new RangeError("가변 선 폭이 범위를 벗어났어요.");
    const radius = Math.max(1, lineWidth) / 2 + 0.5;
    const fullRadius = Math.max(0, radius - 1);
    const top = Math.max(0, Math.ceil(cy - radius));
    const bottom = Math.min(height - 1, Math.floor(cy + radius));
    for (let y = top; y <= bottom; y += 1) {
      const dy = y - cy;
      const extent = Math.sqrt(Math.max(0, radius * radius - dy * dy));
      const solid = Math.sqrt(Math.max(0, fullRadius * fullRadius - dy * dy));
      const left = Math.max(0, Math.ceil(cx - extent));
      const right = Math.min(width - 1, Math.floor(cx + extent));
      for (let x = left; x <= right; x += 1) {
        const dx = Math.abs(x - cx);
        const coverage = lineWidth >= 1 && Math.abs(dy) <= fullRadius && dx <= solid
          ? 1 : studioBg3dLtStrokeCoverage(Math.hypot(dx, dy), lineWidth);
        const candidate = (value * Math.round(coverage * 256) + 128) >> 8;
        const index = y * width + x;
        if (candidate > (result[index] ?? 0)) result[index] = candidate;
      }
    }
  };
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const index = y * width + x;
    const value = source[index] ?? 0;
    if (!value) continue;
    const lineWidth = widthAt(index);
    paint(x, y, value, lineWidth);
    if (!midpoints || y + 1 >= height) continue;
    for (const dx of [-1, 1]) {
      if (x + dx < 0 || x + dx >= width) continue;
      const neighborIndex = index + width + dx;
      const neighbor = source[neighborIndex] ?? 0;
      if (neighbor) paint(x + dx / 2, y + 0.5, (value + neighbor) >> 1,
        (lineWidth + widthAt(neighborIndex)) / 2);
    }
  }
  return result;
}
