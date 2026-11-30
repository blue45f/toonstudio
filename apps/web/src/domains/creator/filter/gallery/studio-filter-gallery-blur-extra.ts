/**
 * 필터 갤러리 · 흐림 추가분 — 평균색(`blur.average`), 젖빛 유리(`blur.frosted-glass`: 보통·확대·이동), 렌즈 흐림(`blur.lens-bokeh`).
 *
 * 공개 기능 설명만 보고 새로 구현했다(식·범위는 여기서 정했다).
 *   - 평균색: Photopea 의 흐림 메뉴 항목 "Average"(Photopea 2.1 안내 https://blog.photopea.com/photopea-2-1.html 의 필터 목록)와
 *     같은 이름의 널리 알려진 동작, 곧 그림 전체를 그 평균색 한 가지로 칠하는 효과다. 평균은 알파를 곱해(덮인 만큼만) 구하고 알파는
 *     그대로 두므로 모양은 남고 색만 평균색이 된다. 섞기(%)로 원본과 섞는다.
 *   - 젖빛 유리: ibisPaint X 강좌 "Filter (Blur): Frosted Glass"(https://ibispaint.com/lecture/index.jsp?no=112 — 잡음을 줘
 *     그림 전체를 흐리게 해 젖빛 유리 너머로 보는 듯하게 하고, 보통·확대·이동 세 종류가 있으며 반경과 편차를 정한다)를 기능 설명으로
 *     삼았다. 픽셀마다 가까운 다른 픽셀의 색과 알파를 그대로 가져오는 무작위 변위(이웃 퍼뜨림)다.
 *       · 보통: 아무 방향으로나, 확대: 그림 가운데에서 바깥쪽 방향(앞뒤)으로만 — 가운데에서 멀수록 크게, 이동: 각도 방향(앞뒤)으로만.
 *       · 변위 길이 = 반경 × (1 − 편차 × u), u 는 [0, 1) 균일 난수. 편차 0% 면 모든 픽셀이 반경만큼 정확히 옮겨져 결이 고르고,
 *         100% 면 0~반경 사이로 고르게 흩어진다.
 *     반경은 문서 px 이라 context.scale 을 곱해 이미지 px 로 쓴다. 난수는 (x, y, context.seed) 해시라 같은 시드는 같은 결과를 낸다.
 *   - 렌즈 흐림: MediBang Paletta 설명서 "Blur" 의 Lens Blur(https://medibangpaint.com/en/medibang-pro/manual/effects/blur_types/ —
 *     빛을 강조하며 흐리고, 반경과 밝기 두 막대로 정한다. 물에 비친 빛·가로등 같은 둥근 빛에 좋다)와 ibisPaint X 강좌
 *     "Filter (Blur): Lens Blur"(https://ibispaint.com/lecture/index.jsp?no=120 — 반경·밝기·방향)를 기능 설명으로 삼았다. 조리개
 *     모양(원·다각형) 안 표본의 가중 평균이고, 밝은 픽셀일수록 무게를 크게 줘 빛 방울(보케)이 번져 보이게 한다.
 *       · 무게 w = 1 + 밝기 × 40 × s², s = max(0, (명도 − 빛 문턱) ÷ (1 − 빛 문턱)). 색은 알파를 곱한 가중 평균, 알파는 표본 알파의
 *         평균이다(빛이 투명 바탕으로 번지는 크기는 반경만 정한다). 표본 하나가 맡는 넓이만큼 미리 상자 평균해, 반경보다 훨씬 작은
 *         불빛도 얼룩 없이 고른 빛 방울이 된다.
 *       · 조리개: 원 또는 정다각형(5·6·8각). 표본은 원판의 페르마 나선(황금각) 점을 각도마다 다각형 반지름으로 줄인 것이고, 방향은
 *         다각형의 회전이다(원에서는 쓰이지 않는다). 표본 수는 반경 × 3 + 6(12~64)이고 픽셀마다 나선을 무작위로 돌려 규칙 무늬 대신
 *         고운 결로 남긴다.
 *
 * cost 는 2026-11-30 실측이다(문서 3절 방법, 512² 사진형 그림 기본값): 평균색 0.35, 젖빛 유리 2.6(반경 100px 이 약 1.15배로
 * 1.5배 기준 안이라 실측 모델 없음), 렌즈 흐림 6.5(표본 36개 + 미리 상자 평균). 렌즈 흐림은 표본 수가 반경에 따라 늘어 반경 60px 이
 * 약 2.05배라 실측 모델(studio-filter-gallery-measured-cost)이 반경 배율을 낸다.
 */
import { blendWithOriginal, clamp, hash2 } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const AV_MIX = paramSlider("mix", "섞기", 0, 100, 100, "%");

const average: StudioFilterGalleryEffectDef = {
  id: "blur.average",
  category: "blur",
  label: "평균색",
  description: "그림 전체를 그 평균색 한 가지로 칠합니다(알파는 그대로라 모양은 남습니다). 섞기로 원본과 섞습니다.",
  references: ["Photopea · 평균(Average)"],
  params: [AV_MIX],
  cost: 0.35,
  apply(image, params) {
    const mix = readSlider(params, AV_MIX) / 100;
    if (mix <= 0) return;
    const { data } = image;
    let red = 0, green = 0, blue = 0, weight = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      const alpha = data[offset + 3]!;
      if (alpha === 0) continue;
      red += data[offset]! * alpha; green += data[offset + 1]! * alpha; blue += data[offset + 2]! * alpha;
      weight += alpha;
    }
    if (weight <= 0) return;
    red /= weight; green /= weight; blue /= weight;
    const original = mix < 1 ? data.slice() : null;
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] === 0) continue;
      data[offset] = red; data[offset + 1] = green; data[offset + 2] = blue;
    }
    if (original) blendWithOriginal(image, original, mix);
  },
};

const FROSTED_TYPES = [["normal", "보통"], ["zooming", "확대"], ["moving", "이동"]] as const;
type FrostedType = (typeof FROSTED_TYPES)[number][0];

const FG_TYPE = paramSelect<FrostedType>("type", "종류", paramChoices(...FROSTED_TYPES), "normal");
const FG_RADIUS = paramSlider("radius", "반경", 1, 100, 6, "px");
const FG_VARIANCE = paramSlider("variance", "편차", 0, 100, 60, "%");
const FG_ANGLE = paramSlider("angle", "각도", 0, 180, 0, "°");

const frostedGlass: StudioFilterGalleryEffectDef = {
  id: "blur.frosted-glass",
  category: "blur",
  label: "젖빛 유리",
  description:
    "픽셀마다 가까운 픽셀을 무작위로 가져와 젖빛 유리 너머로 보는 듯 흐립니다. 보통은 모든 방향, 확대는 가운데에서 바깥 방향, 이동은 각도 방향으로만 퍼뜨립니다.",
  references: ["ibisPaint X · 젖빛 유리(Frosted Glass: 보통·확대·이동)"],
  params: [FG_TYPE, FG_RADIUS, FG_VARIANCE, FG_ANGLE],
  cost: 2.6,
  apply(image, params, context) {
    const { width, height, data } = image;
    const type = readSelect(params, FG_TYPE);
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const radius = readSlider(params, FG_RADIUS) * scale;
    const variance = readSlider(params, FG_VARIANCE) / 100;
    const angle = (readSlider(params, FG_ANGLE) * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const seed = context.seed | 0;
    const source = data.slice();
    const centerX = width / 2, centerY = height / 2, reach = Math.max(1, Math.hypot(centerX, centerY));
    for (let y = 0, offset = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1, offset += 4) {
        const spread = hash2(x, y, seed), pick = hash2(x, y, seed + 1);
        const length = radius * (1 - variance * pick);
        let dx: number, dy: number;
        if (type === "normal") {
          const theta = spread * Math.PI * 2;
          dx = Math.cos(theta) * length; dy = Math.sin(theta) * length;
        } else {
          const along = (spread * 2 - 1) * length;
          if (type === "moving") {
            dx = cos * along; dy = sin * along;
          } else {
            const vx = x + 0.5 - centerX, vy = y + 0.5 - centerY, distance = Math.hypot(vx, vy);
            const fraction = distance / reach;
            dx = distance > 0 ? (vx / distance) * along * fraction : 0;
            dy = distance > 0 ? (vy / distance) * along * fraction : 0;
          }
        }
        const sx = clamp(Math.round(x + dx), 0, width - 1), sy = clamp(Math.round(y + dy), 0, height - 1);
        const from = (sy * width + sx) * 4;
        data[offset] = source[from]!; data[offset + 1] = source[from + 1]!; data[offset + 2] = source[from + 2]!;
        data[offset + 3] = source[from + 3]!;
      }
    }
  },
};

const BOKEH_SHAPES = [["circle", "원"], ["pentagon", "오각형"], ["hexagon", "육각형"], ["octagon", "팔각형"]] as const;
type BokehShape = (typeof BOKEH_SHAPES)[number][0];
const BOKEH_SIDES: Readonly<Record<BokehShape, number>> = { circle: 0, pentagon: 5, hexagon: 6, octagon: 8 };

const LB_RADIUS = paramSlider("radius", "반경", 1, 60, 10, "px");
const LB_BRIGHTNESS = paramSlider("brightness", "밝기", 0, 100, 50, "%");
const LB_THRESHOLD = paramSlider("threshold", "빛 문턱", 0, 100, 60, "%");
const LB_SHAPE = paramSelect<BokehShape>("shape", "조리개", paramChoices(...BOKEH_SHAPES), "circle");
const LB_DIRECTION = paramSlider("direction", "방향", 0, 180, 0, "°");

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** 나선을 돌린 표의 가짓수. 픽셀마다 하나를 골라 표본 규칙 무늬를 고운 결로 흩는다. */
const BOKEH_SPINS = 16;
/** 픽셀마다 이어 둔 값 수: w·a·r, w·a·g, w·a·b, w·a, a. */
const PACK = 5;
/** 밝기 100% 에서 문턱을 다 넘은 픽셀이 받는 무게의 덧셈분(보통 픽셀은 1). */
const BOKEH_GAIN = 40;

/** 반경(px)에 맞춘 표본 수. */
const bokehSampleCount = (radius: number): number => Math.max(12, Math.min(64, Math.round(radius * 3 + 6)));

/** 정다각형(sides, 회전 rotation)의 중심에서 각도 theta 방향으로 잰 반지름(외접원 1). sides 0 이면 원. */
function polygonRadius(sides: number, rotation: number, theta: number): number {
  if (sides === 0) return 1;
  const sector = (Math.PI * 2) / sides;
  let local = (theta - rotation) % sector;
  if (local < 0) local += sector;
  return Math.cos(Math.PI / sides) / Math.cos(local - Math.PI / sides);
}

/** PACK 값 묶음을 가로·세로 상자 평균(반경 r, 가장자리 반복)한다. r 이 0 이면 그대로 둔다. */
function boxBlurPacked(packed: Float32Array, width: number, height: number, r: number): void {
  if (r <= 0) return;
  const span = 2 * r + 1;
  const line = new Float64Array(Math.max(width, height) * PACK);
  const pass = (length: number, lines: number, strideAlong: number, strideAcross: number): void => {
    for (let lineIndex = 0; lineIndex < lines; lineIndex += 1) {
      const start = lineIndex * strideAcross;
      for (let i = 0; i < length; i += 1) for (let c = 0; c < PACK; c += 1) line[i * PACK + c] = packed[start + i * strideAlong + c]!;
      for (let c = 0; c < PACK; c += 1) {
        let sum = 0;
        for (let i = -r; i <= r; i += 1) sum += line[Math.min(length - 1, Math.max(0, i)) * PACK + c]!;
        for (let i = 0; i < length; i += 1) {
          packed[start + i * strideAlong + c] = sum / span;
          sum += line[Math.min(length - 1, i + r + 1) * PACK + c]! - line[Math.max(0, i - r) * PACK + c]!;
        }
      }
    }
  };
  pass(width, height, PACK, width * PACK);
  pass(height, width, width * PACK, PACK);
}

const lensBokeh: StudioFilterGalleryEffectDef = {
  id: "blur.lens-bokeh",
  category: "blur",
  label: "렌즈 흐림",
  description:
    "카메라 렌즈처럼 원·다각형 조리개 모양으로 흐리며, 빛 문턱보다 밝은 곳에 밝기만큼 무게를 더 줘 빛 방울(보케)이 번져 보이게 합니다.",
  references: ["MediBang Paint · 렌즈 블러(Lens Blur: 반경·밝기)", "ibisPaint X · 렌즈 블러(Lens Blur: 반경·밝기·방향)"],
  params: [LB_RADIUS, LB_BRIGHTNESS, LB_THRESHOLD, LB_SHAPE, LB_DIRECTION],
  cost: 6.5,
  apply(image, params, context) {
    const { width, height, data } = image;
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const radius = readSlider(params, LB_RADIUS) * scale;
    const brightness = readSlider(params, LB_BRIGHTNESS) / 100;
    const threshold = Math.min(0.999, readSlider(params, LB_THRESHOLD) / 100);
    const sides = BOKEH_SIDES[readSelect(params, LB_SHAPE)];
    const rotation = (readSlider(params, LB_DIRECTION) * Math.PI) / 180;
    const count = width * height;
    // 픽셀마다 (w·a·r, w·a·g, w·a·b, w·a, a) 를 한 배열에 이어 둔다(표본 하나가 캐시 줄 하나에 들게).
    const packed = new Float32Array(count * PACK);
    for (let index = 0, offset = 0, at = 0; index < count; index += 1, offset += 4, at += PACK) {
      const alpha = data[offset + 3]! / 255;
      const lightness = (0.299 * data[offset]! + 0.587 * data[offset + 1]! + 0.114 * data[offset + 2]!) / 255;
      const over = Math.max(0, (lightness - threshold) / (1 - threshold));
      const wa = (1 + brightness * BOKEH_GAIN * over * over) * alpha;
      packed[at] = wa * data[offset]!;
      packed[at + 1] = wa * data[offset + 1]!;
      packed[at + 2] = wa * data[offset + 2]!;
      packed[at + 3] = wa;
      packed[at + 4] = data[offset + 3]!;
    }
    // 나선 표본을 BOKEH_SPINS 가지 각도로 돌린 표(정수 px 오프셋)를 만들고 픽셀마다 하나를 무작위로 고른다.
    const samples = bokehSampleCount(radius);
    // 표본 하나가 맡는 넓이(조리개 넓이 ÷ 표본 수)만큼 미리 상자 평균해 둔다. 점 표본만 쓰면 반경보다 훨씬 작은 불빛이 몇 개 표본에만
    // 걸려 빛 방울이 얼룩덜룩해진다.
    boxBlurPacked(packed, width, height, Math.floor((radius * Math.sqrt(Math.PI / samples)) / 2));
    const stepX = new Int32Array(BOKEH_SPINS * samples), stepY = new Int32Array(BOKEH_SPINS * samples);
    const stepLinear = new Int32Array(BOKEH_SPINS * samples);
    let margin = 0;
    for (let spin = 0; spin < BOKEH_SPINS; spin += 1) {
      for (let k = 0; k < samples; k += 1) {
        const theta = k * GOLDEN_ANGLE + (spin * Math.PI * 2) / BOKEH_SPINS;
        const reach = radius * Math.sqrt((k + 0.5) / samples) * polygonRadius(sides, rotation, theta);
        const dx = Math.round(Math.cos(theta) * reach), dy = Math.round(Math.sin(theta) * reach), at = spin * samples + k;
        stepX[at] = dx; stepY[at] = dy; stepLinear[at] = (dy * width + dx) * PACK;
        margin = Math.max(margin, Math.abs(dx), Math.abs(dy));
      }
    }
    const seed = context.seed | 0;
    const out = new Uint8ClampedArray(data.length);
    const lastX = width - 1, lastY = height - 1;
    for (let y = 0, offset = 0; y < height; y += 1) {
      const rowInside = y >= margin && y <= lastY - margin;
      for (let x = 0; x < width; x += 1, offset += 4) {
        const base = Math.floor(hash2(x, y, seed) * BOKEH_SPINS) * samples;
        let red = 0, green = 0, blue = 0, coverage = 0, alphaSum = 0;
        if (rowInside && x >= margin && x <= lastX - margin) {
          // 안쪽 픽셀: 모든 표본이 그림 안이라 미리 구한 선형 오프셋으로 읽는다.
          const center = (y * width + x) * PACK;
          for (let k = base, end = base + samples; k < end; k += 1) {
            const at = center + stepLinear[k]!;
            red += packed[at]!; green += packed[at + 1]!; blue += packed[at + 2]!; coverage += packed[at + 3]!;
            alphaSum += packed[at + 4]!;
          }
        } else {
          for (let k = base, end = base + samples; k < end; k += 1) {
            const sx = x + stepX[k]!, sy = y + stepY[k]!;
            const at = ((sy < 0 ? 0 : sy > lastY ? lastY : sy) * width + (sx < 0 ? 0 : sx > lastX ? lastX : sx)) * PACK;
            red += packed[at]!; green += packed[at + 1]!; blue += packed[at + 2]!; coverage += packed[at + 3]!;
            alphaSum += packed[at + 4]!;
          }
        }
        out[offset + 3] = alphaSum / samples;
        if (coverage > 0) {
          out[offset] = red / coverage; out[offset + 1] = green / coverage; out[offset + 2] = blue / coverage;
        }
      }
    }
    data.set(out);
  },
};

/** 평균색·젖빛 유리·렌즈 흐림(분류 blur). 등록부가 흐림 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_BLUR_EXTRA_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [average, frostedGlass, lensBokeh];
