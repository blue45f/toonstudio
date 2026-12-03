/**
 * 필터 갤러리 · 반복(`map.repeat`) — 그림 내용(알파가 있는 픽셀의 경계 상자)을 타일로 삼아 그림 전체에 무늬처럼 되풀이한다.
 *
 * Photopea 튜토리얼 "Add Watermark to Photo"(https://www.photopea.com/tuts/add-watermark-to-photo/ — Filter › Other › Repeat 로
 * 워터마크를 그림 전체에 무늬처럼 되풀이하고, Scale·Row Shift·Spacing·Angle 등을 고른다)의 공개 설명을 기능 설명으로 삼아 새로
 * 구현했다. 아래 식과 값 범위·기본값은 여기서 정했다.
 *   - 타일은 알파가 0 보다 큰 픽셀의 경계 상자다(불투명 그림이면 그림 전체). 크기(%)만큼 줄이거나 키우고, 첫 타일은 원래 내용의
 *     가운데에 놓는다. 크기 100%·간격 0·각도 0 이면 불투명 그림은 그대로다.
 *   - 가로·세로 간격(px)만큼 타일 사이를 비우고(틈은 투명), 줄 밀기(%)는 한 줄 내려갈 때마다 가로 주기의 그 비율만큼 밀어 벽돌처럼
 *     엇갈리게 한다. 각도는 무늬 전체(타일 속 그림 포함)를 원래 내용의 가운데를 축으로 돌리고, 양수는 화면에서 시계 반대 방향이다.
 *   - 타일 가장자리는 픽셀이 타일에 덮인 몫(가로·세로 구간 겹침의 곱)을 알파에 곱해 계단 없이 그린다. 간격이 0 이면 덮인 몫이 늘
 *     1 이라 이음매가 없다.
 *   - 크기가 100% 보다 작으면 타일을 먼저 정수 배로 상자 평균(알파 곱)해 줄여 두고 쌍선형으로 샘플해 잔무늬가 깨지지 않게 한다.
 *   - 무작위성은 없다. 간격은 px 이라 context.scale(문서 대비 그림 배율)을 곱한다.
 *
 * cost 는 2026-12-03 실측이다(문서 3절 방법, 512² 사진형 그림 × 1.15). 기본값과 무거운 값(크기 5%·200%, 각도 45°, 크기 100%·
 * 간격 0, 크기 20%·간격 0·각도 30°) 중 가장 큰 값(크기 200%)을 쓴다.
 */
import { sampleBilinearPremultiplied } from "./studio-filter-gallery-kernel-utils";
import { paramSlider, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const DEGREES = Math.PI / 180;

const REPEAT_SCALE = paramSlider("scale", "크기", 5, 200, 50, "%");
const REPEAT_ROW_SHIFT = paramSlider("rowShift", "줄 밀기", 0, 100, 50, "%");
const REPEAT_SPACING_X = paramSlider("spacingX", "가로 간격", 0, 1000, 24, "px");
const REPEAT_SPACING_Y = paramSlider("spacingY", "세로 간격", 0, 1000, 24, "px");
const REPEAT_ANGLE = paramSlider("angle", "각도", -180, 180, 0, "°");

/** 픽셀 경계 상자(끝은 제외). */
interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 알파가 0 보다 큰 픽셀의 경계 상자. 내용이 없으면 null. */
function contentBounds(image: StudioFilterGalleryImage): Bounds | null {
  const { width, height, data } = image;
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (data[row + x * 4 + 3] === 0) continue;
      if (x < left) left = x;
      if (x >= right) right = x + 1;
      if (y < top) top = y;
      bottom = y + 1;
    }
  }
  return right > left ? { left, top, right, bottom } : null;
}

/**
 * 경계 상자 안 그림을 factor × factor 상자 평균(알파 곱)으로 줄인 타일. 끝에 모자란 칸은 있는 픽셀만 평균해 가장자리 알파가
 * 옅어지지 않는다. factor 1 이면 잘라 낸 사본이다.
 */
function shrinkTile(image: StudioFilterGalleryImage, bounds: Bounds, factor: number): StudioFilterGalleryImage {
  const { width, data } = image;
  const tileWidth = Math.ceil((bounds.right - bounds.left) / factor);
  const tileHeight = Math.ceil((bounds.bottom - bounds.top) / factor);
  const tile = new Uint8ClampedArray(tileWidth * tileHeight * 4);
  for (let ty = 0; ty < tileHeight; ty += 1) {
    const y0 = bounds.top + ty * factor, y1 = Math.min(bounds.bottom, y0 + factor);
    for (let tx = 0; tx < tileWidth; tx += 1) {
      const x0 = bounds.left + tx * factor, x1 = Math.min(bounds.right, x0 + factor);
      let red = 0, green = 0, blue = 0, alpha = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const offset = (y * width + x) * 4, weight = data[offset + 3]!;
          red += data[offset]! * weight;
          green += data[offset + 1]! * weight;
          blue += data[offset + 2]! * weight;
          alpha += weight;
        }
      }
      if (alpha <= 0) continue;
      const offset = (ty * tileWidth + tx) * 4;
      tile[offset] = red / alpha;
      tile[offset + 1] = green / alpha;
      tile[offset + 2] = blue / alpha;
      tile[offset + 3] = alpha / ((y1 - y0) * (x1 - x0));
    }
  }
  return { width: tileWidth, height: tileHeight, data: tile };
}

/** [0, x] 가 주기 period 로 되풀이되는 구간 [k·period, k·period + length) 들과 겹치는 길이. 음수 x 에도 차이가 맞게 이어진다. */
function coveredLength(x: number, period: number, length: number): number {
  const index = Math.floor(x / period);
  return index * length + Math.min(x - index * period, length);
}

/** 길이 1 인 구간 [center − 0.5, center + 0.5] 가 되풀이 구간들에 덮인 몫(0~1). */
function coveredShare(center: number, period: number, length: number): number {
  return coveredLength(center + 0.5, period, length) - coveredLength(center - 0.5, period, length);
}

const repeat: StudioFilterGalleryEffectDef = {
  id: "map.repeat",
  category: "map",
  label: "반복",
  description:
    "그림 내용을 타일로 삼아 그림 전체에 무늬처럼 되풀이해요. 크기·가로/세로 간격·줄 밀기로 배치를 정하고 각도로 무늬를 돌려, 로고나 서명을 워터마크 무늬로 깔 때 좋아요.",
  references: ["Photopea · 반복(Filter › Other › Repeat: 크기·줄 밀기·간격·각도)"],
  params: [REPEAT_SCALE, REPEAT_ROW_SHIFT, REPEAT_SPACING_X, REPEAT_SPACING_Y, REPEAT_ANGLE],
  cost: 2.6,
  apply(image, params, context) {
    const { width, height, data } = image;
    const bounds = contentBounds(image);
    if (!bounds) return;
    const documentScale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const scale = readSlider(params, REPEAT_SCALE) / 100;
    const shift = readSlider(params, REPEAT_ROW_SHIFT) / 100;
    const angle = readSlider(params, REPEAT_ANGLE) * DEGREES;
    const tileWidth = (bounds.right - bounds.left) * scale, tileHeight = (bounds.bottom - bounds.top) * scale;
    const periodX = tileWidth + readSlider(params, REPEAT_SPACING_X) * documentScale;
    const periodY = tileHeight + readSlider(params, REPEAT_SPACING_Y) * documentScale;
    const tile = shrinkTile(image, bounds, scale < 1 ? Math.max(1, Math.floor(1 / scale)) : 1);
    const toTexelX = tile.width / tileWidth, toTexelY = tile.height / tileHeight;
    const centerX = (bounds.left + bounds.right) / 2, centerY = (bounds.top + bounds.bottom) / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const sample = new Float32Array(4);
    for (let y = 0; y < height; y += 1) {
      const dy = y + 0.5 - centerY;
      for (let x = 0; x < width; x += 1) {
        const dx = x + 0.5 - centerX;
        const offset = (y * width + x) * 4;
        // 화면에서 시계 반대 방향으로 돈 무늬의 좌표(역회전). along 은 첫 줄 타일의 위 끝에서 잰 세로 자리다.
        const along = dx * sin + dy * cos + tileHeight / 2;
        const verticalShare = coveredShare(along, periodY, tileHeight);
        if (verticalShare <= 0) {
          data.fill(0, offset, offset + 4);
          continue;
        }
        let row = Math.floor(along / periodY);
        let v = along - row * periodY;
        if (v > tileHeight) {
          // 픽셀 가운데가 줄 사이 틈에 있으면 덮는 쪽(가까운 줄)의 끝을 샘플한다.
          if (v - tileHeight > periodY - v) {
            row += 1;
            v = 0;
          } else {
            v = tileHeight;
          }
        }
        const across = dx * cos - dy * sin + tileWidth / 2 - row * shift * periodX;
        const share = verticalShare * coveredShare(across, periodX, tileWidth);
        if (share <= 0) {
          data.fill(0, offset, offset + 4);
          continue;
        }
        let u = across - Math.floor(across / periodX) * periodX;
        if (u > tileWidth) u = u - tileWidth > periodX - u ? 0 : tileWidth;
        sampleBilinearPremultiplied(
          tile.data, tile.width, tile.height, Math.max(0, u) * toTexelX - 0.5, Math.max(0, v) * toTexelY - 0.5, sample,
        );
        data[offset] = sample[0]!;
        data[offset + 1] = sample[1]!;
        data[offset + 2] = sample[2]!;
        data[offset + 3] = sample[3]! * Math.min(1, share);
      }
    }
  },
};

/** 반복(분류 map). 등록부가 매핑 효과 뒤, 노멀 맵 앞에 둔다. */
export const STUDIO_FILTER_GALLERY_REPEAT_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [repeat];
