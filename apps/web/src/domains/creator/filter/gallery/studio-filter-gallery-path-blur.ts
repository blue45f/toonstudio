/**
 * 필터 갤러리 · 경로 흐림(`blur.path`) — 그림 위 선분의 시작·끝 조절점마다 정한 방향·길이를 따라 움직이는 흐림.
 *
 * Photopea 설명서 "Blur Gallery Filter"(https://www.photopea.com/learn/blur-gallery — Path Blur: 그림 위에 선분을 만들고, 선분의
 * 시작과 끝에 조절점이 있으며, 조절점마다 방향과 길이(속도)를 따로 정하고, 위 메뉴에서 전체 속도를 정한다)의 공개 설명만 보고
 * 새로 구현했다. 캔버스 위 조절점 대신 시작점·끝점 % 슬라이더(핀 1·2, 미리보기에서 끌어 옮긴다)와 조절점마다 방향·길이 슬라이더를
 * 받는다. 설명서가 밝히지 않은 아래 해석은 여기서 정했다.
 *   - 픽셀마다 선분 위로 내린 위치 t(시작 0, 끝 1, 선분 밖은 가까운 끝으로 자른다)에서 두 조절점의 방향·길이를 선형으로 이어
 *     흐림 벡터를 정한다. 방향은 선분 방향을 0° 로 둔 화면 기준 반시계 각도라 기본값 0° 는 선을 따라 흐린다. 시작점과 끝점이
 *     거의 같으면 선분 방향은 오른쪽(0°), t 는 0 이다.
 *   - 길이(문서 px)에 전체 속도(%)와 context.scale 을 곱한다. 흐림 방향 양쪽은 픽셀이 벡터 가운데에 오고, 앞으로는 밝은 점이
 *     화살표 쪽으로 꼬리를 끌게 뒤쪽을 읽고, 뒤로는 앞쪽을 읽는다(움직임 흐림과 같은 약속).
 * 계산은 움직임 흐림(studio-filter-gallery-directional-blur)과 같은 방식이다. 가장자리를 복제하는 쌍선형으로 알파를 곱한 색을 고르게
 * 평균하고, 가장 긴 벡터가 11px 이하면 한 패스(간격 1px 이하), 더 길면 칸 n₁개 가운데의 성긴 표본 뒤에 앞 칸 하나를 nᵢ개로 메우는
 * 두·세 패스다(패스마다 16칸까지). 패스 사이는 알파를 곱한 색을 16비트(× 256)로 주고받는다. 벡터가 픽셀마다 달라 뒤 패스는 앞 패스
 * 결과를 그 픽셀의 벡터로 다시 평균하는데, 벡터가 선분을 따라 천천히 바뀌므로 모든 자리를 한 번에 평균한 것과 거의 같다.
 * 벡터는 t 를 1024칸으로 나눈 표에서 선형 보간해 읽는다. 무작위성이 없어 결과는 시드와 무관하다.
 */
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type {
  StudioFilterGalleryContext,
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const PB_START_X = paramSlider("pin1X", "시작점 X", 0, 100, 20, "%");
const PB_START_Y = paramSlider("pin1Y", "시작점 Y", 0, 100, 50, "%");
const PB_END_X = paramSlider("pin2X", "끝점 X", 0, 100, 80, "%");
const PB_END_Y = paramSlider("pin2Y", "끝점 Y", 0, 100, 50, "%");
const PB_START_ANGLE = paramSlider("startAngle", "시작 방향", -180, 180, 0, "°");
const PB_START_LENGTH = paramSlider("startLength", "시작 길이", 0, 200, 40, "px");
const PB_END_ANGLE = paramSlider("endAngle", "끝 방향", -180, 180, 0, "°");
const PB_END_LENGTH = paramSlider("endLength", "끝 길이", 0, 200, 10, "px");
const PB_SPEED = paramSlider("speed", "전체 속도", 0, 200, 100, "%");
const PB_DIRECTION = paramSelect(
  "direction",
  "흐림 방향",
  paramChoices(["both", "양쪽"], ["forward", "앞으로"], ["backward", "뒤로"]),
  "both",
);
const PB_PARAMS = [
  PB_START_X, PB_START_Y, PB_END_X, PB_END_Y, PB_START_ANGLE, PB_START_LENGTH, PB_END_ANGLE, PB_END_LENGTH, PB_SPEED, PB_DIRECTION,
] as const;

/** 한 패스로 끝내는 가장 긴 벡터의 표본 수(11px 까지, 움직임 흐림과 같다). */
const SINGLE_PASS_SAMPLES = 12;
/** 두 패스로 끝내는 자리 수 상한(63px 까지). 더 길면 세 패스. */
const TWO_PASS_POSITIONS = 64;
/** 여러 패스에서 패스 하나의 칸 수 상한(세 패스 16³ = 4096 자리). */
const PASS_SAMPLES = 16;
/** 패스 사이 버퍼: 알파를 곱한 색(색 × 알파 / 255)과 알파에 256 을 곱해 16비트로 담는다. */
const WORD_SCALE = 256;
/** 벡터 표의 칸 수(t 0~1). */
const FIELD_STEPS = 1024;

/** 선분과 흐림 벡터 표. 표의 벡터는 표본 매개변수 1 당 픽셀 이동이다(앞으로는 부호를 뒤집어 뒤쪽을 읽는다). */
interface PathField {
  readonly startX: number;
  readonly startY: number;
  /** t = (p − 시작)·(끝 − 시작) / |끝 − 시작|² 의 계수(퇴화하면 0). */
  readonly projectX: number;
  readonly projectY: number;
  readonly vectorX: Float64Array;
  readonly vectorY: Float64Array;
  /** 표본 매개변수 구간: 양쪽 −½…½, 한쪽 0…1. */
  readonly low: number;
  readonly high: number;
  /** 가장 긴 벡터 길이(px). */
  readonly longest: number;
}

const contextScale = (context: StudioFilterGalleryContext): number =>
  (Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1);

/** 흐림 벡터 표. 두 길이가 모두 0 이면(속도 0 포함) 아무것도 하지 않으므로 null 이다. */
function pathField(params: StudioFilterGalleryParams, width: number, height: number, scale: number): PathField | null {
  const speed = (readSlider(params, PB_SPEED) / 100) * scale;
  const startLength = readSlider(params, PB_START_LENGTH) * speed, endLength = readSlider(params, PB_END_LENGTH) * speed;
  const longest = Math.max(startLength, endLength);
  if (!(longest > 0)) return null;
  const startX = (readSlider(params, PB_START_X) / 100) * width, startY = (readSlider(params, PB_START_Y) / 100) * height;
  const deltaX = (readSlider(params, PB_END_X) / 100) * width - startX, deltaY = (readSlider(params, PB_END_Y) / 100) * height - startY;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY, degenerate = lengthSquared < 1e-12;
  const base = degenerate ? 0 : Math.atan2(deltaY, deltaX);
  const startAngle = (readSlider(params, PB_START_ANGLE) * Math.PI) / 180, endAngle = (readSlider(params, PB_END_ANGLE) * Math.PI) / 180;
  const direction = readSelect(params, PB_DIRECTION), sign = direction === "forward" ? -1 : 1;
  const vectorX = new Float64Array(FIELD_STEPS + 1), vectorY = new Float64Array(FIELD_STEPS + 1);
  for (let index = 0; index <= FIELD_STEPS; index += 1) {
    const t = index / FIELD_STEPS, length = sign * (startLength + (endLength - startLength) * t);
    // 화면 기준 반시계 각도 θ 는 y 가 아래로 자라는 픽셀 좌표에서 −θ 회전이다.
    const angle = base - (startAngle + (endAngle - startAngle) * t);
    vectorX[index] = length * Math.cos(angle);
    vectorY[index] = length * Math.sin(angle);
  }
  return {
    startX, startY,
    projectX: degenerate ? 0 : deltaX / lengthSquared,
    projectY: degenerate ? 0 : deltaY / lengthSquared,
    vectorX, vectorY,
    low: direction === "both" ? -0.5 : 0,
    high: direction === "both" ? 0.5 : 1,
    longest,
  };
}

/** 패스마다 칸 수: 칸 수 곱이 needed 이상이 되게 고르게 나눈다(움직임 흐림의 고르게 방식과 같다). */
function passCounts(needed: number): number[] {
  const passes = needed <= TWO_PASS_POSITIONS ? 2 : 3, counts: number[] = [];
  for (let index = 0, remaining = needed; index < passes; index += 1) {
    const count = Math.min(PASS_SAMPLES, Math.ceil(remaining ** (1 / (passes - index)) - 1e-9));
    counts.push(count);
    remaining = Math.ceil(remaining / count);
  }
  return counts;
}

/** 패스마다 표본 매개변수. 한 패스는 양 끝을 포함한 needed 개, 여러 패스는 칸 가운데와 앞 칸을 고르게 메우는 자리다. */
function passOffsets(field: PathField): Float64Array[] {
  const needed = Math.max(2, Math.ceil(field.longest) + 1), span = field.high - field.low;
  if (needed <= SINGLE_PASS_SAMPLES) {
    return [Float64Array.from({ length: needed }, (_, k) => field.low + (span * k) / (needed - 1))];
  }
  const counts = passCounts(needed);
  let cell = span / counts[0]!;
  const offsets = [Float64Array.from({ length: counts[0]! }, (_, k) => field.low + (k + 0.5) * cell)];
  for (let index = 1; index < counts.length; index += 1) {
    const parent = cell;
    cell = parent / counts[index]!;
    offsets.push(Float64Array.from({ length: counts[index]! }, (_, k) => -parent / 2 + (k + 0.5) * cell));
  }
  return offsets;
}

/** 바이트 그림을 알파를 곱한 16비트 평면(색 × 알파 / 255 × 256, 알파 × 256)으로 바꾼다. 투명 픽셀의 숨은 RGB 는 0 이 된다. */
function premultipliedWords(data: Uint8ClampedArray): Uint16Array {
  const words = new Uint16Array(data.length), colour = WORD_SCALE / 255;
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = data[offset + 3]!, factor = alpha * colour;
    words[offset] = Math.round(data[offset]! * factor);
    words[offset + 1] = Math.round(data[offset + 1]! * factor);
    words[offset + 2] = Math.round(data[offset + 2]! * factor);
    words[offset + 3] = alpha * WORD_SCALE;
  }
  return words;
}

/**
 * 패스 하나: 픽셀마다 벡터 표에서 그 픽셀의 벡터를 읽고, 표본 매개변수마다 그만큼 옮긴 자리를 가장자리 복제 쌍선형으로 읽어
 * 고르게 평균한다. target 이 있으면 16비트로, 없으면 data 에 바이트(색은 알파로 나눔)로 쓴다.
 */
function vectorPass(
  source: Uint16Array, width: number, height: number, field: PathField, offsets: Float64Array,
  data: Uint8ClampedArray, target: Uint16Array | null,
): void {
  const right = width - 1, bottom = height - 1, row = width * 4, count = offsets.length;
  const { startX, startY, projectX, projectY, vectorX, vectorY } = field;
  for (let y = 0, offset = 0; y < height; y += 1) {
    const py = y + 0.5;
    for (let x = 0; x < width; x += 1, offset += 4) {
      const px = x + 0.5;
      let t = (px - startX) * projectX + (py - startY) * projectY;
      t = t <= 0 ? 0 : t >= 1 ? FIELD_STEPS : t * FIELD_STEPS;
      const cell = t >= FIELD_STEPS ? FIELD_STEPS - 1 : t | 0, fraction = t - cell;
      const vx = vectorX[cell]! + (vectorX[cell + 1]! - vectorX[cell]!) * fraction;
      const vy = vectorY[cell]! + (vectorY[cell + 1]! - vectorY[cell]!) * fraction;
      let red = 0, green = 0, blue = 0, alpha = 0;
      for (let k = 0; k < count; k += 1) {
        const q = offsets[k]!;
        let fx = px + q * vx - 0.5, fy = py + q * vy - 0.5;
        if (fx < 0) fx = 0;
        else if (fx > right) fx = right;
        if (fy < 0) fy = 0;
        else if (fy > bottom) fy = bottom;
        // 자른 좌표는 0 이상이라 | 0 이 내림이다.
        const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
        const o00 = (y0 * width + x0) << 2, o10 = x0 < right ? o00 + 4 : o00, o01 = y0 < bottom ? o00 + row : o00, o11 = (o01 + o10 - o00) | 0;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        red += source[o00]! * w00 + source[o10]! * w10 + source[o01]! * w01 + source[o11]! * w11;
        green += source[o00 + 1]! * w00 + source[o10 + 1]! * w10 + source[o01 + 1]! * w01 + source[o11 + 1]! * w11;
        blue += source[o00 + 2]! * w00 + source[o10 + 2]! * w10 + source[o01 + 2]! * w01 + source[o11 + 2]! * w11;
        alpha += source[o00 + 3]! * w00 + source[o10 + 3]! * w10 + source[o01 + 3]! * w01 + source[o11 + 3]! * w11;
      }
      if (target) {
        target[offset] = Math.round(red / count); target[offset + 1] = Math.round(green / count);
        target[offset + 2] = Math.round(blue / count); target[offset + 3] = Math.round(alpha / count);
        continue;
      }
      data[offset + 3] = alpha / (count * WORD_SCALE);
      if (alpha <= 0) continue;
      const colour = 255 / alpha;
      data[offset] = red * colour; data[offset + 1] = green * colour; data[offset + 2] = blue * colour;
    }
  }
}

function pathBlur(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const field = pathField(params, width, height, contextScale(context));
  if (!field) return;
  const passes = passOffsets(field);
  let words = premultipliedWords(data);
  passes.forEach((offsets, index) => {
    const target = index < passes.length - 1 ? new Uint16Array(data.length) : null;
    vectorPass(words, width, height, field, offsets, data, target);
    if (target) words = target;
  });
}

/**
 * 작업량(cost 단위, 1 단위 ≈ 50ns/px). 2026-12-03 실측(512² 사진형 그림, 측정 변형 10개): 16비트로 바꾸는 앞 단계 0.2, 패스
 * 하나(픽셀마다 선분 위 위치·벡터 보간과 쓰기) 0.9, 표본 하나 0.5 단위로 셈하면 실측의 1.00~1.08배다. 길이는 문서 px 이라 그림
 * 크기와 상관없다. 실측 흔들림 여유로 1.15 를 곱해 0.1 단위로 올린다.
 */
const CONVERT_UNITS = 0.2;
const PASS_UNITS = 0.9;
const SAMPLE_UNITS = 0.5;

function pathCost(params: StudioFilterGalleryParams): number {
  // 벡터 길이만 작업량을 정하므로 그림 크기는 아무 값이나 된다.
  const field = pathField(params, 1, 1, 1);
  if (!field) return 0.1;
  const units = passOffsets(field).reduce((sum, offsets) => sum + PASS_UNITS + offsets.length * SAMPLE_UNITS, CONVERT_UNITS);
  return Math.ceil(units * 1.15 * 10 - 1e-9) / 10;
}

const pathBlurEffect: StudioFilterGalleryEffectDef = {
  id: "blur.path",
  category: "blur",
  label: "경로 흐림",
  description:
    "선의 시작점과 끝점마다 방향과 길이를 정하면 그 사이가 이어지며 움직이듯 흐려져요. 방향은 선을 기준으로 한 각도이고, 미리보기를 끌어 두 점을 옮길 수 있어요.",
  references: ["Photopea · 흐림 갤러리 경로 흐림(Blur Gallery: Path Blur)"],
  params: PB_PARAMS,
  cost: pathCost(Object.fromEntries(PB_PARAMS.map((spec) => [spec.key, spec.default]))),
  costFor: pathCost,
  apply: pathBlur,
};

/** 경로 흐림(분류 blur). 등록부가 필드 흐림 뒤, 움직임·방사·회전 흐림 앞에 둔다. */
export const STUDIO_FILTER_GALLERY_PATH_BLUR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [pathBlurEffect];
