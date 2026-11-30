/**
 * 필터 갤러리 · 평행 돌출(`stylize.parallel-extrude`) — 모양을 한 방향으로 평행하게 밀어 낸 입체의 옆면을 원본 뒤에 그린다.
 *
 * ibisPaint X 강좌 "Filter (Style): Extrude"(https://ibispaint.com/lecture/index.jsp?no=136 — 입체화(평행)와 입체화(원근)가
 * 그림·글자에 깊이를 줘 입체로 보이게 하며 깊이와 색을 정한다)의 공개 설명을 기능 설명으로 삼아 새로 구현했다. 소실점으로 모이는
 * 원근판은 `stylize.perspective-extrude` 이고, 이 효과는 옆면이 한 방향으로 나란한 평행판이다.
 *   - 방향 u(각도: 0° 오른쪽, 90° 아래)로 깊이 D px 만큼 민 사본들 p + t·u(0 < t ≤ D)의 합집합이 옆면이다. 그래서 픽셀 p 는 같은
 *     직선의 뒤쪽 [p − D·u, p) 안에 모양이 있으면 덮인다. 자기 자리(t = 0)는 빼고 보므로 돌출 반대쪽 테두리에 옆면 색이 번지지 않는다.
 *   - 긴 그림자(`light.long-shadow`)처럼 주축으로 1px 씩 나아가는 평행선(기울인 선)마다 1차원 문제로 푼다. 선마다 창 최댓값(단조 덱)이
 *     덮임이고, 창 안에서 가장 가까운(마지막으로 만난) 모양까지의 거리가 깊이 비율 t/D 다. 창의 먼 끝 표본은 깊이의 소수 부분만큼 곱해
 *     깊이를 1px 보다 잘게 바꿔도 보이게 한다. 부축 선형 보간 가중치로 읽고 되쓴다. O(N).
 *   - 옆면 색은 측면 색에 깊이 비율 × 음영만큼 검정을 섞은 색이다(앞면 쪽이 밝고 먼 쪽이 어둡다).
 * 알파 규칙은 원근 돌출과 같다: 옆면 덮임은 창 안 모양 알파의 최댓값이고 결과는 원본 over 옆면이라, 완전히 불투명한 픽셀은 바뀌지
 * 않는다. 깊이는 문서 px 이라 context.scale 을 곱한다. 무작위성은 없다.
 *
 * cost 2.1 은 2026-11-30 실측이다(문서 3절 방법, 512² 사진형 그림 기본값 45°). 축에 나란한 방향은 약 0.7배, 깊이 200px 도 약
 * 1.05배라 실측 모델은 없다(선마다 O(길이)).
 */
import { paramColor, paramSlider, readColor, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const PX_ANGLE = paramSlider("angle", "방향", -180, 180, 45, "°");
const PX_DEPTH = paramSlider("depth", "깊이", 0, 200, 24, "px");
const PX_COLOR = paramColor("color", "측면 색", "#5a5a64");
const PX_SHADING = paramSlider("shading", "음영", 0, 100, 50, "%");

/** 음영 깊이를 정할 때 "모양을 만났다"로 치는 가장 작은 알파(0~1). */
const HIT_ALPHA = 1 / 255;

/**
 * 알파 실루엣을 방향 (ux, uy) 로 length px 밀어 낸 옆면의 덮임(cover)과, 덮임 가중 깊이 비율 합(depth)을 더한다. 픽셀마다
 * 부축 보간 가중치 합(weight)도 더해 호출자가 depth ÷ weight 로 평균 깊이를 얻는다.
 */
function sweepSides(
  alpha: Float32Array, cover: Float32Array, depth: Float32Array, weight: Float32Array,
  width: number, height: number, ux: number, uy: number, length: number,
): void {
  const majorX = Math.abs(ux) >= Math.abs(uy);
  const majorLength = majorX ? width : height, minorLength = majorX ? height : width;
  const majorStride = majorX ? 1 : width, minorStride = majorX ? width : 1;
  const uMajor = majorX ? ux : uy, slope = (majorX ? uy : ux) / uMajor, forward = uMajor > 0;
  const steps = length / Math.hypot(1, slope), span = Math.floor(steps), part = steps - span;
  const line = new Float32Array(majorLength), coverLine = new Float32Array(majorLength), depthLine = new Float32Array(majorLength);
  const deque = new Int32Array(majorLength);
  const extra = Math.ceil(Math.abs(slope) * majorLength) + 1;
  for (let lane = -extra; lane <= minorLength + extra; lane += 1) {
    let low = 0, high = majorLength - 1;
    if (slope !== 0) {
      const a = (-1 - lane) / slope, b = (minorLength - lane) / slope;
      low = Math.max(low, Math.floor(Math.min(a, b)));
      high = Math.min(high, Math.ceil(Math.max(a, b)));
    } else if (lane < 0 || lane >= minorLength) continue;
    const count = high - low + 1;
    if (count <= 0) continue;
    for (let i = 0; i < count; i += 1) {
      const major = forward ? low + i : high - i, position = lane + major * slope, m0 = Math.floor(position), f = position - m0;
      const base = major * majorStride;
      const a0 = m0 >= 0 && m0 < minorLength ? alpha[base + m0 * minorStride]! : 0;
      const a1 = m0 + 1 >= 0 && m0 + 1 < minorLength ? alpha[base + (m0 + 1) * minorStride]! : 0;
      line[i] = a0 + (a1 - a0) * f;
    }
    // 창 [i − span, i − 1] 의 최댓값 + 먼 끝(i − span − 1) 표본 × 소수 부분. 마지막으로 만난 모양까지의 거리로 깊이를 잰다.
    let head = 0, tail = 0, lastHit = -1;
    for (let i = 0; i < count; i += 1) {
      const previous = i - 1;
      if (previous >= 0) {
        while (tail > head && line[deque[tail - 1]!]! <= line[previous]!) tail -= 1;
        deque[tail] = previous; tail += 1;
        if (line[previous]! >= HIT_ALPHA) lastHit = previous;
      }
      while (tail > head && deque[head]! < i - span) head += 1;
      const inside = tail > head ? line[deque[head]!]! : 0;
      const tip = i - span - 1 >= 0 ? line[i - span - 1]! * part : 0;
      const value = Math.max(inside, tip);
      coverLine[i] = value;
      depthLine[i] = value > 0 && lastHit >= 0 ? Math.min(1, (i - lastHit) / Math.max(1e-6, steps)) : 1;
    }
    for (let i = 0; i < count; i += 1) {
      const value = coverLine[i]!;
      if (value <= 0) continue;
      const major = forward ? low + i : high - i, position = lane + major * slope, m0 = Math.floor(position), f = position - m0;
      const base = major * majorStride, ratio = depthLine[i]!;
      if (m0 >= 0 && m0 < minorLength) {
        const index = base + m0 * minorStride, w = 1 - f;
        cover[index]! += value * w; depth[index]! += ratio * value * w; weight[index]! += value * w;
      }
      if (m0 + 1 >= 0 && m0 + 1 < minorLength) {
        const index = base + (m0 + 1) * minorStride;
        cover[index]! += value * f; depth[index]! += ratio * value * f; weight[index]! += value * f;
      }
    }
  }
}

const parallelExtrude: StudioFilterGalleryEffectDef = {
  id: "stylize.parallel-extrude",
  category: "stylize",
  label: "평행 돌출",
  description: "모양을 한 방향으로 나란히 밀어 낸 입체의 옆면을 그림 뒤에 그립니다. 먼 쪽일수록 음영만큼 어둡습니다.",
  references: ["ibisPaint X · 입체화(평행)(Extrude: Parallel)"],
  params: [PX_ANGLE, PX_DEPTH, PX_COLOR, PX_SHADING],
  cost: 2.1,
  apply(image, params, context) {
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const length = readSlider(params, PX_DEPTH) * scale;
    if (length <= 0) return;
    const { width, height, data } = image;
    const count = width * height;
    const radians = (readSlider(params, PX_ANGLE) * Math.PI) / 180;
    const shading = readSlider(params, PX_SHADING) / 100;
    const [red, green, blue] = readColor(params, PX_COLOR);
    const alpha = new Float32Array(count), cover = new Float32Array(count);
    const depth = new Float32Array(count), weight = new Float32Array(count);
    for (let index = 0; index < count; index += 1) alpha[index] = data[index * 4 + 3]! / 255;
    sweepSides(alpha, cover, depth, weight, width, height, Math.cos(radians), Math.sin(radians), length);
    for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
      const side = Math.min(1, cover[index]!), own = alpha[index]!;
      if (side <= 0 || own >= 1) continue;
      const shade = 1 - shading * (weight[index]! > 0 ? depth[index]! / weight[index]! : 1);
      const under = side * (1 - own), total = own + under;
      data[offset] = (data[offset]! * own + red * shade * under) / total;
      data[offset + 1] = (data[offset + 1]! * own + green * shade * under) / total;
      data[offset + 2] = (data[offset + 2]! * own + blue * shade * under) / total;
      data[offset + 3] = total * 255;
    }
  },
};

/** 평행 돌출(분류 stylize). 등록부가 원근 돌출 바로 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_PARALLEL_EXTRUDE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [parallelExtrude];
