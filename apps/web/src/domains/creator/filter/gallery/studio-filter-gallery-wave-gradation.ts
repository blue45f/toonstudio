/**
 * 필터 갤러리 · 파형 그라데이션(`render.wave-gradation`) — 두 색 사이를 되풀이하는 물결 그라데이션을 만들어 합성한다.
 *
 * ibisPaint X 공개 강좌의 기능 설명만 보고 새로 구현했다(다른 프로그램의 코드·상수·프리셋은 쓰지 않았다).
 *   - "Filter (Draw): Parallel Gradation"(https://ibispaint.com/lecture/index.jsp?no=72): 대비와 개수를 조절해 고른 그라데이션이나
 *     줄무늬를 만들고, 슬라이더로 파장(Wave Length)·각도 등을 정한다.
 *   - "Filter (Draw): Concentric Gradation"(https://ibispaint.com/lecture/index.jsp?no=73): 개수·대비로 모양을 바꾸고 시작 위치
 *     손잡이로 중심을 옮긴다.
 *   - "Filter (Draw): Radial Line Gradation"(https://ibispaint.com/lecture/index.jsp?no=74): 대비와 개수로 모양을 바꾼다.
 * 강좌는 범위·기본값과 파형 식을 밝히지 않아 아래 식과 범위는 여기서 정했다.
 *
 * - 위치 s(주기 단위): 평행선은 중심을 지나 각도 방향으로 잰 거리 / 파장, 동심원은 중심까지 거리 / 파장, 방사선은 중심 둘레 각도
 *   × 방사선 수 / 2π(각도만큼 돌린다). 위상은 s 를 한 바퀴 = 360° 만큼 민다. 중심은 그림 크기에 대한 % 다.
 * - 값 t = ½ − ½ cos 2πs 는 색 1(t = 0)과 색 2(t = 1) 사이의 매끈한 사인 그라데이션이다. 대비 c(0~1)는 ½ 둘레를 G^c 배로
 *   늘린다. G = 1 / (π × 주기 변화율) 는 경계가 정확히 1px 이 되는 배율이라, 0 이면 사인 물결, 100 이면 1px 경계의 두 색
 *   줄무늬이고, 그 사이는 파장과 상관없이 칸마다 경계 폭이 로그 눈금으로 고르게 좁아진다(배율을 따로 정하고 G 로 자르면 짧은
 *   파장에서 위쪽 칸들이 같은 그림이 된다).
 * - 계단 방지: 한 픽셀 폭에 걸친 코사인의 상자 필터 평균은 cos × sinc(주기 변화율) 이라, 주기가 2px 보다 짧아지면(방사선의 중심
 *   부근) 줄이 두 색의 중간으로 녹는다.
 * - 합성: 렌더 계열과 같은 합성 방식(바꾸기·곱하기·스크린·오버레이·소프트 라이트)으로 원본 RGB 위에 섞고 알파는 그대로 둔다.
 *   그래서 무늬는 그림이 있는 곳(알파 > 0)에만 보이고, 투명 픽셀의 숨은 RGB 는 바뀌지 않는다.
 * 파장은 문서 px 이라 context.scale 을 곱해 이미지 px 로 쓴다(엔진은 지금 1 을 넘긴다). 무작위성이 없어 결과는 시드와 무관하다.
 *
 * cost 는 2026-11-29 실측이다(문서 3절 방법): 512² 사진형 그림(불투명·투명 섞임) 기본값 시간에, 같은 실행에서 번갈아 잰 실측 보정
 * 효과 15종(cost = 실측 × 1.15)의 cost/시간 중앙값을 곱해 같은 기준으로 맞췄다(15회 중앙값을 세 번 잰 중앙값 약 1.19 → 1.2).
 * 방사선(약 1.6배)·합성 방식(오버레이·소프트 라이트 약 1.3배)의 배율은 실측 표(studio-filter-gallery-measured-cost)가 맡는다.
 */
import { clamp01 } from "./studio-filter-gallery-kernel-utils";
import {
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  readColor,
  readSelect,
  readSlider,
} from "./studio-filter-gallery-param-specs";
import { BLEND, blendPixel } from "./studio-filter-gallery-render";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const WG_TYPE = paramSelect(
  "type",
  "종류",
  paramChoices(["parallel", "평행선"], ["concentric", "동심원"], ["radial", "방사선"]),
  "parallel",
);
const WG_WAVELENGTH = paramSlider("wavelength", "파장", 2, 400, 48, "px");
const WG_COUNT = paramSlider("count", "방사선 수", 1, 72, 12);
const WG_CONTRAST = paramSlider("contrast", "대비", 0, 100, 0, "%");
const WG_PHASE = paramSlider("phase", "위상", 0, 360, 0, "°");
const WG_ANGLE = paramSlider("angle", "각도", 0, 360, 45, "°");
const WG_CENTER_X = paramSlider("centerX", "중심 X", 0, 100, 50, "%");
const WG_CENTER_Y = paramSlider("centerY", "중심 Y", 0, 100, 50, "%");
const WG_COLOR1 = paramColor("color1", "색 1", "#000000");
const WG_COLOR2 = paramColor("color2", "색 2", "#ffffff");

const TAU = 2 * Math.PI;

/**
 * 위치 s(주기 단위)에서 그라데이션 값 t = clamp(½ − amplitude × cos 2πs)(0 = 색 1, 1 = 색 2)의 진폭. rate 는 한 픽셀에 바뀌는
 * 주기 수, contrast 는 0~1 이다. 한 픽셀 상자에 걸친 cos 평균은 cos × sinc(rate) 이고(rate ≥ 1 이면 0), ½ 둘레를 늘리는 배율은
 * 경계가 정확히 1px 이 되는 배율 1 / (π × rate)(사인 기울기의 최댓값이 π × rate 다)의 contrast 제곱이다. 그래서 대비 0 은 사인,
 * 100 은 1px 경계의 줄무늬이고, 그 사이는 파장과 상관없이 칸마다 경계 폭이 고르게(로그 눈금으로) 좁아진다.
 */
function waveAmplitude(rate: number, contrast: number): number {
  const width = Math.min(1, rate);
  const attenuation = width < 1e-6 ? 1 : Math.sin(Math.PI * width) / (Math.PI * width);
  const gain = contrast > 0 ? Math.pow(Math.max(1, 1 / (Math.PI * Math.max(rate, 1e-9))), contrast) : 1;
  return 0.5 * attenuation * gain;
}

const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

const waveGradation: StudioFilterGalleryEffectDef = {
  id: "render.wave-gradation",
  category: "render",
  label: "파형 그라데이션",
  description:
    "두 색 사이를 되풀이하는 물결 그라데이션을 평행선·동심원·방사선 모양으로 만들어 합성하며, 대비를 올리면 또렷한 줄무늬가 됩니다.",
  references: [
    "ibisPaint X · 평행 그라데이션(Parallel Gradation)",
    "ibisPaint X · 동심원 그라데이션(Concentric Gradation)",
    "ibisPaint X · 방사선 그라데이션(Radial Line Gradation)",
  ],
  params: [
    WG_TYPE, WG_WAVELENGTH, WG_COUNT, WG_CONTRAST, WG_PHASE, WG_ANGLE, WG_CENTER_X, WG_CENTER_Y, WG_COLOR1, WG_COLOR2,
    BLEND.spec,
  ],
  cost: 1.2,
  apply(image, params, context) {
    const { width, height, data } = image;
    const type = readSelect(params, WG_TYPE);
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const wavelength = Math.max(1, readSlider(params, WG_WAVELENGTH) * scale);
    const count = Math.max(1, Math.round(readSlider(params, WG_COUNT)));
    const contrast = readSlider(params, WG_CONTRAST) / 100;
    const phase = readSlider(params, WG_PHASE) / 360;
    const angle = (readSlider(params, WG_ANGLE) * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const centerX = (readSlider(params, WG_CENTER_X) / 100) * width, centerY = (readSlider(params, WG_CENTER_Y) / 100) * height;
    const [r1, g1, b1] = readColor(params, WG_COLOR1), [r2, g2, b2] = readColor(params, WG_COLOR2);
    const mode = BLEND.read(params);
    // 평행선·동심원은 주기 변화율이 어디서나 1/파장이라 진폭을 한 번만 구한다.
    const linearRate = 1 / wavelength, linearAmplitude = waveAmplitude(linearRate, contrast);
    for (let y = 0, offset = 0; y < height; y += 1) {
      const dy = y + 0.5 - centerY;
      for (let x = 0; x < width; x += 1, offset += 4) {
        if (data[offset + 3] === 0) continue;
        const dx = x + 0.5 - centerX;
        let position: number, amplitude = linearAmplitude;
        if (type === "parallel") {
          position = (dx * cos + dy * sin) * linearRate;
        } else if (type === "concentric") {
          position = Math.sqrt(dx * dx + dy * dy) * linearRate;
        } else {
          // 반지름 r 에서 한 픽셀은 각도 1/r 라디안이라 주기 변화율은 방사선 수 / (2πr) 다.
          const radius = Math.max(1e-6, Math.sqrt(dx * dx + dy * dy));
          position = (count * (Math.atan2(dy, dx) - angle)) / TAU;
          amplitude = waveAmplitude(count / (TAU * radius), contrast);
        }
        const t = clamp01(0.5 - amplitude * Math.cos(TAU * (position - phase)));
        blendPixel(data, offset, mode, mix(r1, r2, t), mix(g1, g2, t), mix(b1, b2, t));
      }
    }
  },
};

/** 파형 그라데이션 효과(분류 render). 등록부가 렌더 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_WAVE_GRADATION_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [waveGradation];
