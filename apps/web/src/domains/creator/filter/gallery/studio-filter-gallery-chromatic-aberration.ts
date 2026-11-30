/**
 * 필터 갤러리 · 색수차(chromatic aberration).
 *
 * Procreate 핸드북 "색수차"(원근: 초점·전환·감쇠, 이동: 방향·거리)와 ibisPaint 의 색수차(이동)·(확대) 필터(강좌 88 과 새 기능 안내
 * https://ibispaint.com/newFeature.jsp — 채널 이동은 이동·확대 두 종류이고 거리와 색 순서를 정한다)의 공개 기능 설명만으로 새로
 * 구현했다. 렌즈 색수차처럼 빨강과 파랑 평면을 서로 반대쪽으로 밀고 초록은 제자리에 둔다.
 *   - 이동: 빨강을 각도 방향으로 거리 px, 파랑을 반대쪽으로 같은 거리만큼 민다(그림 전체가 같은 양).
 *   - 확대: 중심에서 멀수록 많이 밀리는 방사형 이동이다. 빨강 표본은 중심 쪽으로 k, 파랑 표본은 바깥쪽으로 k 비율만큼 옮겨 읽으므로
 *     빨강 평면을 약 (1 + k) 배, 파랑 평면을 약 (1 − k) 배로 키운 것과 같다(k = 세기 × 4%). 세기의 부호가 색 순서다(음수면 파랑이
 *     바깥, 빨강이 안쪽).
 *   - 원근: 확대와 같은 방사형 이동에 맑은 영역과 전환을 더한다. 중심(초점)에서 감쇠 × 85% 반지름(초점~가장 먼 모서리 거리 기준)까지는
 *     효과가 없고, 전환이 효과가 시작되는 경계의 선명도다(0% 는 가장 먼 모서리까지 부드럽게 오르고, 100% 는 1.5px 안에서 또렷이
 *     시작한다). 경계 밖의 이동량은 확대처럼 초점에서의 거리에 비례한다.
 * 표본은 픽셀 중심 규약의 알파 가중(알파를 곱한) 쌍선형이고, 그림 밖은 가장자리 반복이다.
 * 알파 규칙: 빨강·초록·파랑 표본은 저마다 자기 자리의 알파(덮임)를 함께 가져온다. 결과 알파는 세 덮임 가운데 가장 큰 값이다. 덮이지
 * 않은 채널을 무엇으로 볼지는 "바탕" 이 정한다(직선 알파 한 픽셀로는 채널마다 다른 덮임을 바탕 없이 나타낼 수 없다).
 *   - 종이(기본): 덮이지 않은 채널은 흰 종이다. 잉크가 채널 c 에서 빼는 빛 (255 × 덮임_c − 값_c × 덮임_c) 을 흰 바탕 위에서 그대로
 *     재현하도록 색 = 255 − 뺀 빛 ÷ 결과 알파로 둔다. 투명 바탕 선화(검은 선)는 한쪽이 빨강, 반대쪽이 청록 테두리가 되고 색 잉크도
 *     검은 겹선이 생기지 않는다. 흰 바탕과 합칠 때 맞는 모형이다.
 *   - 빛: 덮이지 않은 채널은 빛이 없다(검정). 색 = (그 채널 값 × 그 채널 덮임) ÷ 결과 알파다. 검은 바탕 위 빛·발광 그림에 맞고,
 *     투명 바탕 위 검은 선은 색 테두리 대신 어두운 겹선이 된다.
 * 불투명한 그림은 두 바탕 모두 결과가 같고(반올림 차이뿐) 알파도 그대로다. 알파가 0 인 표본의 숨은 RGB 는 덮임 0 을 곱하므로 쓰이지
 * 않고, 세 덮임이 모두 0 인 픽셀은 건드리지 않는다.
 * 크기 매개변수(이동 거리)는 문서 px 이고 context.scale 로 이미지 px 로 바꾼다. 무작위성은 없다.
 */
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryContext, StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const CA_MODE = paramSelect("mode", "방식", paramChoices(["perspective", "원근"], ["zooming", "확대"], ["moving", "이동"]), "perspective");
const CA_STRENGTH = paramSlider("strength", "세기", -100, 100, 25, "%");
const CA_CENTER_X = paramSlider("centerX", "중심 X", 0, 100, 50, "%");
const CA_CENTER_Y = paramSlider("centerY", "중심 Y", 0, 100, 50, "%");
const CA_TRANSITION = paramSlider("transition", "전환", 0, 100, 0, "%");
const CA_FALLOFF = paramSlider("falloff", "감쇠", 0, 100, 0, "%");
const CA_ANGLE = paramSlider("angle", "각도", 0, 360, 0, "°");
const CA_DISTANCE = paramSlider("distance", "거리", 0, 100, 4, "px");
const CA_BACKDROP = paramSelect("backdrop", "바탕", paramChoices(["paper", "종이(흰색)"], ["light", "빛(검은색)"]), "paper");

/** 세기 100% 에서 빨강·파랑 표본을 옮기는 비율(초점에서의 거리 대비). 512² 가운데 초점이면 모서리에서 약 14px, 기본 25% 면 약 3.6px 이다. */
const MAX_ZOOM = 0.04;
/** 감쇠 100% 의 맑은 영역 반지름(초점~가장 먼 모서리 거리 대비). 정사각 그림 가운데 초점이면 네 모서리 근처에만 효과가 남는다. */
const MAX_CLEAR = 0.85;
/** 전환 100% 에서 효과가 시작되는 경계의 폭(px). 계단이 지지 않게 1px 남짓은 남긴다. */
const HARD_EDGE_PX = 1.5;

/**
 * (x, y)(픽셀 중심 = i + 0.5)의 쌍선형 표본에서 channel 값 × 알파의 가중합과 알파(0~255)를 sample[0]·sample[1] 에 쓴다.
 * 좌표를 픽셀 중심 범위로 묶어 그림 밖은 가장자리 반복이다. 표본 위치가 픽셀 중심이면 가중치가 정확히 (1, 0, 0, 0) 이라 원본
 * 값을 그대로 낸다.
 */
function samplePremultiplied(
  source: Uint8ClampedArray, width: number, height: number, x: number, y: number, channel: number, sample: Float64Array,
): void {
  const fx = x - 0.5 < 0 ? 0 : x - 0.5 > width - 1 ? width - 1 : x - 0.5;
  const fy = y - 0.5 < 0 ? 0 : y - 0.5 > height - 1 ? height - 1 : y - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = x0 + 1 < width ? x0 + 1 : x0, y1 = y0 + 1 < height ? y0 + 1 : y0;
  const tx = fx - x0, ty = fy - y0;
  const o00 = (y0 * width + x0) * 4, o10 = (y0 * width + x1) * 4, o01 = (y1 * width + x0) * 4, o11 = (y1 * width + x1) * 4;
  const a00 = source[o00 + 3] * (1 - tx) * (1 - ty), a10 = source[o10 + 3] * tx * (1 - ty);
  const a01 = source[o01 + 3] * (1 - tx) * ty, a11 = source[o11 + 3] * tx * ty;
  sample[0] = source[o00 + channel] * a00 + source[o10 + channel] * a10 + source[o01 + channel] * a01 + source[o11 + channel] * a11;
  sample[1] = a00 + a10 + a01 + a11;
}

/** 원근 방식의 효과 가중(0~1): 맑은 영역 반지름 clear 부터 폭 ramp 동안 smoothstep 으로 오른다(반지름은 가장 먼 모서리 = 1). */
function perspectiveWeight(radius: number, clear: number, ramp: number): number {
  const t = (radius - clear) / ramp;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

function applyChromaticAberration(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  const mode = readSelect(params, CA_MODE);
  const paper = readSelect(params, CA_BACKDROP) === "paper";
  const { width, height, data } = image;
  let shiftX = 0, shiftY = 0, zoom = 0, centerX = 0, centerY = 0, farthest = 1, clear = 0, ramp = 1;
  if (mode === "moving") {
    const documentScale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const distance = readSlider(params, CA_DISTANCE) * documentScale;
    if (distance <= 0) return;
    const angle = (readSlider(params, CA_ANGLE) * Math.PI) / 180;
    shiftX = distance * Math.cos(angle);
    shiftY = distance * Math.sin(angle);
  } else {
    zoom = (readSlider(params, CA_STRENGTH) / 100) * MAX_ZOOM;
    if (zoom === 0) return;
    centerX = (readSlider(params, CA_CENTER_X) / 100) * width;
    centerY = (readSlider(params, CA_CENTER_Y) / 100) * height;
    farthest = Math.max(
      Math.hypot(centerX, centerY), Math.hypot(width - centerX, centerY),
      Math.hypot(centerX, height - centerY), Math.hypot(width - centerX, height - centerY), 1,
    );
    if (mode === "perspective") {
      clear = (readSlider(params, CA_FALLOFF) / 100) * MAX_CLEAR;
      // 전환 0% 는 맑은 영역 끝에서 가장 먼 모서리까지 오르고, 100% 는 HARD_EDGE_PX 안에서 오른다. 그 사이를 선형으로 이어 전환 칸마다
      // 경계 폭이 달라진다(가장 짧은 폭으로 자르면 99%·100% 가 같은 그림이 된다).
      const hardness = readSlider(params, CA_TRANSITION) / 100, shortest = HARD_EDGE_PX / farthest;
      ramp = shortest + (1 - hardness) * Math.max(0, 1 - clear - shortest);
    }
  }
  const source = data.slice();
  const red = new Float64Array(2), blue = new Float64Array(2);
  for (let y = 0; y < height; y += 1) {
    const py = y + 0.5;
    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5;
      // 빨강 표본은 p − 이동, 파랑 표본은 p + 이동에서 읽는다(빨강 평면이 +이동, 파랑 평면이 −이동 쪽으로 밀린다).
      if (mode !== "moving") {
        const dx = px - centerX, dy = py - centerY;
        const amount = mode === "perspective" ? zoom * perspectiveWeight(Math.sqrt(dx * dx + dy * dy) / farthest, clear, ramp) : zoom;
        shiftX = amount * dx;
        shiftY = amount * dy;
      }
      samplePremultiplied(source, width, height, px - shiftX, py - shiftY, 0, red);
      samplePremultiplied(source, width, height, px + shiftX, py + shiftY, 2, blue);
      const offset = (y * width + x) * 4;
      const greenAlpha = source[offset + 3];
      const alpha = Math.max(red[1], greenAlpha, blue[1]);
      if (alpha <= 0) continue;
      if (paper) {
        // 흰 종이 위에서 잉크가 채널마다 빼는 빛을 결과 알파 하나로 재현한다(불투명이면 원래 값과 같다).
        data[offset] = 255 - (255 * red[1] - red[0]) / alpha;
        data[offset + 1] = 255 - (greenAlpha * (255 - source[offset + 1])) / alpha;
        data[offset + 2] = 255 - (255 * blue[1] - blue[0]) / alpha;
      } else {
        data[offset] = red[0] / alpha;
        data[offset + 1] = (source[offset + 1] * greenAlpha) / alpha;
        data[offset + 2] = blue[0] / alpha;
      }
      data[offset + 3] = alpha;
    }
  }
}

/**
 * 작업량(cost 1 단위 ≈ 픽셀당 50ns). 픽셀마다 쌍선형 표본 둘이고, 원근은 거리·가중 계산이 조금 더 든다. 2026-11-30 512² 사진형
 * 그림·투명 바탕 모양 그림에서, 같은 라운드에서 번갈아 잰 보정 효과(드라이 브러시·대칭 최근접 이웃, 둘 다 측정값 × 1.15)의 시간 비로
 * 단위를 정하면 방식·바탕과 상관없이 70~94ns, 짧은 앵커 기준 약 1.5~2.1 단위라 가장 무거운 값을 덮는 하나의 값을 쓴다.
 */
const CHROMATIC_ABERRATION_COST = 2.2;

const chromaticAberration: StudioFilterGalleryEffectDef = {
  id: "distort.chromatic-aberration",
  category: "distort",
  label: "색수차",
  description: "빨강·파랑 평면을 서로 반대쪽으로 밀어(초록은 제자리) 색이 갈라진 렌즈 테두리를 만들고 이동·확대·원근(맑은 영역·전환) 방식을 고릅니다. 투명 바탕에서는 덮이지 않은 채널을 흰 종이(기본) 또는 빛 없음(검정)으로 봅니다(알파는 세 채널 덮임 중 큰 값, 그림 밖은 가장자리 반복).",
  references: [
    "Procreate · 색수차(Chromatic Aberration)",
    "ibisPaint · 색수차(이동)·(확대)",
    "https://help.procreate.com/procreate/handbook/adjustments/chromatic-aberration",
    "https://ibispaint.com/lecture/index.jsp?no=88",
  ],
  params: [CA_MODE, CA_STRENGTH, CA_CENTER_X, CA_CENTER_Y, CA_TRANSITION, CA_FALLOFF, CA_ANGLE, CA_DISTANCE, CA_BACKDROP],
  cost: CHROMATIC_ABERRATION_COST,
  apply: applyChromaticAberration,
};

export const STUDIO_FILTER_GALLERY_CHROMATIC_ABERRATION_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [chromaticAberration];
