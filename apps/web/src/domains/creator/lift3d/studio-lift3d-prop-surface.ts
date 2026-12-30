/**
 * 소품의 계단식 대각선과 뒷면 색을 정한다.
 * 원화 한 장에 없는 무늬는 추측하지 않고, 실제로 칠해진 대표 색을 뒷면에 쓴다.
 */
import { faceDegree, type Lift3dFaceGrid } from "./studio-lift3d-face-grid";
import type { StudioLift3dSourceImage, StudioLift3dUv } from "./studio-lift3d-contract";
import type { StudioLift3dMask, StudioLift3dMaskBounds, StudioLift3dSampleGrid } from "./studio-lift3d-mask";

/**
 * 계단에서는 한 사각형만 있는 볼록 꼭짓점과 세 사각형에 둘러싸인 오목 꼭짓점이 번갈아 온다.
 * 직선, 직각 모서리와 가는 띠의 끝은 고정한다. 한 번만 원래 격자를 읽어 순서 의존성을 없앤다.
 */
export function propRimOffset(
  grid: Lift3dFaceGrid,
  bounds: StudioLift3dMaskBounds,
  x: number,
  y: number,
  degree: number,
): readonly [number, number] | null {
  if (degree !== 1 && degree !== 3) return null;
  const occupied = (i: number, j: number) =>
    i >= 0 && i < grid.width && j >= 0 && j < grid.height && grid.present[j * grid.width + i] === 1;
  const nw = occupied(x - 1, y - 1);
  const dx = nw !== occupied(x - 1, y) ? -1 : 1;
  const dy = nw !== occupied(x, y - 1) ? -1 : 1;
  const adjacent = 4 - degree;
  if (faceDegree(grid, x + dx, y) !== adjacent && faceDegree(grid, x, y + dy) !== adjacent) return null;
  // 두 이웃이 모두 움직여도 투영 삼각형의 방향이 뒤집히지 않도록 1/4칸 미만으로 제한한다.
  return [
    x === bounds.minX || x === bounds.maxX ? 0 : dx * 0.22,
    y === bounds.minY || y === bounds.maxY ? 0 : dy * 0.22,
  ];
}

function pigment(grid: StudioLift3dSampleGrid, index: number): number {
  const channel = (offset: number) => Math.min(15, Math.floor((grid.color[index * 3 + offset] ?? 0) * 16));
  return (channel(0) << 8) | (channel(1) << 4) | channel(2);
}

/** 안쪽을 우선해 지배색을 찾고, 그 색과 가까운 원화의 한 픽셀 중심을 선택한다. */
export function propBackUv(
  mask: StudioLift3dMask,
  grid: StudioLift3dSampleGrid,
  source: StudioLift3dSourceImage,
): StudioLift3dUv {
  const { width, height, cells } = mask;
  const bins = new Float64Array(4096);
  const interior = (i: number) => i % width > 0 && i % width < width - 1
    && cells[i - 1] && cells[i + 1] && cells[i - width] && cells[i + width];
  for (let i = 0; i < cells.length; i += 1) {
    if (!cells[i]) continue;
    const key = pigment(grid, i);
    bins[key] = (bins[key] ?? 0) + (grid.alpha[i] ?? 0) * (interior(i) ? 3 : 1);
  }
  let winner = 0;
  for (let i = 1; i < bins.length; i += 1) {
    if ((bins[i] ?? 0) > (bins[winner] ?? 0)) winner = i;
  }
  let center = 0;
  let best = -Infinity;
  for (let i = 0; i < cells.length; i += 1) {
    if (!cells[i] || pigment(grid, i) !== winner) continue;
    const x = (i % width + 0.5) / width - 0.5;
    const y = (Math.floor(i / width) + 0.5) / height - 0.5;
    const score = (grid.alpha[i] ?? 0) * 4 + (interior(i) ? 1 : 0) - x * x - y * y;
    if (score > best) {
      center = i;
      best = score;
    }
  }
  const gx = center % width;
  const gy = Math.floor(center / width);
  const x0 = Math.floor(gx * source.width / width);
  const x1 = Math.floor((gx + 1) * source.width / width);
  const y0 = Math.floor(gy * source.height / height);
  const y1 = Math.floor((gy + 1) * source.height / height);
  let bestColor = Infinity;
  let bestAlpha = -1;
  let chosenX = x0;
  let chosenY = y0;
  // 한 셀에 해당하는 범위만 원화에서 다시 본다. 축소한 픽셀 중심이 투명 구멍일 수 있다.
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const p = (y * source.width + x) * 4;
      const alpha = source.pixels[p + 3] ?? 0;
      if (alpha < bestAlpha) continue;
      let delta = 0;
      for (let k = 0; k < 3; k += 1) {
        delta += ((source.pixels[p + k] ?? 0) / 255 - (grid.color[center * 3 + k] ?? 0)) ** 2;
      }
      if (alpha > bestAlpha || delta < bestColor) {
        bestColor = delta;
        bestAlpha = alpha;
        chosenX = x;
        chosenY = y;
      }
    }
  }
  return { u: (chosenX + 0.5) / source.width, v: (chosenY + 0.5) / source.height };
}
