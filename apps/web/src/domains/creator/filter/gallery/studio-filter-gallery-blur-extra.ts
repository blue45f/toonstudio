/**
 * 필터 갤러리 · 흐림 추가분 — 평균색(`blur.average`)과 젖빛 유리(`blur.frosted-glass`: 보통·확대·이동).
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
 *
 * cost 는 2026-11-30 실측이다(문서 3절 방법, 512² 사진형 그림 기본값): 평균색 0.35, 젖빛 유리 2.6(반경 100px 이 약 1.15배로
 * 1.5배 기준 안이라 실측 모델 없음).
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

/** 평균색·젖빛 유리(분류 blur). 등록부가 흐림 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_BLUR_EXTRA_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [average, frostedGlass];
