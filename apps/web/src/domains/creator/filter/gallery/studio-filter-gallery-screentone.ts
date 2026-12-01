/**
 * 필터 갤러리 · 스케치 · 망점 톤(`sketch.screentone`).
 *
 * 만화 원고의 스크린톤(망점)을 만든다. 공개 설명만 보고 새로 구현했다(범위·기본값·식은 여기서 정했다).
 *   - CLIP STUDIO PAINT 사용 설명서 [Screentones](https://help.clip-studio.com/en-us/manual_en/540_comic/Screentones.htm): 선수(인치당
 *     줄 수, 클수록 점이 작다)·농도·모양(원·사각·마름모·선·십자·타원·노이즈·별 등)·각도, 톤 패턴 옮기기. 장식 모양(하트·클로버·꽃 등)은
 *     없다.
 *   - ibisPaint X 강좌 [Screen Tone](https://ibispaint.com/lecture/index.jsp?no=29): 칠한 색의 진하기가 망점 농도가 된다(원본 명암).
 *   - 선수(lpi)와 해상도 기준(dpi)으로 망점 간격 = dpi / lpi 문서 px 를 정하고 context.scale 을 곱한다(갤러리는 문서 해상도를 받지
 *     않아 기준을 고른다).
 * 계산:
 *   - 진폭 변조(AM) 망점: 스크린을 각도만큼 돌린 좌표의 정사각 칸마다 점 함수(spot function) 값이 큰 곳부터 잉크를 채운다. 점 함수마다
 *     칸을 256×256 텍셀로 나눠 텍셀마다 "그 값보다 큰 텍셀 비율"(순위)을 매긴 격자를 모양마다 한 번 만들고, 순위 < 농도인 곳을
 *     잉크로 칠한다 — 어느 모양이든 잉크 넓이가 농도와 같다. 픽셀마다 4×4 부분 표본의 순위를 격자에서 읽어 덮임을 센다
 *     (안티에일리어싱, 17단계).
 *   - 원은 PostScript 유클리드 점(50% 에서 바둑판으로 넘어가 흰 구멍이 된다), 사각은 체비쇼프, 마름모는 맨해튼 거리, 타원은 가로로
 *     긴 점(가로로 먼저 이어져 사슬), 선은 칸 가로 띠, 십자·X 는 팔 굵기 1/3 의 더하기 모양(X 는 45° 돌림), 별은 다섯 갈래 별이다.
 *     모래는 칸과 상관없이 망점 간격의 1/5 크기 낟알마다 시드 해시를 순위로 써(빈도 변조) 고르게 흩어진다.
 *   - 농도: 원본 명암(알파를 곱한 휘도를 망점 간격의 0.35 배 반지름 상자로 흐려 1 − 휘도) × 농도, 고정 농도, 위→아래·왼쪽→오른쪽·가운데→바깥
 *     그라데이션(0 에서 농도까지).
 *   - 색: 잉크색(종이 색 위 잉크 색, 종이 투명이면 잉크 덮임만큼 알파), 원본 색 점(점은 흐린 원본 색), 풀컬러(CMYK 네 판을 C 15°·
 *     M 75°·Y 0°·K 45°(각도 45° 기준, 각도만큼 함께 돌림)로 따로 망점 쳐 종이 색에 겹쳐 찍음).
 *   - 각도는 화면 기준 반시계 방향(0° 가로, 90° 세로)이고, 위치는 망점 간격의 % 만큼 스크린을 민다. 알파가 0 인 픽셀은 건드리지 않는다.
 */
import { boxBlurPlane, hash2 } from "./studio-filter-gallery-kernel-utils";
import {
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  paramToggle,
  readColor,
  readSelect,
  readSlider,
  readToggle,
} from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const MODE = paramSelect("mode", "색", paramChoices(["ink", "잉크색"], ["original", "원본 색 점"], ["cmyk", "풀컬러(CMYK)"]), "ink");
const SHAPE = paramSelect(
  "shape",
  "망점 모양",
  paramChoices(
    ["round", "원"], ["square", "사각"], ["diamond", "마름모"], ["ellipse", "타원"], ["line", "선"],
    ["cross", "십자"], ["x", "X"], ["star", "별"], ["sand", "모래(노이즈)"],
  ),
  "round",
);
const LPI = paramSlider("lpi", "선수", 5, 150, 60, "lpi");
const DPI = paramSelect("dpi", "해상도 기준", paramChoices(["150", "150dpi"], ["300", "300dpi"], ["350", "350dpi"], ["600", "600dpi"]), "350");
const ANGLE = paramSlider("angle", "각도", 0, 179, 45, "°");
const SOURCE = paramSelect(
  "source",
  "농도 기준",
  paramChoices(
    ["luminance", "원본 명암"], ["flat", "고정"], ["vertical", "위→아래 그라데이션"],
    ["horizontal", "왼쪽→오른쪽 그라데이션"], ["radial", "가운데→바깥 그라데이션"],
  ),
  "luminance",
);
const DENSITY = paramSlider("density", "농도", 0, 100, 100, "%");
const OFFSET_X = paramSlider("offsetX", "위치 X", 0, 100, 0, "%");
const OFFSET_Y = paramSlider("offsetY", "위치 Y", 0, 100, 0, "%");
const INK = paramColor("ink", "잉크 색", "#1a1a1a");
const PAPER = paramColor("paper", "종이 색", "#ffffff");
const TRANSPARENT = paramToggle("transparentPaper", "종이 투명", false);

type Shape = (typeof SHAPE)["default"];
type SpotShape = Exclude<Shape, "sand">;

/** 점 함수: 칸 안 좌표 x, y ∈ [−1, 1) 에서 값이 큰 곳부터 잉크가 찬다. */
const SPOTS: Readonly<Record<SpotShape, (x: number, y: number) => number>> = {
  round: (x, y) => {
    const ax = Math.abs(x), ay = Math.abs(y);
    // PostScript 유클리드 점: 마름모 안은 가운데부터, 밖은 칸 모서리가 맨 나중(−1)이고 마름모 경계에서 두 식이 0 으로 이어진다.
    return ax + ay > 1 ? (ax - 1) ** 2 + (ay - 1) ** 2 - 1 : 1 - (x * x + y * y);
  },
  square: (x, y) => 1 - Math.max(Math.abs(x), Math.abs(y)),
  diamond: (x, y) => 1 - (Math.abs(x) + Math.abs(y)) / 2,
  ellipse: (x, y) => 1 - Math.hypot(x * 0.8, y * 1.25),
  line: (_x, y) => 1 - Math.abs(y),
  cross: (x, y) => plus(Math.abs(x), Math.abs(y)),
  x: (x, y) => plus(Math.abs(x + y) * Math.SQRT1_2, Math.abs(x - y) * Math.SQRT1_2),
  star: (x, y) => {
    const lobe = 0.5 + 0.5 * Math.cos(5 * Math.atan2(y, x) + Math.PI / 2);
    return 1 - Math.hypot(x, y) / (0.42 + 0.58 * lobe * lobe);
  },
};

/** 팔 굵기가 길이의 1/3 인 더하기 모양. */
function plus(ax: number, ay: number): number {
  return 1 - Math.max(3 * Math.min(ax, ay), Math.max(ax, ay));
}

/** 칸 하나를 RANK_GRID × RANK_GRID 칸으로 나눈 순위 격자. 망점 간격 120px 에서도 텍셀이 0.5px 안이다. */
const RANK_GRID = 256;
const RANK_GRIDS = new Map<SpotShape, Float32Array>();

/**
 * 모양의 순위 격자: 텍셀마다 "그 텍셀 점 함수 값보다 큰 텍셀의 비율"(0~1). 텍셀 안 자리를 결정적 해시로 흔들어 값이 겹치지 않게
 * 하고(선 모양처럼 한 축에만 기대는 점도) 정렬한 값에서 이분 탐색으로 순위를 매기므로, 순위 < 농도인 텍셀 비율이 농도와
 * 1/65536 안으로 같다. 모양마다 한 번만 만든다(256 KB).
 */
function rankGrid(shape: SpotShape): Float32Array {
  const cached = RANK_GRIDS.get(shape);
  if (cached) return cached;
  const spot = SPOTS[shape], count = RANK_GRID * RANK_GRID, values = new Float64Array(count);
  for (let j = 0, index = 0; j < RANK_GRID; j += 1) {
    for (let i = 0; i < RANK_GRID; i += 1, index += 1) {
      const x = ((i + 0.25 + 0.5 * hash2(i, j, 0x51)) / RANK_GRID) * 2 - 1, y = ((j + 0.25 + 0.5 * hash2(i, j, 0x52)) / RANK_GRID) * 2 - 1;
      values[index] = spot(x, y);
    }
  }
  const sorted = Float64Array.from(values).sort(), grid = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    // 오름차순에서 값이 처음 나오는 자리 below 를 찾아, 그보다 큰 값 수 = count − below − 1 (같은 값은 지터로 거의 없다).
    const value = values[index]!;
    let below = 0, above = count;
    while (below < above) {
      const middle = (below + above) >>> 1;
      if (sorted[middle]! < value) below = middle + 1;
      else above = middle;
    }
    grid[index] = (count - below - 0.5) / count;
  }
  RANK_GRIDS.set(shape, grid);
  return grid;
}

/** 덮임을 셀 4×4 부분 표본 자리(픽셀 중심 기준 px). */
const SUBSAMPLES = [-0.375, -0.125, 0.125, 0.375] as const;

/** 한 판(잉크 한 가지)의 스크린: 각도·간격·위치, 순위 격자와 4×4 부분 표본의 (u, v) 칸 단위 어긋남. */
interface Screen {
  readonly uX: number;
  readonly uY: number;
  readonly vX: number;
  readonly vY: number;
  readonly shiftU: number;
  readonly shiftV: number;
  readonly grid: Float32Array | null;
  readonly offsetU: Float64Array;
  readonly offsetV: Float64Array;
  readonly grain: number;
  readonly seed: number;
}

function screenFor(shape: Shape, period: number, angleDeg: number, shiftU: number, shiftV: number, seed: number): Screen {
  const angle = (angleDeg * Math.PI) / 180;
  // 화면 반시계 각도: y 가 아래로 자라는 픽셀 좌표에서 u 축 방향은 (cos, −sin) 이다. 칸 단위로 쓰려고 간격으로 나눈다.
  const uX = Math.cos(angle) / period, uY = -Math.sin(angle) / period, vX = Math.sin(angle) / period, vY = Math.cos(angle) / period;
  const offsetU = new Float64Array(16), offsetV = new Float64Array(16);
  let k = 0;
  for (const dy of SUBSAMPLES) {
    for (const dx of SUBSAMPLES) {
      offsetU[k] = dx * uX + dy * uY;
      offsetV[k] = dx * vX + dy * vY;
      k += 1;
    }
  }
  return {
    uX, uY, vX, vY, shiftU, shiftV, grid: shape === "sand" ? null : rankGrid(shape), offsetU, offsetV,
    grain: Math.max(1, Math.round(period / 5)), seed,
  };
}

/**
 * 농도 density(0~1)에서 픽셀의 잉크 덮임(0~1): 4×4 부분 표본 중 순위 < 농도 인 비율(순위 격자 최근접 텍셀). 부분 표본은 픽셀
 * 안에 고르게 놓여 평균 잉크 넓이가 농도와 같다(거리 어림 안티에일리어싱은 점이 픽셀보다 작거나 50% 바둑판 모서리에서 넓이를
 * 부풀려 농도가 최대 약 7% 어긋났다). 모래는 낟알이 픽셀 경계에 맞춰져 픽셀마다 하나다.
 */
function inkCoverage(screen: Screen, px: number, py: number, density: number): number {
  if (density <= 0) return 0;
  if (density >= 1) return 1;
  const grid = screen.grid;
  if (!grid) return hash2(Math.floor(px / screen.grain), Math.floor(py / screen.grain), screen.seed) < density ? 1 : 0;
  const u = px * screen.uX + py * screen.uY + screen.shiftU, v = px * screen.vX + py * screen.vY + screen.shiftV;
  const { offsetU, offsetV } = screen;
  let inside = 0;
  for (let k = 0; k < 16; k += 1) {
    const su = u + offsetU[k]!, sv = v + offsetV[k]!;
    const i = ((su - Math.floor(su)) * RANK_GRID) | 0, j = ((sv - Math.floor(sv)) * RANK_GRID) | 0;
    if (grid[j * RANK_GRID + i]! < density) inside += 1;
  }
  return inside / 16;
}

/** CMYK 판 기본 각(°): C 15·M 75·Y 0·K 45. 각도 슬라이더가 45° 에서 어긋난 만큼 함께 돈다. */
const CMYK_ANGLES = [15, 75, 0, 45] as const;
const SEED_SALT = 0x746f6e65;

/** 망점 간격(이미지 px). */
function screenPeriod(params: StudioFilterGalleryParams, scale: number): number {
  return Math.max(2, (Number(readSelect(params, DPI)) / readSlider(params, LPI)) * scale);
}

/**
 * 망점 간격의 0.35 배 반지름 상자 흐림으로 고른 원본(칸보다 잔 무늬가 점을 깨뜨리지 않게). 알파를 곱해 흐린 뒤 흐린 알파로 나눠
 * 투명 픽셀의 숨은 RGB 가 섞이지 않는다. colors 가 거짓이면 휘도만 낸다. 알파가 0 인 픽셀 값은 쓰지 않는다(그 픽셀은 칠하지 않는다).
 */
function smoothedSource(image: StudioFilterGalleryImage, radius: number, colors: boolean): { luma: Float32Array; rgb: Float32Array[] } {
  const { width, height, data } = image, count = width * height;
  const alpha = new Float32Array(count), luma = new Float32Array(count);
  const rgb = colors ? [new Float32Array(count), new Float32Array(count), new Float32Array(count)] : [];
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    const a = data[offset + 3]! / 255, red = data[offset]!, green = data[offset + 1]!, blue = data[offset + 2]!;
    alpha[index] = a;
    luma[index] = (0.2126 * red + 0.7152 * green + 0.0722 * blue) * a;
    if (colors) {
      rgb[0]![index] = red * a; rgb[1]![index] = green * a; rgb[2]![index] = blue * a;
    }
  }
  for (const plane of [alpha, luma, ...rgb]) boxBlurPlane(plane, width, height, radius);
  for (let index = 0; index < count; index += 1) {
    const a = alpha[index]!;
    if (a <= 1e-6) continue;
    luma[index] = luma[index]! / a;
    for (const plane of rgb) plane[index] = plane[index]! / a;
  }
  return { luma, rgb };
}

/** 농도 평면(0~1): 기준별로 픽셀마다 정한다. 원본 명암은 흐린 휘도 plane 을 쓴다. */
function densityAt(
  source: (typeof SOURCE)["default"], density: number, plane: Float32Array | null, index: number,
  px: number, py: number, width: number, height: number,
): number {
  if (source === "luminance") return (1 - plane![index]! / 255) * density;
  if (source === "flat") return density;
  if (source === "vertical") return (py / height) * density;
  if (source === "horizontal") return (px / width) * density;
  return (Math.hypot(px - width / 2, py - height / 2) / Math.hypot(width / 2, height / 2)) * density;
}

function applyScreentone(
  image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: { readonly seed: number; readonly scale: number },
): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const mode = readSelect(params, MODE), shape = readSelect(params, SHAPE), source = readSelect(params, SOURCE);
  const period = screenPeriod(params, scale), angle = readSlider(params, ANGLE), density = readSlider(params, DENSITY) / 100;
  const shiftU = readSlider(params, OFFSET_X) / 100, shiftV = readSlider(params, OFFSET_Y) / 100;
  const seed = ((context.seed | 0) ^ SEED_SALT) | 0;
  const ink = readColor(params, INK), paper = readColor(params, PAPER), transparent = readToggle(params, TRANSPARENT);
  // 점 색·풀컬러 판·명암 농도는 망점 간격의 0.35 배로 흐린 원본에서 읽는다(칸보다 잔 무늬가 점을 깨뜨리지 않게).
  const smooth = mode !== "ink" || source === "luminance" ? smoothedSource(image, Math.round(period * 0.35), mode !== "ink") : null;
  const plane = smooth && source === "luminance" ? smooth.luma : null, colors = smooth?.rgb ?? [];
  const reds = colors[0], greens = colors[1], blues = colors[2];
  if (mode === "cmyk") {
    const screens = CMYK_ANGLES.map((base, plate) => screenFor(shape, period, base + angle - 45, shiftU, shiftV, seed + plate));
    for (let y = 0, offset = 0, index = 0; y < height; y += 1) {
      const py = y + 0.5;
      for (let x = 0; x < width; x += 1, offset += 4, index += 1) {
        if (data[offset + 3] === 0) continue;
        const px = x + 0.5;
        const red = reds![index]! / 255, green = greens![index]! / 255, blue = blues![index]! / 255;
        const key = 1 - Math.max(red, green, blue), rest = 1 - key;
        // 원본 명암이 아닌 기준이면 그 농도를 K 판 상한으로 쓰고 색 판은 원본 색 비율을 따른다.
        const scaleInk = source === "luminance" ? density : densityAt(source, density, null, index, px, py, width, height);
        const plates = rest > 1e-6
          ? [(1 - red - key) / rest, (1 - green - key) / rest, (1 - blue - key) / rest, key]
          : [0, 0, 0, 1];
        const cyan = inkCoverage(screens[0]!, px, py, plates[0]! * scaleInk);
        const magenta = inkCoverage(screens[1]!, px, py, plates[1]! * scaleInk);
        const yellow = inkCoverage(screens[2]!, px, py, plates[2]! * scaleInk);
        const black = inkCoverage(screens[3]!, px, py, plates[3]! * scaleInk);
        data[offset] = paper[0] * (1 - cyan) * (1 - black);
        data[offset + 1] = paper[1] * (1 - magenta) * (1 - black);
        data[offset + 2] = paper[2] * (1 - yellow) * (1 - black);
      }
    }
    return;
  }
  const screen = screenFor(shape, period, angle, shiftU, shiftV, seed);
  for (let y = 0, offset = 0, index = 0; y < height; y += 1) {
    const py = y + 0.5;
    for (let x = 0; x < width; x += 1, offset += 4, index += 1) {
      if (data[offset + 3] === 0) continue;
      const px = x + 0.5;
      const coverage = inkCoverage(screen, px, py, densityAt(source, density, plane, index, px, py, width, height));
      const dotRed = reds ? reds[index]! : ink[0], dotGreen = greens ? greens[index]! : ink[1], dotBlue = blues ? blues[index]! : ink[2];
      if (transparent) {
        data[offset] = dotRed; data[offset + 1] = dotGreen; data[offset + 2] = dotBlue;
        data[offset + 3] = data[offset + 3]! * coverage;
      } else {
        data[offset] = paper[0] + (dotRed - paper[0]) * coverage;
        data[offset + 1] = paper[1] + (dotGreen - paper[1]) * coverage;
        data[offset + 2] = paper[2] + (dotBlue - paper[2]) * coverage;
      }
    }
  }
}

/**
 * 작업량: 2026-11-30 실측(512² 사진형 그림, 보정 효과 14종과 번갈아 잼)의 방식별 최댓값 × 1.15 — 잉크색 약 3.6 단위(모래 약
 * 1.4), 원본 색 점 약 5.2(색 세 판을 흐림), 풀컬러 약 13(판 넷).
 */
const SCREENTONE_UNITS: Readonly<Record<(typeof MODE)["default"], number>> = { ink: 3.6, original: 5.2, cmyk: 13 };
const screentoneCost = (params: StudioFilterGalleryParams): number =>
  Math.ceil(SCREENTONE_UNITS[readSelect(params, MODE)] * 1.15 * 10 - 1e-9) / 10;

const screentone: StudioFilterGalleryEffectDef = {
  id: "sketch.screentone",
  category: "sketch",
  label: "망점 톤",
  description: "만화 원고의 스크린톤처럼 선수·각도·위치로 깐 망점을 원본 명암·고정 농도·그라데이션만큼 채웁니다. 원·사각·마름모·타원·선·십자·X·별·모래 모양과 잉크색·원본 색 점·풀컬러(CMYK) 방식을 고를 수 있습니다.",
  references: [
    "CLIP STUDIO PAINT · 스크린톤(Screentones: 선수·농도·모양·각도, 톤 패턴 옮기기)",
    "https://help.clip-studio.com/en-us/manual_en/540_comic/Screentones.htm",
    "ibisPaint X · 스크린톤(Screen Tone: 칠한 진하기를 망점 농도로)",
    "https://ibispaint.com/lecture/index.jsp?no=29",
  ],
  params: [MODE, SHAPE, LPI, DPI, ANGLE, SOURCE, DENSITY, OFFSET_X, OFFSET_Y, INK, PAPER, TRANSPARENT],
  cost: screentoneCost({}),
  costFor: screentoneCost,
  apply: applyScreentone,
};

/** 선화·톤 변환이 같은 스크린을 쓰도록 내보낸다. */
export {
  ANGLE as SCREENTONE_ANGLE,
  DPI as SCREENTONE_DPI,
  LPI as SCREENTONE_LPI,
  SHAPE as SCREENTONE_SHAPE,
  inkCoverage as screentoneInkCoverage,
  screenPeriod as screentonePeriod,
  screenFor as screentoneScreen,
};

/** 망점 톤 효과(분류 sketch). 등록부가 스케치 분류 끝(선화·톤 변환 앞)에 둔다. */
export const STUDIO_FILTER_GALLERY_SCREENTONE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [screentone];
