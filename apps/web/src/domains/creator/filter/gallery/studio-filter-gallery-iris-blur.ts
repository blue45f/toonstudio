/**
 * 필터 갤러리 · 아이리스 흐림(`blur.iris`) — 타원 가운데는 또렷하고 윤곽으로 갈수록 흐려지며, 타원 밖은 흐림 값만큼 흐리다.
 *
 * Photopea 설명서 "Blur Gallery Filter"(https://www.photopea.com/learn/blur-gallery — Iris Blur: 그림 위에 타원을 그리면 타원 가운데
 * 흐림이 0 이고 윤곽 쪽으로 정한 값까지 서서히 커진다)의 공개 설명을 기능 설명으로 삼아 새로 구현했다. 캔버스 위 조절점 대신 중심·
 * 크기(짧은 변의 %)·기울기·선명한 안쪽·흐림을 슬라이더로 받는다.
 *   - 픽셀마다 기울인 타원 거리 e 를 재어 반경 = 흐림 × clamp((e − 안쪽) ÷ (1 − 안쪽), 0, 1) 로 정한다(선형으로 커짐).
 *   - 반경이 픽셀마다 달라 필드 흐림과 같은 공용 커널(studio-filter-gallery-variable-blur.ts — 누적합 표 상자 평균을 반폭
 *     반경 ÷ √3 으로 세 번, 알파를 곱한 평면)로 흐린다. 무작위성은 없고, 흐림은 문서 px 이라 context.scale 을 곱한다.
 *
 * cost 10 은 2026-12-01 실측이다(문서 3절 방법, 512² 사진형 그림, 기본값 약 8.7단위 × 1.15). 흐림 값과 상관없이 흐리는 픽셀 수에
 * 비례하고(선명한 안쪽이 그림 대부분이면 약 0.6단위), 기본값보다 무거워지는 매개변수가 없어 실측 모델은 두지 않았다.
 */
import { paramSlider, readSlider } from "./studio-filter-gallery-param-specs";
import { applyStudioGalleryVariableBlur, studioGalleryBoxHalfWidth } from "./studio-filter-gallery-variable-blur";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const IB_CENTER_X = paramSlider("centerX", "중심 X", 0, 100, 50, "%");
const IB_CENTER_Y = paramSlider("centerY", "중심 Y", 0, 100, 50, "%");
const IB_RADIUS_X = paramSlider("radiusX", "가로 크기", 1, 150, 35, "%");
const IB_RADIUS_Y = paramSlider("radiusY", "세로 크기", 1, 150, 25, "%");
const IB_ANGLE = paramSlider("angle", "기울기", -90, 90, 0, "°");
const IB_SHARP = paramSlider("sharp", "선명한 안쪽", 0, 95, 20, "%");
const IB_BLUR = paramSlider("blur", "흐림", 0, 100, 15, "px");

const irisBlur: StudioFilterGalleryEffectDef = {
  id: "blur.iris",
  category: "blur",
  label: "아이리스 흐림",
  description: "타원 가운데는 또렷하게 두고 윤곽으로 갈수록 흐려지게 해요. 타원 밖은 흐림 값만큼 흐려 초점이 맞은 듯 보여요.",
  references: ["Photopea · 흐림 갤러리 아이리스 흐림(Blur Gallery: Iris Blur)"],
  params: [IB_CENTER_X, IB_CENTER_Y, IB_RADIUS_X, IB_RADIUS_Y, IB_ANGLE, IB_SHARP, IB_BLUR],
  cost: 10,
  apply(image, params, context) {
    const { width, height } = image;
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
    for (let y = 0, index = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1, index += 1) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const u = (dx * cos + dy * sin) / rx, v = (-dx * sin + dy * cos) / ry;
        const t = Math.min(1, Math.max(0, (Math.hypot(u, v) - sharp) / (1 - sharp)));
        halfWidths[index] = studioGalleryBoxHalfWidth(blur * t);
      }
    }
    applyStudioGalleryVariableBlur(image, halfWidths);
  },
};

/** 아이리스 흐림(분류 blur). 등록부가 렌즈 흐림 뒤, 필드 흐림 앞에 둔다. */
export const STUDIO_FILTER_GALLERY_IRIS_BLUR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [irisBlur];
