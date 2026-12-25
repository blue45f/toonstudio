/**
 * Studio Lift 3D — 시차 카드 깊이 틈 집계 및 정점 정규화·접지 보조 모듈.
 *
 * `studio-lift3d-mesh.ts`에서 분리된 순수 커널 모듈로, 로드된 WASM64/WASM32 SIMD128 커널이
 * 준비돼 있으면 우선 호출하고 미로딩·미지원·오류 입력 시 동일한 JS 기준 경로로 자동 폴백한다.
 */

import {
  tryWasmCountLift3dCardDepthGaps,
  tryWasmNormalizeLift3dPositions,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-bvh-lt-ops";

import type { StudioLift3dVec3 } from "./studio-lift3d-contract";

/**
 * 틈을 경고로 올릴 최소 비율.
 *
 * 카드 경계 중 **틈으로 벌어진 경계**의 비율이다. **실제로 예산 안에 들어오는 설정**에서 쟀다 —
 * 배경 프리셋의 기본 해상도 224 는 잔결이 고운 원화에서 6층부터 예산 초과로 아예 실패하므로,
 * 그 구간 수치로 임계를 잡으면 만들어질 수 없는 설정에 맞춘 값이 된다.
 *
 * | 잔결 있는 숲 | 4층 | 6층 | 8층 | 12층 | 16층 | 24층 |
 * | --- | --- | --- | --- | --- | --- | --- |
 * | 해상도 64 | 0% | 3.1% | 15.5% | 44.3% | 60.7% | 73.5% |
 * | 해상도 96 | 0% | 0.3% | 5.4% | 28.1% | 47.4% | 65.9% |
 * | 해상도 128 | 0% | 0% | 0.1% | 15.7% | 35.0% | 57.6% |
 * | 해상도 160 | 0% | 0% | 0.0% | 4.8% | 22.2% | 49.0% |
 *
 * 매끄러운 배경은 어느 칸에서도 0% 이고, 화면을 세로로 가르는 절벽은 6층에서 91~96% 다. 즉 이
 * 값은 원화의 성질이 아니라 **층수·해상도가 원화의 깊이 잔결과 맞는지**를 잰다. 0.3% 아래는
 * 경계 몇 줄이라 눈에 띄지 않고, 몇 %대부터 카메라를 돌릴 때 실제로 갈라져 보인다. 1% 는 그
 * 사이다.
 */
export const STUDIO_LIFT3D_DEPTH_GAP_WARNING_RATIO = 0.01;

/**
 * 옆으로 맞닿았는데 z 에서 **두 층 이상** 떨어진 카드 경계를 센다.
 *
 * 카드는 이웃 카드와의 중점까지 뻗으므로 **순번이 이웃한** 카드끼리는 z 에서 맞닿는다. 그런데
 * 맞닿음은 순번으로 성립하고 갈라짐은 **위치**로 생긴다 — 옆으로 맞닿은 두 사각형이 0번과 5번
 * 카드에 속하면, 그 경계에서 1~4번 카드가 차지하는 z 구간은 아무도 채우지 않는다.
 *
 * 빈 밴드가 이미 버려진 뒤의 **순번**으로 세야 한다. 분모는 인접 사각형 전부가 아니라
 * **카드가 갈리는 경계**(`crossings`)다.
 */
export function countStudioLift3dCardDepthGaps(
  cards: readonly Uint8Array[],
  width: number,
  height: number,
): { readonly crossings: number; readonly gaps: number; readonly maxGap: number } {
  if (width < 1 || height < 1) return { crossings: 0, gaps: 0, maxGap: 0 };
  const wasmResult = tryWasmCountLift3dCardDepthGaps(cards, width, height);
  if (wasmResult) return wasmResult;

  const owner = new Int32Array(width * height).fill(-1);
  for (let index = 0; index < cards.length; index += 1) {
    const present = cards[index]!;
    for (let face = 0; face < present.length; face += 1) {
      if (present[face] === 1) owner[face] = index;
    }
  }
  let crossings = 0;
  let gaps = 0;
  let maxGap = 0;
  const visit = (here: number, there: number): void => {
    if (there < 0 || here === there) return;
    crossings += 1;
    const distance = Math.abs(here - there);
    if (distance < 2) return;
    gaps += 1;
    if (distance > maxGap) maxGap = distance;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const here = owner[y * width + x]!;
      if (here < 0) continue;
      // 오른쪽·아래만 본다. 네 방향을 다 보면 같은 경계를 두 번 센다.
      if (x + 1 < width) visit(here, owner[y * width + x + 1]!);
      if (y + 1 < height) visit(here, owner[(y + 1) * width + x]!);
    }
  }
  return { crossings, gaps, maxGap };
}

/**
 * 모델을 요청한 키에 맞춰 균일 스케일하고, XZ 중심·바닥(y=0) 기준으로 옮긴다.
 * bg3d 씬은 지면 위에 놓인 모델을 전제하므로 여기서 접지시켜 두면 배치가 곧바로 맞는다.
 */
export function normalizeStudioLift3dPositions(
  positions: readonly StudioLift3dVec3[],
  targetHeight: number,
): {
  readonly positions: readonly StudioLift3dVec3[];
  readonly bounds: { readonly min: StudioLift3dVec3; readonly max: StudioLift3dVec3 };
} {
  const wasmResult = tryWasmNormalizeLift3dPositions(positions, targetHeight);
  if (wasmResult) {
    const flat = wasmResult.positions;
    const count = positions.length;
    const moved = new Array<StudioLift3dVec3>(count);
    for (let i = 0; i < count; i += 1) {
      const o = i * 3;
      moved[i] = { x: flat[o]!, y: flat[o + 1]!, z: flat[o + 2]! };
    }
    return { positions: moved, bounds: wasmResult.bounds };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const position of positions) {
    if (position.x < minX) minX = position.x;
    if (position.y < minY) minY = position.y;
    if (position.z < minZ) minZ = position.z;
    if (position.x > maxX) maxX = position.x;
    if (position.y > maxY) maxY = position.y;
    if (position.z > maxZ) maxZ = position.z;
  }
  const extentY = maxY - minY;
  const scale = extentY > 1e-9 ? targetHeight / extentY : 1;
  const offsetX = (minX + maxX) / 2;
  const offsetZ = (minZ + maxZ) / 2;
  const moved = positions.map((position) => ({
    x: (position.x - offsetX) * scale,
    y: (position.y - minY) * scale,
    z: (position.z - offsetZ) * scale,
  }));
  return {
    positions: moved,
    bounds: {
      min: { x: (minX - offsetX) * scale, y: 0, z: (minZ - offsetZ) * scale },
      max: { x: (maxX - offsetX) * scale, y: extentY * scale, z: (maxZ - offsetZ) * scale },
    },
  };
}
