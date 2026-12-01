/**
 * 필터 갤러리 · 필드 흐림(`blur.field`) — 그림 위 핀마다 흐림 값을 정하면 그 사이가 이어서 바뀌는 흐림.
 *
 * Photopea 설명서 "Blur Gallery Filter"(https://www.photopea.com/learn/blur-gallery — Field Blur: 흐림 값을 가진 점 하나이고,
 * 흐림 값이 다른 점을 여러 개 두면 고급 흐림이 된다. 점 하나면 그림 전체가 같은 값으로 흐려진다)의 공개 설명을 기능 설명으로 삼아
 * 새로 구현했다. 캔버스 위 조절점 대신 핀 수(1~3)와 핀마다 위치(%)·흐림(px)을 슬라이더로 받는다.
 *   - 픽셀마다 반경 = Σ wᵢ·흐림ᵢ ÷ Σ wᵢ, wᵢ = 1 ÷ (dᵢ² + ε) 인 역거리 제곱 가중(Shepard 보간)이다. 거리 d 는 짧은 변을 1 로 둔
 *     값이라 그림 비율과 상관없이 같은 모양이고, 핀 위 픽셀은 그 핀의 흐림에 거의 그대로 닿는다. 가중 방식은 여기서 정했다.
 *   - 흐림은 아이리스 흐림과 같은 공용 커널(studio-filter-gallery-variable-blur.ts — 누적합 표 상자 평균 세 번, 알파를 곱한 평면)로
 *     흐린다. 무작위성은 없고, 흐림은 문서 px 이라 context.scale 을 곱한다.
 *
 * cost 10 은 2026-12-01 실측이다(문서 3절 방법, 512² 사진형 그림 기본값 약 8.6단위 × 1.15 = 9.9). 핀 수·흐림 값과 상관없이
 * 약 7.3~8.6단위라 실측 모델은 두지 않았다.
 */
import {
  paramChoices,
  paramSelect,
  paramSlider,
  readSelect,
  readSlider,
} from "./studio-filter-gallery-param-specs";
import { applyStudioGalleryVariableBlur, studioGalleryBoxHalfWidth } from "./studio-filter-gallery-variable-blur";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const PIN_COUNTS = [["1", "1개(전체 고르게)"], ["2", "2개"], ["3", "3개"]] as const;
type FieldBlurPinCount = (typeof PIN_COUNTS)[number][0];

const FB_PINS = paramSelect<FieldBlurPinCount>("pins", "핀 수", paramChoices(...PIN_COUNTS), "2");
const FB_PIN_PARAMS = [
  [paramSlider("pin1X", "핀 1 X", 0, 100, 25, "%"), paramSlider("pin1Y", "핀 1 Y", 0, 100, 60, "%"), paramSlider("pin1Blur", "핀 1 흐림", 0, 100, 0, "px")],
  [paramSlider("pin2X", "핀 2 X", 0, 100, 75, "%"), paramSlider("pin2Y", "핀 2 Y", 0, 100, 40, "%"), paramSlider("pin2Blur", "핀 2 흐림", 0, 100, 20, "px")],
  [paramSlider("pin3X", "핀 3 X", 0, 100, 50, "%"), paramSlider("pin3Y", "핀 3 Y", 0, 100, 10, "%"), paramSlider("pin3Blur", "핀 3 흐림", 0, 100, 10, "px")],
] as const;

/** 핀 위 거리 0 에서 가중이 무한히 커지지 않게 더하는 값(짧은 변 1 기준 거리², 약 0.3% 거리). */
const DISTANCE_EPSILON = 1e-5;

const fieldBlur: StudioFilterGalleryEffectDef = {
  id: "blur.field",
  category: "blur",
  label: "필드 흐림",
  description: "핀마다 흐림 값을 정하면 그 사이가 자연스럽게 이어지며 흐려져요. 핀이 하나면 그림 전체가 고르게 흐려져요.",
  references: ["Photopea · 흐림 갤러리 필드 흐림(Blur Gallery: Field Blur)"],
  params: [FB_PINS, ...FB_PIN_PARAMS.flat()],
  cost: 10,
  apply(image, params, context) {
    const { width, height } = image;
    const count = width * height;
    if (count === 0) return;
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const side = Math.min(width, height);
    const pins = FB_PIN_PARAMS.slice(0, Number(readSelect(params, FB_PINS))).map(([pinX, pinY, pinBlur]) => ({
      x: (readSlider(params, pinX) / 100) * width,
      y: (readSlider(params, pinY) / 100) * height,
      blur: readSlider(params, pinBlur) * scale,
    }));
    if (pins.every((pin) => pin.blur <= 0)) return;
    const halfWidths = new Float32Array(count);
    if (pins.length === 1) {
      halfWidths.fill(studioGalleryBoxHalfWidth(pins[0]!.blur));
    } else {
      for (let y = 0, index = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1, index += 1) {
          let weighted = 0, total = 0;
          for (const pin of pins) {
            const dx = (x + 0.5 - pin.x) / side, dy = (y + 0.5 - pin.y) / side;
            const weight = 1 / (dx * dx + dy * dy + DISTANCE_EPSILON);
            weighted += weight * pin.blur;
            total += weight;
          }
          halfWidths[index] = studioGalleryBoxHalfWidth(weighted / total);
        }
      }
    }
    applyStudioGalleryVariableBlur(image, halfWidths);
  },
};

/** 필드 흐림(분류 blur). 등록부가 아이리스 흐림 뒤, 움직임·방사·회전 흐림 앞에 둔다. */
export const STUDIO_FILTER_GALLERY_FIELD_BLUR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [fieldBlur];
