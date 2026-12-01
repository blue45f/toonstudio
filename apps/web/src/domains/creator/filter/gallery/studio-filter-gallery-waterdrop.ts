/**
 * 필터 갤러리 · 물방울(둥글게)(`stylize.waterdrop`) — 그린 점·모양을 유리 위에 맺힌 둥근 물방울로 바꾼다.
 *
 * ibisPaint X 강좌 "Filter (Style): Waterdrop (Rounded)"(https://ibispaint.com/lecture/index.jsp?no=144 — 새 레이어에 빗방울
 * 점을 그리고 필터를 걸면 유리 위 빗방울 같은 그림이 되며, 광원 위치·거리·평평함·높이를 정한다)의 공개 설명을 기능 설명으로 삼아
 * 새로 구현했다. 광원은 위치 대신 방향(무한히 먼 빛)으로 받는다.
 *   - 모양: 알파 ≥ 0.5 를 물방울 안으로 보고, 정확한 유클리드 거리 변환(`euclideanDistance`)으로 가장자리까지의 거리 d 를 잰다.
 *     8-이웃 연결 성분(방울)마다 가장 깊은 거리 R 을 찾아, 방울 크기에 맞춘 돔 높이 z = 높이·R·√(1 − (1 − t)²),
 *     t = min(1, d ÷ (R·(1 − 0.9·평평함))) 을 만든다. 원 방울에서 평평함 0 이면 반구 단면과 같고, 평평함이 크면 둥근 테두리
 *     안쪽이 평평하다. 정수 거리의 계단은 높이를 반지름 1 상자 흐림 두 번으로 고른다. 그림 가장자리는 방울 밖으로 치지 않아
     잘린 방울도 안쪽이 이어진다.
 *   - 빛: 높이의 중앙 차분 기울기로 법선 n 을 얻고, 방향 각도·고도 45° 빛 L 로 난반사 max(0, n·L)·블린-퐁 반짝임
 *     (n·H)^48 을 낸다. 물은 투명해 가운데는 물 진하기만큼, 기울어진 테두리는 굴절로 더 진하게 보이도록 알파를
 *     진하기 + (1 − 진하기)·(1 − n_z) 로 둔다. 색은 그린 색에 난반사 음영(0.5~1)을 곱한다.
 *   - 그림자: 방울 알파를 빛 반대쪽으로 거리만큼 옮겨 흐린(상자 흐림 3번) 덮임에 그린 색의 35% 밝기를 칠해 방울 밖에 둔다.
 *   - 겹치기: 그림자 → 방울 몸체 → 흰 반짝임 순서의 over 합성이다. 무작위성은 없고, 거리는 문서 px 이라 context.scale 을 곱한다.
 *
 * cost 4.9 는 2026-12-01 실측이다(문서 3절 방법, 512² 사진형 그림, 기본값 약 4.2단위 × 1.15). 거리·그림자·평평함·높이를 끝까지
 * 바꿔도 4.25단위 안팎이라 실측 모델은 없다(거리 변환·성분 표시·상자 흐림이 모두 O(N)).
 */
import { boxBlurPlane } from "./studio-filter-gallery-kernel-utils";
import { euclideanDistance } from "./studio-filter-gallery-map-edge";
import { paramSlider, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const WD_ANGLE = paramSlider("angle", "광원 방향", -180, 180, -135, "°");
const WD_DISTANCE = paramSlider("distance", "그림자 거리", 0, 100, 6, "px");
const WD_FLATNESS = paramSlider("flatness", "평평함", 0, 100, 30, "%");
const WD_HEIGHT = paramSlider("height", "높이", 0, 200, 60, "%");
const WD_HIGHLIGHT = paramSlider("highlight", "반짝임", 0, 100, 80, "%");
const WD_SHADOW = paramSlider("shadow", "그림자", 0, 100, 40, "%");
const WD_BODY = paramSlider("body", "물 진하기", 0, 100, 35, "%");

const LIGHT_ELEVATION = Math.PI / 4;
const SHININESS = 48;
const SHADOW_TONE = 0.35;

/** 알파 ≥ 0.5 인 픽셀의 8-이웃 연결 성분 번호(밖은 −1)와 성분 수. */
function labelDrops(inside: Uint8Array, width: number, height: number): { labels: Int32Array; count: number } {
  const labels = new Int32Array(width * height).fill(-1);
  const stack = new Int32Array(width * height);
  let count = 0;
  for (let start = 0; start < inside.length; start += 1) {
    if (inside[start] !== 1 || labels[start] !== -1) continue;
    let top = 0;
    stack[top++] = start;
    labels[start] = count;
    while (top > 0) {
      const index = stack[--top]!, x = index % width, y = (index - x) / width;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const next = ny * width + nx;
          if (inside[next] === 1 && labels[next] === -1) {
            labels[next] = count;
            stack[top++] = next;
          }
        }
      }
    }
    count += 1;
  }
  return { labels, count };
}

/** 방울마다 크기에 맞춘 돔 높이(px). 밖은 0. */
function dropHeights(alpha: Float32Array, width: number, height: number, flatness: number, lift: number): Float32Array {
  const count = width * height;
  const inside = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) inside[index] = alpha[index]! >= 0.5 ? 1 : 0;
  const distance = euclideanDistance(inside, width, height);
  const { labels, count: drops } = labelDrops(inside, width, height);
  const depth = new Float32Array(drops);
  for (let index = 0; index < count; index += 1) {
    const label = labels[index]!;
    if (label >= 0) depth[label] = Math.max(depth[label]!, distance[index]! - 0.5);
  }
  const heights = new Float32Array(count);
  const rimShare = 1 - 0.9 * flatness;
  for (let index = 0; index < count; index += 1) {
    const label = labels[index]!;
    if (label < 0) continue;
    const radius = Math.max(0.5, Math.min(depth[label]!, Math.max(width, height)));
    const t = Math.min(1, Math.max(0, distance[index]! - 0.5) / (radius * rimShare));
    heights[index] = lift * radius * Math.sqrt(1 - (1 - t) * (1 - t));
  }
  // 정수 거리 계단이 테두리 법선에 톱니 무늬를 남기지 않도록 반지름 1 상자 흐림을 두 번 건다.
  for (let pass = 0; pass < 2; pass += 1) boxBlurPlane(heights, width, height, 1);
  return heights;
}

const waterdrop: StudioFilterGalleryEffectDef = {
  id: "stylize.waterdrop",
  category: "stylize",
  label: "물방울(둥글게)",
  description: "그린 점과 모양을 유리 위에 맺힌 둥근 물방울로 바꿔요. 광원 쪽에 반짝임, 반대쪽에 그림자가 생겨요.",
  references: ["ibisPaint X · 물방울(둥글게)(Waterdrop (Rounded))"],
  params: [WD_ANGLE, WD_DISTANCE, WD_FLATNESS, WD_HEIGHT, WD_HIGHLIGHT, WD_SHADOW, WD_BODY],
  cost: 4.9,
  apply(image, params, context) {
    const { width, height, data } = image;
    const count = width * height;
    if (count === 0) return;
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const radians = (readSlider(params, WD_ANGLE) * Math.PI) / 180;
    const shadowDistance = readSlider(params, WD_DISTANCE) * scale;
    const highlight = readSlider(params, WD_HIGHLIGHT) / 100, shadow = readSlider(params, WD_SHADOW) / 100;
    const body = readSlider(params, WD_BODY) / 100;
    const alpha = new Float32Array(count);
    for (let index = 0; index < count; index += 1) alpha[index] = data[index * 4 + 3]! / 255;
    const heights = dropHeights(alpha, width, height, readSlider(params, WD_FLATNESS) / 100, readSlider(params, WD_HEIGHT) / 100);

    // 그림자 덮임: 빛 반대쪽으로 옮긴 알파를 흐린다(정수 칸 이동 + 상자 흐림).
    const cover = new Float32Array(count);
    if (shadow > 0) {
      const shiftX = Math.round(-Math.cos(radians) * shadowDistance), shiftY = Math.round(-Math.sin(radians) * shadowDistance);
      for (let y = 0; y < height; y += 1) {
        const sy = y - shiftY;
        if (sy < 0 || sy >= height) continue;
        for (let x = 0; x < width; x += 1) {
          const sx = x - shiftX;
          if (sx >= 0 && sx < width) cover[y * width + x] = alpha[sy * width + sx]!;
        }
      }
      const radius = Math.max(1, Math.round(shadowDistance / 3));
      for (let pass = 0; pass < 3; pass += 1) boxBlurPlane(cover, width, height, radius);
    }

    const lx = Math.cos(radians) * Math.cos(LIGHT_ELEVATION), ly = Math.sin(radians) * Math.cos(LIGHT_ELEVATION);
    const lz = Math.sin(LIGHT_ELEVATION);
    const halfLength = Math.hypot(lx, ly, lz + 1);
    const hx = lx / halfLength, hy = ly / halfLength, hz = (lz + 1) / halfLength;
    const source = new Uint8ClampedArray(data);
    for (let y = 0, index = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1, index += 1) {
        const offset = index * 4, own = alpha[index]!;
        const red = source[offset]!, green = source[offset + 1]!, blue = source[offset + 2]!;
        // 그림자(밑): 방울 밖에만 보인다.
        const shade = shadow * Math.min(1, cover[index]!) * (1 - own);
        let outA = shade, outR = red * SHADOW_TONE * shade, outG = green * SHADOW_TONE * shade, outB = blue * SHADOW_TONE * shade;
        if (own > 0) {
          const left = x > 0 ? heights[index - 1]! : heights[index]!, right = x + 1 < width ? heights[index + 1]! : heights[index]!;
          const up = y > 0 ? heights[index - width]! : heights[index]!, down = y + 1 < height ? heights[index + width]! : heights[index]!;
          const nx0 = -(right - left) / 2, ny0 = -(down - up) / 2, length = Math.hypot(nx0, ny0, 1);
          const nx = nx0 / length, ny = ny0 / length, nz = 1 / length;
          const diffuse = Math.max(0, nx * lx + ny * ly + nz * lz);
          const tone = 0.5 + 0.5 * diffuse;
          const bodyA = own * (body + (1 - body) * (1 - nz));
          outR = red * tone * bodyA + outR * (1 - bodyA);
          outG = green * tone * bodyA + outG * (1 - bodyA);
          outB = blue * tone * bodyA + outB * (1 - bodyA);
          outA = bodyA + outA * (1 - bodyA);
          const glint = own * highlight * Math.max(0, nx * hx + ny * hy + nz * hz) ** SHININESS;
          outR = 255 * glint + outR * (1 - glint);
          outG = 255 * glint + outG * (1 - glint);
          outB = 255 * glint + outB * (1 - glint);
          outA = glint + outA * (1 - glint);
        }
        if (outA <= 0) {
          data[offset + 3] = 0;
          continue;
        }
        data[offset] = outR / outA;
        data[offset + 1] = outG / outA;
        data[offset + 2] = outB / outA;
        data[offset + 3] = outA * 255;
      }
    }
  },
};

/** 물방울(둥글게)(분류 stylize). 등록부가 평행 돌출 바로 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_WATERDROP_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [waterdrop];
