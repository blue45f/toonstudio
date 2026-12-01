/**
 * 필터 갤러리 · 아이리스 흐림(`blur.iris`) — 타원 가운데는 또렷하고 윤곽으로 갈수록 흐려지며, 타원 밖은 흐림 값만큼 흐리다.
 *
 * Photopea 설명서 "Blur Gallery Filter"(https://www.photopea.com/learn/blur-gallery — Iris Blur: 그림 위에 타원을 그리면 타원 가운데
 * 흐림이 0 이고 윤곽 쪽으로 정한 값까지 서서히 커진다)의 공개 설명을 기능 설명으로 삼아 새로 구현했다. 캔버스 위 조절점 대신 중심·
 * 크기(짧은 변의 %)·기울기·선명한 안쪽·흐림을 슬라이더로 받는다.
 *   - 픽셀마다 기울인 타원 거리 e 를 재어 반경 = 흐림 × clamp((e − 안쪽) ÷ (1 − 안쪽), 0, 1) 로 정한다(선형으로 커짐).
 *   - 반경이 픽셀마다 달라 누적합 표(summed-area table)로 상자 평균을 픽셀당 상수 시간에 낸다. 상자 반폭은 반경 ÷ √3 이고
 *     (기존 `gaussianPlane` 과 같은 규약) 세 번 거듭해 가우시안에 가깝게 한다. 반폭의 소수 부분은 이웃한 두 정수 상자를 섞어
 *     반경이 이어서 바뀐다. 그림 밖은 넣지 않고 상자 안 실제 픽셀 수로 나눈다.
 *   - 투명한 픽셀의 숨은 색이 번지지 않도록 알파를 곱한 RGB·알파 평면을 흐린 뒤 나눈다. 채널을 하나씩 처리해 큰 그림에서도
 *     평면 몇 장만 쓴다. 무작위성은 없고, 흐림은 문서 px 이라 context.scale 을 곱한다.
 *
 * cost 10 은 2026-12-01 실측이다(문서 3절 방법, 512² 사진형 그림, 기본값 약 8.7단위 × 1.15). 흐림 값과 상관없이 흐리는 픽셀 수에
 * 비례하고(선명한 안쪽이 그림 대부분이면 약 0.6단위), 기본값보다 무거워지는 매개변수가 없어 실측 모델은 두지 않았다.
 */
import { paramSlider, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const IB_CENTER_X = paramSlider("centerX", "중심 X", 0, 100, 50, "%");
const IB_CENTER_Y = paramSlider("centerY", "중심 Y", 0, 100, 50, "%");
const IB_RADIUS_X = paramSlider("radiusX", "가로 크기", 1, 150, 35, "%");
const IB_RADIUS_Y = paramSlider("radiusY", "세로 크기", 1, 150, 25, "%");
const IB_ANGLE = paramSlider("angle", "기울기", -90, 90, 0, "°");
const IB_SHARP = paramSlider("sharp", "선명한 안쪽", 0, 95, 20, "%");
const IB_BLUR = paramSlider("blur", "흐림", 0, 100, 15, "px");

const BOX_PASSES = 3;

/** (width+1)×(height+1) 누적합 표. table[(y+1)·(w+1) + (x+1)] = 0..x, 0..y 의 합. */
function summedArea(plane: Float32Array, width: number, height: number, table: Float64Array): void {
  const stride = width + 1;
  table.fill(0, 0, stride);
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    const base = (y + 1) * stride;
    table[base] = 0;
    for (let x = 0; x < width; x += 1) {
      row += plane[y * width + x]!;
      table[base + x + 1] = table[base - stride + x + 1]! + row;
    }
  }
}

/** 반폭 half(정수)인 상자 평균(그림 안 픽셀만). */
function boxMean(table: Float64Array, width: number, height: number, x: number, y: number, half: number): number {
  const stride = width + 1;
  const x0 = Math.max(0, x - half), x1 = Math.min(width - 1, x + half);
  const y0 = Math.max(0, y - half), y1 = Math.min(height - 1, y + half);
  const sum = table[(y1 + 1) * stride + x1 + 1]! - table[y0 * stride + x1 + 1]! - table[(y1 + 1) * stride + x0]! + table[y0 * stride + x0]!;
  return sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
}

/** 픽셀마다 반폭이 다른 상자 흐림 한 번(소수 반폭은 두 정수 상자를 섞는다). */
function variableBoxBlur(
  plane: Float32Array, halfWidths: Float32Array, width: number, height: number, table: Float64Array, out: Float32Array,
): void {
  summedArea(plane, width, height, table);
  for (let y = 0, index = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, index += 1) {
      const half = halfWidths[index]!;
      if (half <= 0) {
        out[index] = plane[index]!;
        continue;
      }
      const lower = Math.floor(half), fraction = half - lower;
      const near = lower > 0 ? boxMean(table, width, height, x, y, lower) : plane[index]!;
      out[index] = fraction > 1e-6 ? near + (boxMean(table, width, height, x, y, lower + 1) - near) * fraction : near;
    }
  }
}

const irisBlur: StudioFilterGalleryEffectDef = {
  id: "blur.iris",
  category: "blur",
  label: "아이리스 흐림",
  description: "타원 가운데는 또렷하게 두고 윤곽으로 갈수록 흐려지게 해요. 타원 밖은 흐림 값만큼 흐려 초점이 맞은 듯 보여요.",
  references: ["Photopea · 흐림 갤러리 아이리스 흐림(Blur Gallery: Iris Blur)"],
  params: [IB_CENTER_X, IB_CENTER_Y, IB_RADIUS_X, IB_RADIUS_Y, IB_ANGLE, IB_SHARP, IB_BLUR],
  cost: 10,
  apply(image, params, context) {
    const { width, height, data } = image;
    const count = width * height;
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const blur = readSlider(params, IB_BLUR) * scale;
    if (count === 0 || blur <= 0) return;
    const side = Math.min(width, height);
    const cx = (readSlider(params, IB_CENTER_X) / 100) * width, cy = (readSlider(params, IB_CENTER_Y) / 100) * height;
    const rx = Math.max(0.5, (readSlider(params, IB_RADIUS_X) / 100) * side), ry = Math.max(0.5, (readSlider(params, IB_RADIUS_Y) / 100) * side);
    const radians = (readSlider(params, IB_ANGLE) * Math.PI) / 180, cos = Math.cos(radians), sin = Math.sin(radians);
    const sharp = readSlider(params, IB_SHARP) / 100;
    const halfWidths = new Float32Array(count);
    let anyBlur = false;
    for (let y = 0, index = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1, index += 1) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const u = (dx * cos + dy * sin) / rx, v = (-dx * sin + dy * cos) / ry;
        const t = Math.min(1, Math.max(0, (Math.hypot(u, v) - sharp) / (1 - sharp)));
        const half = (blur * t) / Math.sqrt(3);
        halfWidths[index] = half;
        if (half > 0) anyBlur = true;
      }
    }
    if (!anyBlur) return;

    const table = new Float64Array((width + 1) * (height + 1));
    const alpha = new Float32Array(count), plane = new Float32Array(count), scratch = new Float32Array(count);
    for (let index = 0; index < count; index += 1) alpha[index] = data[index * 4 + 3]!;
    const blurPlane = (target: Float32Array): void => {
      let source: Float32Array = target, out: Float32Array = scratch;
      for (let pass = 0; pass < BOX_PASSES; pass += 1) {
        variableBoxBlur(source, halfWidths, width, height, table, out);
        [source, out] = [out, source];
      }
      if (source !== target) target.set(source);
    };
    // 알파를 곱한 색 평면을 하나씩 흐려 결과 RGB 에 바로 쓰고, 마지막에 흐린 알파로 나눈다.
    const blurredAlpha = alpha.slice();
    blurPlane(blurredAlpha);
    for (let channel = 0; channel < 3; channel += 1) {
      for (let index = 0; index < count; index += 1) plane[index] = (data[index * 4 + channel]! * alpha[index]!) / 255;
      blurPlane(plane);
      for (let index = 0; index < count; index += 1) {
        const a = blurredAlpha[index]!;
        if (a > 1e-3) data[index * 4 + channel] = (plane[index]! * 255) / a;
      }
    }
    for (let index = 0; index < count; index += 1) data[index * 4 + 3] = blurredAlpha[index]!;
  },
};

/** 아이리스 흐림(분류 blur). 등록부가 렌즈 흐림 뒤, 움직임·방사·회전 흐림 앞에 둔다. */
export const STUDIO_FILTER_GALLERY_IRIS_BLUR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [irisBlur];
