/**
 * 필터 갤러리 · 픽셀화 · 결정화(Crystallize).
 *
 * CLIP STUDIO PAINT 사용 설명서 "Crystallize"(필터 ▸ 효과, https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)
 * 의 기능 설명만 보고 새로 구현했다. 설명서는 결정·보석 같은 무작위 모자이크를 만들고 세 값을 고른다고 적는다: 칸 크기(클수록 색
 * 덩어리가 커짐), 무작위도(칸 모양이 얼마나 제멋대로인지, 0 이면 완전한 격자), 타일링(켜면 결정 무늬의 가장자리를 맞춰 텍스처로
 * 이음매 없이 반복할 수 있음). 범위·기본값은 밝히지 않아 여기서 정했다.
 *   - 씨앗점: 한 변이 칸 크기인 정사각 격자의 칸마다 하나. 칸 중심에서 가로·세로로 각각 무작위도 × 칸 한 변(±절반) 안쪽으로
 *     흔든다(문맥 시드 해시). 무작위도 0 이면 씨앗이 모두 칸 중심이라 영역이 격자 칸 그대로다.
 *   - 영역: 픽셀 중심에서 가장 가까운(유클리드) 씨앗의 영역(보로노이). 씨앗이 자기 칸을 벗어나지 않으므로 픽셀이 든 칸의 5×5
 *     이웃만 보면 가장 가까운 씨앗이 빠지지 않는다(세 칸 밖의 씨앗은 두 칸 넘게 떨어져 자기 칸 씨앗(대각선 이내)보다 멀다).
 *     거리가 같으면 먼저 본 씨앗(위·왼쪽 이웃)이 이긴다.
 *   - 색: 영역이 덮는 픽셀의 알파 가중 평균색과 평균 알파(격자 모자이크와 같다, 투명 픽셀의 숨은 RGB 는 섞이지 않는다).
 *   - 타일링 끔: 그림 중심을 칸 중심에 둔 격자(사각형 모자이크와 같은 위치)에, 그림 밖 두 줄 칸의 씨앗까지 넣어 그림을 무한한
 *     결정 무늬의 한 창처럼 자른다.
 *   - 타일링 켬: 열·행 수를 그림 너비·높이 ÷ 칸 크기의 반올림(최소 1)으로 정해 칸이 그림을 정확히 나누게 하고, 이웃 칸을 그림
 *     크기 주기로 감아 찾는다. 오른쪽(아래) 가장자리 픽셀은 왼쪽(위) 칸 씨앗을 한 주기 옮긴 자리와도 거리를 재고, 평균색도
 *     양쪽 가장자리 픽셀을 함께 모은다. 그래서 결과를 가로·세로로 이어 붙이면 이음매가 없다. 칸 수가 정수라 큰 칸에서는 이웃한
 *     칸 크기 여러 개가 같은 칸 수를 내 결과가 같다(그림이 192px 이면 129~256px 이 모두 한 칸).
 * 칸 크기는 문서 px 이라 context.scale 을 곱해 이미지 px 로 쓴다(명세 최솟값 아래로는 줄이지 않는다).
 *
 * cost 는 2026-11-30 실측이다(기능 문서 §3 방식, 512² 사진형 그림): 픽셀마다 이웃 씨앗 25개와 거리를 재므로 칸 크기와 거의
 * 무관하다.
 */
import { hash2 } from "./studio-filter-gallery-kernel-utils";
import { paramSlider, paramToggle, readSlider, readToggle } from "./studio-filter-gallery-param-specs";

import type {
  StudioFilterGalleryContext,
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const CELL = paramSlider("cellSize", "칸 크기", 2, 256, 20, "px");
const RANDOMNESS = paramSlider("randomness", "무작위도", 0, 100, 75, "%");
const TILING = paramToggle("tiling", "타일링", false);

/** 문맥 시드에 더하는 소금(같은 시드를 쓰는 다른 갤러리 효과와 씨앗 배치가 겹치지 않게). */
const SEED_SALT = 0x6c7a;
/** 픽셀이 든 칸에서 양쪽으로 볼 이웃 칸 수(5×5). */
const REACH = 2;
const SPAN = 2 * REACH + 1;

/**
 * 한 축의 씨앗 격자. 칸 c 는 좌표 [origin + c·cell, origin + (c+1)·cell) 를 맡고, 배열 칸 번호는 c - first 다.
 * 감을 때(타일링)는 first 0·count 가 주기 칸 수이고, 감지 않을 때는 그림 밖 REACH 줄까지 포함한다.
 */
interface Axis {
  readonly cell: number;
  readonly origin: number;
  readonly first: number;
  readonly count: number;
  readonly wrap: boolean;
  /** 감을 때 한 주기 길이(그림 너비·높이). */
  readonly period: number;
}

function axis(length: number, size: number, tiling: boolean): Axis {
  if (tiling) {
    const count = Math.max(1, Math.round(length / size));
    return { cell: length / count, origin: 0, first: 0, count, wrap: true, period: length };
  }
  // 그림 중심이 칸 중심: 칸 0 은 [중심 - size/2, 중심 + size/2) 다. 픽셀 중심 0.5 … length - 0.5 가 드는 칸에 양쪽 REACH 줄을 더한다.
  const origin = length / 2 - size / 2;
  const low = Math.floor((0.5 - origin) / size), high = Math.floor((length - 0.5 - origin) / size);
  return { cell: size, origin, first: low - REACH, count: high - low + 1 + 2 * REACH, wrap: false, period: length };
}

/**
 * 한 축에서 픽셀이 들 수 있는 칸(home)마다 이웃 home - REACH … home + REACH 의 배열 칸 번호(index)와, 감을 때 그 이웃 자리까지
 * 씨앗을 옮기는 거리(shift)를 SPAN 개씩 미리 적은 표. 감지 않으면 이웃이 늘 배열 안에 있고(그림 밖 REACH 줄 포함) 옮길 거리는
 * 0 이다. 픽셀 고리에서는 표만 읽어 나머지 연산이 없다.
 */
interface NeighbourTable {
  readonly firstHome: number;
  readonly index: Int32Array;
  readonly shift: Float64Array;
}

function neighbourTable(grid: Axis): NeighbourTable {
  const firstHome = grid.wrap ? 0 : grid.first + REACH, homes = grid.wrap ? grid.count : grid.count - 2 * REACH;
  const index = new Int32Array(homes * SPAN), shift = new Float64Array(homes * SPAN);
  for (let home = 0, at = 0; home < homes; home += 1) {
    for (let k = 0; k < SPAN; k += 1, at += 1) {
      const c = firstHome + home - REACH + k;
      if (grid.wrap) {
        const base = ((c % grid.count) + grid.count) % grid.count;
        index[at] = base;
        shift[at] = ((c - base) / grid.count) * grid.period;
      } else {
        index[at] = c - grid.first;
      }
    }
  }
  return { firstHome, index, shift };
}

/** 결정화: 씨앗 배치 → 픽셀마다 가장 가까운 씨앗 → 영역 평균 → 칠하기. */
function crystallize(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const size = Math.max(CELL.min, readSlider(params, CELL) * scale);
  const randomness = readSlider(params, RANDOMNESS) / 100, tiling = readToggle(params, TILING);
  const seed = ((context.seed | 0) + SEED_SALT) | 0;
  const gridX = axis(width, size, tiling), gridY = axis(height, size, tiling);
  const columns = gridX.count, rows = gridY.count, cells = columns * rows;

  // 1) 씨앗: 칸 (c, r) 의 중심에서 칸 한 변 × 무작위도 × [-0.5, 0.5) 만큼 옮긴다. 해시는 감기 전 칸 번호로 뽑는다(감는 격자는
  //    칸 번호가 곧 주기 안 번호라 가장자리를 넘어 찾아도 같은 씨앗이다).
  const seedX = new Float64Array(cells), seedY = new Float64Array(cells);
  for (let row = 0; row < rows; row += 1) {
    const r = row + gridY.first;
    for (let column = 0; column < columns; column += 1) {
      const c = column + gridX.first, at = row * columns + column;
      seedX[at] = gridX.origin + (c + 0.5 + randomness * (hash2(c, r, seed) - 0.5)) * gridX.cell;
      seedY[at] = gridY.origin + (r + 0.5 + randomness * (hash2(c, r, seed + 1) - 0.5)) * gridY.cell;
    }
  }

  // 2) 픽셀마다 가장 가까운 씨앗의 칸 번호, 3) 칸마다 알파를 곱한 색·알파 합과 픽셀 수. 이웃 칸 번호·감은 거리는 축마다 미리
  //    만든 표에서 읽고, 씨앗을 옮긴 뒤의 픽셀 y 만 픽셀 줄마다 구한다.
  //    가운데 3×3 을 위·왼쪽부터 먼저 보고, 바깥 줄(두 칸 옆)은 그 칸까지의 최소 거리(픽셀에서 자기 칸 가장자리 + 한 칸)가 지금까지
  //    가장 가까운 씨앗보다 가까울 때만 본다. 씨앗이 자기 칸을 벗어나지 않으므로 결과는 25칸을 다 본 것과 같다. 거리가 같으면 먼저
  //    본 씨앗이 이긴다.
  const owner = new Int32Array(width * height);
  const sums = new Float64Array(cells * 4), pixels = new Uint32Array(cells);
  const { index: indexX, shift: shiftX, firstHome: firstHomeX } = neighbourTable(gridX);
  const { index: indexY, shift: shiftY, firstHome: firstHomeY } = neighbourTable(gridY);
  const originX = gridX.origin, cellWidth = gridX.cell, originY = gridY.origin, cellHeight = gridY.cell;
  const rowY = new Float64Array(SPAN), rowStart = new Int32Array(SPAN);
  for (let y = 0, index = 0; y < height; y += 1) {
    const py = y + 0.5, homeRow = Math.floor((py - originY) / cellHeight), rowBase = (homeRow - firstHomeY) * SPAN;
    for (let k = 0; k < SPAN; k += 1) {
      rowY[k] = py - shiftY[rowBase + k]!;
      rowStart[k] = indexY[rowBase + k]! * columns;
    }
    const above = py - (originY + homeRow * cellHeight);
    const rowRing = Math.min(above, cellHeight - above) + cellHeight;
    for (let x = 0; x < width; x += 1, index += 1) {
      const px = x + 0.5, homeColumn = Math.floor((px - originX) / cellWidth), columnBase = (homeColumn - firstHomeX) * SPAN;
      let best = Infinity, bestCell = 0;
      for (let k = REACH - 1; k <= REACH + 1; k += 1) {
        const start = rowStart[k]!, sy = rowY[k]!;
        for (let m = columnBase + REACH - 1; m <= columnBase + REACH + 1; m += 1) {
          const at = start + indexX[m]!;
          const dx = px - shiftX[m]! - seedX[at]!, dy = sy - seedY[at]!;
          const distance = dx * dx + dy * dy;
          if (distance < best) {
            best = distance;
            bestCell = at;
          }
        }
      }
      const left = px - (originX + homeColumn * cellWidth);
      const ring = Math.min(rowRing, Math.min(left, cellWidth - left) + cellWidth);
      if (best > ring * ring) {
        for (let k = 0; k < SPAN; k += 1) {
          const start = rowStart[k]!, sy = rowY[k]!, edge = k === 0 || k === SPAN - 1;
          for (let m = 0; m < SPAN; m += 1) {
            if (!edge && m !== 0 && m !== SPAN - 1) continue;
            const at = start + indexX[columnBase + m]!;
            const dx = px - shiftX[columnBase + m]! - seedX[at]!, dy = sy - seedY[at]!;
            const distance = dx * dx + dy * dy;
            if (distance < best) {
              best = distance;
              bestCell = at;
            }
          }
        }
      }
      owner[index] = bestCell;
      const offset = index * 4, alpha = data[offset + 3]!, at = bestCell * 4;
      sums[at] += data[offset]! * alpha;
      sums[at + 1] += data[offset + 1]! * alpha;
      sums[at + 2] += data[offset + 2]! * alpha;
      sums[at + 3] += alpha;
      pixels[bestCell] += 1;
    }
  }
  for (let cell = 0, at = 0; cell < cells; cell += 1, at += 4) {
    const alphaSum = sums[at + 3]!;
    if (alphaSum > 0) {
      sums[at] /= alphaSum; sums[at + 1] /= alphaSum; sums[at + 2] /= alphaSum;
    }
    sums[at + 3] = pixels[cell]! > 0 ? alphaSum / pixels[cell]! : 0;
  }

  // 4) 칠하기.
  for (let index = 0, offset = 0; index < owner.length; index += 1, offset += 4) {
    const at = owner[index]! * 4;
    data[offset] = sums[at]!; data[offset + 1] = sums[at + 1]!; data[offset + 2] = sums[at + 2]!; data[offset + 3] = sums[at + 3]!;
  }
}

const crystallizeEffect: StudioFilterGalleryEffectDef = {
  id: "pixelate.crystallize",
  category: "pixelate",
  label: "결정화",
  description: "흩뿌린 씨앗점마다 가장 가까운 영역을 그 영역의 알파 가중 평균색으로 칠해 결정·보석 같은 무작위 모자이크를 만듭니다. 무작위도 0 이면 완전한 격자, 타일링을 켜면 가장자리가 이어져 이음매 없이 반복되는 텍스처가 됩니다.",
  references: [
    "CLIP STUDIO PAINT · 결정화(Crystallize: 칸 크기·무작위도·타일링)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [CELL, RANDOMNESS, TILING],
  cost: 1.5,
  apply: crystallize,
};

export const STUDIO_FILTER_GALLERY_CRYSTALLIZE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [crystallizeEffect];
