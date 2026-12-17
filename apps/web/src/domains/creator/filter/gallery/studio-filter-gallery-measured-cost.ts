/**
 * 매개변수에 따라 작업량이 크게 달라지는 효과의 실측 costFor.
 *
 * 2026-11-29 실측: 512² 사진형 그림(불투명·투명 섞임)에서 기본값과, 슬라이더 양 끝·선택지·토글을 하나씩 바꾼 값, 모두 최소·
 * 모두 최대로 둔 값을 잰 시간(1 단위 ≈ 50ns/px)을 기본값 대비 배율로 적었다. 어느 변형이 선언 cost 의 1.5배(1 단위 이상)를
 * 넘은 효과만 둔다.
 *
 * - 슬라이더는 양 끝·기본값 사이를 선형 보간하고, 선택지·토글은 배율 표를 쓴다. 기본값보다 가벼운 배율은 1 로 올린다
 *   (예산은 넉넉히 잡는 편이 안전하다). 매개변수의 배율을 곱한 값 P 로 cost × (1 + (P − 1) × interaction) 을 낸다.
 * - interaction 은 모두 최대로 둔 측정이 곱보다 클 때(매개변수끼리 서로 무겁게 만들 때) 그 측정에 맞추는 보정이다.
 *   기본값에서는 P = 1 이라 cost 를 그대로 낸다.
 * - 효과 정의에 costFor 가 이미 있으면 그것을 쓴다.
 * - 알려진 빈틈: 프랙털 julia 에서 픽셀 대부분이 반복 한도까지 도는 장면(예: c = −0.75, 반복 512, 확대 4)은 반복 1회당 약
 *   0.06 단위라 33 단위 안팎까지 오른다(표는 약 7.4). 같은 반복 수라도 c 에 따라 1.6~33 단위로 갈려 매개변수별 배율 곱으로는
 *   잡히지 않고, 최악으로 묶으면 가벼운 장면을 9~19배 넘게 잡아 큰 그림에서 지금은 1초 안에 끝나는 julia 를 거부한다. 최악
 *   장면도 작업량 한도 안(약 22.8초, Worker 시간 제한 30초)이라 그대로 둔다. 고친다면 같은 장면의 16×16 탈출 시간 표본으로
 *   평균 반복 수를 어림해 max(표 값, 1.6 + 0.06 × 평균 반복)을 쓰는 방식이 맞다.
 */
import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

export interface StudioFilterGalleryMeasuredCostModel {
  /** 슬라이더 키 → (값, 배율) 점들(값이 커지는 순서). */
  readonly sliders?: Readonly<Record<string, readonly (readonly [number, number])[]>>;
  /** 선택 키 → 선택지 값 → 배율(없는 선택지는 1). */
  readonly selects?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** 토글 키 → 기본값과 반대일 때의 배율. */
  readonly toggles?: Readonly<Record<string, number>>;
  readonly interaction?: number;
}

export const STUDIO_FILTER_GALLERY_MEASURED_COST_MODELS: Readonly<Record<string, StudioFilterGalleryMeasuredCostModel>> = {
  "noise.pick": { sliders: { repeat: [[1, 1], [10, 8.78]] }, interaction: 1.23 },
  "noise.hurl": { sliders: { randomization: [[1, 1], [20, 1], [100, 2.06]], repeat: [[1, 1], [10, 9.69]] } },
  "noise.slur": { sliders: { repeat: [[1, 1], [10, 9.95]] } },
  "noise.hsv-noise": { sliders: { holdness: [[1, 1], [2, 1], [8, 1.98]], hue: [[0, 1], [8, 1], [180, 1.13]] } },
  "decor.jigsaw": {
    sliders: {
      tilesX: [[1, 1], [6, 1], [40, 2.32]],
      tilesY: [[1, 1], [4, 1], [40, 2.47]],
      bevelWidth: [[0, 1], [3, 1], [20, 2.38]],
      highlight: [[0, 1], [50, 1], [100, 1.08]],
    },
    selects: { style: { square: 1.09 } },
  },
  "color.quantize": { sliders: { colors: [[2, 1], [16, 1], [256, 3.66]] }, toggles: { dither: 1.84 } },
  "color.km7-pigment-harmonizer": { selects: { harmonyMode: { "complementary-shadow": 2.18, "split-warm-cool": 2.15 } } },
  "artistic.cubism": { sliders: { tileSize: [[2, 2.03], [10, 1], [100, 1]] } },
  "blur.symmetric-nearest-neighbor": { sliders: { radius: [[1, 1], [3, 1], [6, 3.42]] } },
  // 조각: 사본이 많고 멀리 밀수록 캐시를 벗어나는 탭이 늘어 둘을 함께 키우면 곱보다 무겁다(사본 16·거리 100 실측 약 3.1~4배).
  "pixelate.fragment": { sliders: { count: [[2, 1], [4, 1], [16, 2.49]], distance: [[1, 1], [4, 1], [100, 1.12]] }, interaction: 1.4 },
  "render.fractal": {
    sliders: {
      zoom: [[0.5, 1], [1, 1], [100, 1.82]],
      iterations: [[16, 1], [96, 1], [512, 1.21]],
      juliaImag: [[-1, 1.07], [0.156, 1], [1, 1.03]],
    },
    selects: {
      type: { julia: 1.44 },
      palette: { rainbow: 1.06 },
      blend: { multiply: 1.21, screen: 1.19, overlay: 1.26, "soft-light": 1.23 },
    },
    interaction: 1.82,
  },
  "edge.image-gradient": { selects: { output: { direction: 3.84, both: 3.68 } } },
  // 반짝임: 기준을 내리면 광원 상한이 늘고(50% 에서 약 6.2배) 빛살 수만큼 그린다. 256²·512² 실측 최악(기준 50 약 2.0배, 빛살 16 약
  // 2.2배, 둘 다 약 4.0배, 빛살 4px 약 1.15배)에 맞춘다.
  "light.sparkle": {
    sliders: {
      threshold: [[50, 2], [60, 1.6], [80, 1.3], [92, 1], [100, 1]],
      spikePoints: [[2, 1], [4, 1], [8, 1.2], [16, 2.2]],
      spikeLength: [[1, 1.15], [4, 1.15], [8, 1], [100, 1]],
    },
  },
  "render.sinus": {
    sliders: { xScale: [[0.1, 1], [15, 1], [100, 1.14]], yScale: [[0.1, 1], [15, 1], [100, 1.06]], complexity: [[0, 1], [1, 1], [15, 1.21]] },
    selects: { blend: { multiply: 1.19, screen: 1.29, overlay: 1.43, "soft-light": 1.41 } },
  },
  "render.voronoi": {
    sliders: { cellSize: [[4, 1.62], [32, 1], [200, 1]], borderWidth: [[0, 1], [10, 1.19]] },
    selects: { colorMode: { distance: 1.11 }, metric: { manhattan: 1.07, chebyshev: 1.12 }, blend: { overlay: 1.1, "soft-light": 1.06 } },
  },
  "sketch.water-paper": { sliders: { fiberLength: [[3, 1], [15, 1], [50, 2.14]] } },
  "distort.dents": { sliders: { scale: [[1, 1.04], [25, 1], [200, 1.06]], roughness: [[0, 1.03], [10, 1], [100, 1.83]] } },
  // 아래 셋은 2026-11-29 에 더한 효과다(512² 사진형 그림, 15회 중앙값을 세 번 잰 중앙값). 곱이 겹친 변형의 측정보다 커서 상호작용
  // 보정은 두지 않았다(측정: 색 바꾸기 모두 최대 약 1.8배, 방사선 72개·대비 100·소프트 라이트 약 2.1배, 육각형 + 간격 2 약 1.7배).
  // 색 바꾸기: 기준 색마다 거리 계산이 늘고, 허용 범위·경계 부드러움을 넓히면 HSL 로 옮길 픽셀이 는다.
  "color.replace-color": {
    sliders: {
      count: [[1, 1], [2, 1.16], [3, 1.52], [4, 1.67], [5, 1.87]],
      fuzziness: [[0, 1], [20, 1], [50, 1.4], [100, 1.4]],
      falloff: [[0, 1], [15, 1], [50, 1.49], [100, 1.55]],
    },
  },
  // 파형 그라데이션: 방사선은 픽셀마다 atan2·sinc 를 구하고(방사선 72개·대비 100 이면 대비 거듭제곱까지 약 1.1배 더), 오버레이·
  // 소프트 라이트 합성은 채널마다 계산이 더 있다.
  "render.wave-gradation": {
    sliders: { count: [[1, 1], [12, 1], [72, 1.05]], contrast: [[0, 1], [100, 1.06]] },
    selects: { type: { concentric: 1.07, radial: 1.63 }, blend: { multiply: 1.17, screen: 1.14, overlay: 1.27, "soft-light": 1.3 } },
  },
  // 그라데이션 칠하기: 오버레이·소프트 라이트 합성은 채널마다 계산이 더 있고, 원·타원은 제곱근, 반전은 삼각파, 중간 마디는
  // 구간 나누기, 100% 아래 불투명도는 원본과 한 번 더 섞는다(2026-12-03 실측, 기본값 대비).
  // 2026-12-10 에 칠 범위·중간 마디 2·3·물감처럼 섞기를 더하고 다시 쟀다(45회 중앙값을 여섯 번 잰 중앙값, 기본값 대비). 저장된
  // 스택의 작업량이 바뀌지 않도록 효과의 cost(0.8)와 옛 매개변수의 배율은 그대로 두고, 새 매개변수의 배율만 저마다 잰 배율 이상으로
  // 더한다. "투명한 곳까지"는 투명한 픽셀도 칠하고 반투명 픽셀에 레이어 합성식을 써 약 1.18배(1.16~1.21), "물감처럼 섞기"는 색
  // 표의 두 칸을 읽어 보간해 약 1.05배(1.02~1.08)라 넉넉히 1.3·1.1 을 둔다. 중간 마디 2·3 은 하나씩 켜면 약 1.10·1.09배라 각
  // 1.1 이다(셋을 다 켜도 약 1.1배라 세 배율의 곱 1.27 은 넉넉하다). 마디 2·3 의 불투명도는 100% 아래면 약 1.05·1.07배라 같은 1.1
  // 이고, 마디가 꺼져 있어도 곱한다(넉넉한 쪽). "그라데이션만 남기기"는 합성을 건너뛰어 기본값보다 가벼우므로(약 0.6배) 1 로
  // 둔다(합성 방식 배율은 그대로 곱해져 넉넉하다).
  "render.gradient": {
    sliders: {
      opacity1: [[0, 1.1], [99, 1.1], [100, 1]],
      opacity2: [[0, 1.1], [99, 1.1], [100, 1]],
      opacity3: [[0, 1.1], [99, 1.1], [100, 1]],
      opacity4: [[0, 1.1], [99, 1.1], [100, 1]],
      opacity5: [[0, 1.1], [99, 1.1], [100, 1]],
    },
    selects: {
      blend: { multiply: 1.26, screen: 1.23, overlay: 1.44, "soft-light": 1.51 },
      shape: { circle: 1.04, ellipse: 1.04 },
      edge: { reverse: 1.08 },
      coverage: { over: 1.3 },
    },
    toggles: { middle: 1.05, middle2: 1.1, middle3: 1.1, pigment: 1.1 },
  },
  // 비침 무늬: 원·육각형은 가까운 격자점 넷의 거리를 더하고, 간격이 아주 좁으면 두 띠가 함께 닿는 픽셀이 는다.
  // 렌즈 흐림: 표본 수 = 반경 × 3 + 6(12~64). 2026-11-30 실측 배율(기본 반경 10 대비).
  "blur.lens-bokeh": { sliders: { radius: [[1, 1], [10, 1], [15, 1.31], [31, 1.66], [60, 2.05]] } },
  "texture.sheer": {
    sliders: { spacing: [[2, 1.18], [12, 1], [200, 1]], thickness: [[1, 1], [25, 1], [70, 1.09], [100, 1.09]] },
    selects: { pattern: { circle: 1.44, hex: 1.7 } },
  },
  // 톤 지우기: 회색으로는 연결 성분 분류 뒤 측지 팽창(너비 우선 탐색)과 합 표 두 장의 상자 평균을 더한다(2026-11-30 실측, 기본
  // 흰색으로 대비 약 1.6~2.1배).
  "noise.remove-tones": { selects: { mode: { gray: 2.1 } } },
  // 전통 문양: 삼잎은 픽셀마다 선분 여섯 개(삼각형 변·무게중심에서 꼭짓점)의 거리를 재고, 무작위 색은 칸이 바뀔 때 해시 셋과
  // HSV 변환을 더한다. 2026-11-30 실측 배율(기본 청해파 대비). 다른 무늬·투명 바탕·색 바꾸기는 기본값보다 가볍거나 같다.
  "render.traditional-pattern": {
    selects: { pattern: { asanoha: 1.95 }, blend: { multiply: 1.21, screen: 1.18, overlay: 1.43, "soft-light": 1.33 } },
    toggles: { randomColors: 1.18 },
  },
};

function interpolate(points: readonly (readonly [number, number])[], value: number): number {
  const first = points[0]!, last = points[points.length - 1]!;
  if (value <= first[0]) return first[1];
  if (value >= last[0]) return last[1];
  for (let index = 1; index < points.length; index += 1) {
    const [x0, y0] = points[index - 1]!, [x1, y1] = points[index]!;
    if (value <= x1) return y0 + ((y1 - y0) * (value - x0)) / (x1 - x0);
  }
  return last[1];
}

/** 모델이 있는 효과에 실측 costFor 를 붙인다(이미 costFor 가 있거나 모델이 없으면 그대로 돌려준다). */
export function withStudioFilterGalleryMeasuredCost(effect: StudioFilterGalleryEffectDef): StudioFilterGalleryEffectDef {
  const model = STUDIO_FILTER_GALLERY_MEASURED_COST_MODELS[effect.id];
  if (!model || effect.costFor) return effect;
  const costFor = (params: StudioFilterGalleryParams): number => {
    let product = 1;
    for (const spec of effect.params) {
      const value = params[spec.key];
      if (spec.control === "slider") {
        const points = model.sliders?.[spec.key];
        if (points) product *= interpolate(points, typeof value === "number" && Number.isFinite(value) ? value : spec.default);
      } else if (spec.control === "select") {
        const ratios = model.selects?.[spec.key];
        if (ratios) product *= ratios[typeof value === "string" ? value : spec.default] ?? 1;
      } else if (spec.control === "toggle") {
        const ratio = model.toggles?.[spec.key];
        if (ratio !== undefined && (typeof value === "boolean" ? value : spec.default) !== spec.default) product *= ratio;
      }
    }
    return effect.cost * (1 + (Math.max(1, product) - 1) * (model.interaction ?? 1));
  };
  return { ...effect, costFor };
}

/** 실측 모델이 있는 효과 id(시험·문서용). */
export const STUDIO_FILTER_GALLERY_MEASURED_COST_IDS: readonly string[] = Object.keys(STUDIO_FILTER_GALLERY_MEASURED_COST_MODELS);
