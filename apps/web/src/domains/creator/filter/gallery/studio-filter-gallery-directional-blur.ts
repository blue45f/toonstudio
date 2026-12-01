/**
 * 필터 갤러리 · 흐림 · 방향 흐림 세 가지 — 움직임 흐림(`blur.motion`), 방사 흐림(`blur.radial`), 회전 흐림(`blur.spin`).
 *
 * CLIP STUDIO PAINT 사용 설명서 Filters ▸ Blur(https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)의 기능 설명만
 * 보고 새로 구현했다(Procreate 핸드북 Perspective Blur 의 위치·방향 방식도 같은 뜻이다). 범위·기본값·식은 여기서 정했다.
 *   - Motion blur: 세기·각도·흐림 방향(양쪽·앞으로·뒤로)·방식(Box 는 고르게 평균, Smooth 는 가운데에 무게).
 *   - Radial blur: 세기·방향(양쪽·바깥쪽·안쪽)·방식, 캔버스의 × 표시로 옮기는 중심.
 *   - Spin blur: 세기·방향(양쪽·오른쪽으로 회전·왼쪽으로 회전)·모양(1.0 이면 원, 크면 세로로 긴 타원)·기울기, 옮기는 중심.
 * 공통 계산:
 *   - 픽셀마다 경로(직선, 중심을 지나는 반직선, 중심 둘레 타원 호)를 따라 표본을 두고, 가장자리를 복제하는 쌍선형으로 알파를 곱한
 *     (premultiplied) 색을 읽어 무게 평균한 뒤 알파로 나눈다. 투명 픽셀의 숨은 RGB 는 섞이지 않는다.
 *   - 경로는 한 매개변수 변환(이동·회전·로그 배율)이라 q 만큼 옮긴 뒤 o 만큼 옮기면 q + o 만큼 옮긴 것과 같다. 그림에서 가장 긴
 *     경로가 11px 이하면 한 패스로 간격 1px 이하 표본을 두고, 더 길면 칸 n₁개 가운데의 성긴 표본(첫 패스) 뒤에 앞 패스 칸 하나를
 *     nᵢ개로 메우는 촘촘한 표본을 돌린다(63px 까지 두 패스, 더 길면 세 패스). 합치면 n₁·n₂(·n₃)개 자리를 고르게 평균한 것과 같고
 *     픽셀당 표본은 그 합이다(패스마다 16칸까지라 4096px 경로까지 간격 1px 이하, 더 긴 경로는 간격이 벌어진다). 가운데 무겁게는
 *     둘째 패스가 이웃 칸까지 삼각 무게로 메워 첫 패스 무게를 선형 보간한다(계단이 생기지 않는다). 패스 사이는 알파를 곱한 색을
 *     16비트(× 256)로 주고받는다.
 *   - 방식: Box 는 고른 무게, Smooth 는 경로 위 위치 t(픽셀 자리 0, 경로 끝 1)에 exp(−4.5 t²) 무게(끝은 가운데의 약 1/90).
 *   - 방사 흐림은 배율 m 의 로그 공간에서 표본을 두고 야코비안 m 을 곱해, 배율끼리 곱해져도 m 에 고른 평균이 된다.
 *   - 한쪽 방향은 밝은 점이 그쪽으로 꼬리를 끌게 반대쪽 경로를 읽는다(앞으로 흐림은 각도 방향으로 꼬리, 바깥쪽 방사 흐림은 중심에서
 *     멀어지는 쪽으로 꼬리, 오른쪽 회전은 화면에서 시계 방향으로 꼬리). 양쪽은 픽셀이 경로 가운데에 온다.
 *   - 각도는 화면 기준 반시계 방향(0° 오른쪽, 90° 위)이다. 거리는 문서 px 이라 context.scale 을 곱한다(비율·각도는 그대로).
 * 무작위성이 없어 결과는 시드와 무관하다.
 */
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type {
  StudioFilterGalleryContext,
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParamSpec,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

/** 한 패스로 끝내는 가장 긴 경로의 표본 수(경로 11px 까지). */
const SINGLE_PASS_SAMPLES = 12;
/** 두 패스로 끝내는 자리 수 상한(경로 63px 까지). 더 길면 세 패스. */
const TWO_PASS_POSITIONS = 64;
/** 여러 패스에서 패스 하나의 칸 수 상한(세 패스 16³ = 4096 자리). */
const PASS_SAMPLES = 16;
const SMOOTH_FALLOFF = 4.5;
/** 가운데 무겁게에서 첫 패스 칸 수의 하한(칸 가운데 무게를 선형 보간한 모양이 exp(−4.5 t²) 에 가깝도록). */
const SMOOTH_CELLS = 12;
/** 패스 사이 버퍼: 알파를 곱한 색(색 × 알파 / 255)과 알파에 256 을 곱해 16비트로 담는다. */
const WORD_SCALE = 256;

const MODE = paramSelect("mode", "방식", paramChoices(["box", "고르게(Box)"], ["smooth", "가운데 무겁게(Smooth)"]), "box");

/**
 * 표본 표: 표본마다 무게와, 픽셀 중심 p 를 표본 위치로 옮기는 아핀 변환 여섯 수 [a, b, c, d, e, f](x′ = a·x + b·y + e,
 * y′ = c·x + d·y + f). 경로 세 가지(이동, 중심 둘레 배율, 중심 둘레 타원 회전)가 모두 아핀이다.
 */
interface SampleTable {
  readonly count: number;
  readonly weight: Float64Array;
  readonly affine: Float64Array;
}

/**
 * 모든 표본이 평행 이동(움직임 흐림)일 때의 빠른 길: 표본마다 쌍선형 왼쪽 위 이웃까지의 정수 칸(dx, dy)과 네 이웃 무게(표 무게
 * 포함)가 픽셀과 무관하다. 네 이웃이 모두 그림 안인 픽셀(x ∈ [left, right), y ∈ [top, bottom))은 좌표 계산 없이 읽는다.
 */
interface TranslationTaps {
  readonly dx: Int32Array;
  readonly dy: Int32Array;
  readonly w00: Float64Array;
  readonly w10: Float64Array;
  readonly w01: Float64Array;
  readonly w11: Float64Array;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** 표가 평행 이동뿐이면 빠른 길 표를 만든다(아니면 null). */
function translationTaps(table: SampleTable, width: number, height: number): TranslationTaps | null {
  const { count, weight, affine } = table;
  for (let k = 0, m = 0; k < count; k += 1, m += 6) {
    if (affine[m] !== 1 || affine[m + 1] !== 0 || affine[m + 2] !== 0 || affine[m + 3] !== 1) return null;
  }
  const taps = {
    dx: new Int32Array(count), dy: new Int32Array(count),
    w00: new Float64Array(count), w10: new Float64Array(count), w01: new Float64Array(count), w11: new Float64Array(count),
  };
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  for (let k = 0, m = 0; k < count; k += 1, m += 6) {
    // 픽셀 중심 x + 0.5 에서 e 만큼 옮긴 자리의 쌍선형 좌표는 x + e 다.
    const ex = affine[m + 4]!, ey = affine[m + 5]!, ix = Math.floor(ex), iy = Math.floor(ey), tx = ex - ix, ty = ey - iy, w = weight[k]!;
    taps.dx[k] = ix; taps.dy[k] = iy;
    taps.w00[k] = (1 - tx) * (1 - ty) * w; taps.w10[k] = tx * (1 - ty) * w; taps.w01[k] = (1 - tx) * ty * w; taps.w11[k] = tx * ty * w;
    minX = Math.min(minX, ix); maxX = Math.max(maxX, ix + 1); minY = Math.min(minY, iy); maxY = Math.max(maxY, iy + 1);
  }
  return { ...taps, left: -minX, right: width - maxX, top: -minY, bottom: height - maxY };
}

/** 방향 흐림 한 가지의 경로 모형(q = 0 이 픽셀 자리인 한 매개변수 변환). */
interface PathModel {
  /** 경로 매개변수 구간. */
  readonly low: number;
  readonly high: number;
  /** 픽셀 중심 (px, py) 의 경로 길이(px). 직사각형 위에서 볼록이라 그림 꼭짓점에서 가장 길다. */
  length(px: number, py: number): number;
  /** 경로 위 고르게 평균하도록 곱하는 야코비안(로그 배율은 e^q, 이동·회전은 1). */
  jacobian(q: number): number;
  /** 가운데 무겁게의 경로 위 위치 t(0 픽셀 자리, 1 경로 끝). */
  position(q: number): number;
  /** q 만큼 옮기는 아핀 변환 여섯 수를 affine[offset…offset + 5] 에 쓴다. */
  transform(q: number, affine: Float64Array, offset: number): void;
}

function sampleTable(model: PathModel, count: number, at: (k: number) => number, shape: (q: number) => number): SampleTable {
  const table: SampleTable = { count, weight: new Float64Array(count), affine: new Float64Array(count * 6) };
  for (let k = 0; k < count; k += 1) {
    const q = at(k);
    table.weight[k] = model.jacobian(q) * shape(q);
    model.transform(q, table.affine, k * 6);
  }
  return table;
}

/** sums[0…4](Σ색·알파·무게 ×3, Σ알파·무게, Σ무게; 색·알파 0~255)를 바이트 픽셀(무게 평균을 알파로 나눔)이나 16비트 버퍼로 쓴다. */
function emit(sums: Float64Array, offset: number, data: Uint8ClampedArray, target: Uint16Array | null): void {
  const alpha = sums[3]!, total = sums[4]!;
  if (total <= 0) return;
  if (target) {
    const colour = WORD_SCALE / (255 * total);
    target[offset] = Math.round(sums[0]! * colour); target[offset + 1] = Math.round(sums[1]! * colour);
    target[offset + 2] = Math.round(sums[2]! * colour); target[offset + 3] = Math.round((alpha * WORD_SCALE) / total);
    return;
  }
  data[offset + 3] = alpha / total;
  if (alpha <= 0) return;
  data[offset] = sums[0]! / alpha; data[offset + 1] = sums[1]! / alpha; data[offset + 2] = sums[2]! / alpha;
}

/**
 * 바이트 그림 source 를 읽는 패스 하나: 픽셀마다 표의 표본을 가장자리 복제 쌍선형으로 읽어 알파를 곱해 무게 평균하고, target 이
 * 있으면 16비트 버퍼에, 없으면 data 에 쓴다.
 */
function bytePass(
  source: Uint8ClampedArray, width: number, height: number, table: SampleTable, data: Uint8ClampedArray, target: Uint16Array | null,
): void {
  const { count, weight, affine } = table, right = width - 1, bottom = height - 1, row = width * 4, sums = new Float64Array(5);
  const taps = translationTaps(table, width, height);
  let total = 0;
  for (let k = 0; k < count; k += 1) total += weight[k]!;
  for (let y = 0, offset = 0; y < height; y += 1) {
    const py = y + 0.5, inRows = taps !== null && y >= taps.top && y < taps.bottom;
    for (let x = 0; x < width; x += 1, offset += 4) {
      let red = 0, green = 0, blue = 0, alpha = 0;
      if (inRows && x >= taps.left && x < taps.right) {
        const { dx, dy, w00, w10, w01, w11 } = taps;
        for (let k = 0; k < count; k += 1) {
          const o00 = offset + (dy[k]! * width + dx[k]!) * 4, o01 = o00 + row;
          const a00 = source[o00 + 3]! * w00[k]!, a10 = source[o00 + 7]! * w10[k]!, a01 = source[o01 + 3]! * w01[k]!, a11 = source[o01 + 7]! * w11[k]!;
          red += source[o00]! * a00 + source[o00 + 4]! * a10 + source[o01]! * a01 + source[o01 + 4]! * a11;
          green += source[o00 + 1]! * a00 + source[o00 + 5]! * a10 + source[o01 + 1]! * a01 + source[o01 + 5]! * a11;
          blue += source[o00 + 2]! * a00 + source[o00 + 6]! * a10 + source[o01 + 2]! * a01 + source[o01 + 6]! * a11;
          alpha += a00 + a10 + a01 + a11;
        }
      } else {
        const px = x + 0.5;
        for (let k = 0, m = 0; k < count; k += 1, m += 6) {
          const w = weight[k]!;
          let fx = affine[m]! * px + affine[m + 1]! * py + affine[m + 4]! - 0.5;
          let fy = affine[m + 2]! * px + affine[m + 3]! * py + affine[m + 5]! - 0.5;
          if (fx < 0) fx = 0;
          else if (fx > right) fx = right;
          if (fy < 0) fy = 0;
          else if (fy > bottom) fy = bottom;
          // 자른 좌표는 0 이상이라 | 0 이 내림이고, 칸 위치를 정수로 계산해야 빠르다.
          const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
          const o00 = (y0 * width + x0) << 2, o10 = x0 < right ? o00 + 4 : o00, o01 = y0 < bottom ? o00 + row : o00, o11 = (o01 + o10 - o00) | 0;
          const a00 = source[o00 + 3]! * (1 - tx) * (1 - ty) * w, a10 = source[o10 + 3]! * tx * (1 - ty) * w;
          const a01 = source[o01 + 3]! * (1 - tx) * ty * w, a11 = source[o11 + 3]! * tx * ty * w;
          red += source[o00]! * a00 + source[o10]! * a10 + source[o01]! * a01 + source[o11]! * a11;
          green += source[o00 + 1]! * a00 + source[o10 + 1]! * a10 + source[o01 + 1]! * a01 + source[o11 + 1]! * a11;
          blue += source[o00 + 2]! * a00 + source[o10 + 2]! * a10 + source[o01 + 2]! * a01 + source[o11 + 2]! * a11;
          alpha += a00 + a10 + a01 + a11;
        }
      }
      sums[0] = red; sums[1] = green; sums[2] = blue; sums[3] = alpha; sums[4] = total;
      emit(sums, offset, data, target);
    }
  }
}

/** bytePass 와 같되 앞 패스의 16비트 버퍼(알파를 곱한 값 × WORD_SCALE)를 읽는다. */
function wordPass(
  source: Uint16Array, width: number, height: number, table: SampleTable, data: Uint8ClampedArray, target: Uint16Array | null,
): void {
  const { count, weight, affine } = table, right = width - 1, bottom = height - 1, row = width * 4, sums = new Float64Array(5);
  const taps = translationTaps(table, width, height), colour = 255 / WORD_SCALE;
  let total = 0;
  for (let k = 0; k < count; k += 1) total += weight[k]!;
  for (let y = 0, offset = 0; y < height; y += 1) {
    const py = y + 0.5, inRows = taps !== null && y >= taps.top && y < taps.bottom;
    for (let x = 0; x < width; x += 1, offset += 4) {
      let red = 0, green = 0, blue = 0, alpha = 0;
      if (inRows && x >= taps.left && x < taps.right) {
        const { dx, dy, w00, w10, w01, w11 } = taps;
        for (let k = 0; k < count; k += 1) {
          const o00 = offset + (dy[k]! * width + dx[k]!) * 4, o01 = o00 + row;
          const v00 = w00[k]!, v10 = w10[k]!, v01 = w01[k]!, v11 = w11[k]!;
          red += source[o00]! * v00 + source[o00 + 4]! * v10 + source[o01]! * v01 + source[o01 + 4]! * v11;
          green += source[o00 + 1]! * v00 + source[o00 + 5]! * v10 + source[o01 + 1]! * v01 + source[o01 + 5]! * v11;
          blue += source[o00 + 2]! * v00 + source[o00 + 6]! * v10 + source[o01 + 2]! * v01 + source[o01 + 6]! * v11;
          alpha += source[o00 + 3]! * v00 + source[o00 + 7]! * v10 + source[o01 + 3]! * v01 + source[o01 + 7]! * v11;
        }
      } else {
        const px = x + 0.5;
        for (let k = 0, m = 0; k < count; k += 1, m += 6) {
          const w = weight[k]!;
          let fx = affine[m]! * px + affine[m + 1]! * py + affine[m + 4]! - 0.5;
          let fy = affine[m + 2]! * px + affine[m + 3]! * py + affine[m + 5]! - 0.5;
          if (fx < 0) fx = 0;
          else if (fx > right) fx = right;
          if (fy < 0) fy = 0;
          else if (fy > bottom) fy = bottom;
          // 자른 좌표는 0 이상이라 | 0 이 내림이고, 칸 위치를 정수로 계산해야 빠르다.
          const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
          const o00 = (y0 * width + x0) << 2, o10 = x0 < right ? o00 + 4 : o00, o01 = y0 < bottom ? o00 + row : o00, o11 = (o01 + o10 - o00) | 0;
          const w00 = (1 - tx) * (1 - ty) * w, w10 = tx * (1 - ty) * w, w01 = (1 - tx) * ty * w, w11 = tx * ty * w;
          red += source[o00]! * w00 + source[o10]! * w10 + source[o01]! * w01 + source[o11]! * w11;
          green += source[o00 + 1]! * w00 + source[o10 + 1]! * w10 + source[o01 + 1]! * w01 + source[o11 + 1]! * w11;
          blue += source[o00 + 2]! * w00 + source[o10 + 2]! * w10 + source[o01 + 2]! * w01 + source[o11 + 2]! * w11;
          alpha += source[o00 + 3]! * w00 + source[o10 + 3]! * w10 + source[o01 + 3]! * w01 + source[o11 + 3]! * w11;
        }
      }
      sums[0] = red * colour; sums[1] = green * colour; sums[2] = blue * colour; sums[3] = alpha / WORD_SCALE; sums[4] = total;
      emit(sums, offset, data, target);
    }
  }
}

/** 패스마다 칸 수: 칸 수 곱이 needed 이상이 되게 고르게 나눈다(가운데 무겁게는 첫 패스 SMOOTH_CELLS 칸 이상). */
function passCounts(needed: number, smooth: boolean): number[] {
  const passes = needed <= TWO_PASS_POSITIONS ? 2 : 3, counts: number[] = [];
  for (let index = 0, remaining = needed; index < passes; index += 1) {
    const even = Math.min(PASS_SAMPLES, Math.ceil(remaining ** (1 / (passes - index)) - 1e-9));
    const count = smooth && index === 0 ? Math.max(even, SMOOTH_CELLS) : even;
    counts.push(count);
    remaining = Math.ceil(remaining / count);
  }
  return counts;
}

/**
 * 여러 패스의 표: 첫 패스는 칸 n₁개 가운데(가운데 무게 포함), 다음 패스는 앞 패스 칸 하나를 nᵢ개로 고르게 메운다. 가운데
 * 무겁게의 둘째 패스는 이웃 칸까지(±앞 칸) 삼각 무게로 메워 첫 패스 무게를 선형 보간한다.
 */
function passTables(model: PathModel, counts: readonly number[], smooth: boolean, falloff: (q: number) => number): SampleTable[] {
  let cell = (model.high - model.low) / counts[0]!;
  const tables = [sampleTable(model, counts[0]!, (k) => model.low + (k + 0.5) * cell, falloff)];
  for (let index = 1; index < counts.length; index += 1) {
    const parent = cell;
    cell = parent / counts[index]!;
    const tent = smooth && index === 1, reach = tent ? parent : parent / 2;
    tables.push(sampleTable(model, tent ? 2 * counts[index]! : counts[index]!, (k) => -reach + (k + 0.5) * cell, (q) => (tent ? 1 - Math.abs(q) / parent : 1)));
  }
  return tables;
}

/** 그림에서 가장 긴 경로(px)에 맞춘 자리 수(간격 1px 이하, 2 이상). */
function neededPositions(model: PathModel, width: number, height: number): number {
  const longest = Math.max(
    model.length(0.5, 0.5), model.length(width - 0.5, 0.5), model.length(0.5, height - 0.5), model.length(width - 0.5, height - 0.5),
  );
  return Math.max(2, Math.ceil(longest) + 1);
}

/** 경로 모형으로 그림 전체를 흐린다(가장 긴 경로에 따라 한 패스, 또는 두·세 패스). */
function applyPathBlur(image: StudioFilterGalleryImage, model: PathModel, smooth: boolean): void {
  const { width, height, data } = image;
  const needed = neededPositions(model, width, height);
  const falloff = (q: number): number => (smooth ? Math.exp(-SMOOTH_FALLOFF * model.position(q) ** 2) : 1);
  if (needed <= SINGLE_PASS_SAMPLES) {
    // 한 패스: 양 끝을 포함한 needed 개 표본(간격 1px 이하)을 복사본에서 읽는다.
    const table = sampleTable(model, needed, (k) => model.low + ((model.high - model.low) * k) / (needed - 1), falloff);
    bytePass(new Uint8ClampedArray(data), width, height, table, data, null);
    return;
  }
  // 여러 패스: 첫 패스는 아직 바뀌지 않은 data 를 읽고, 패스 사이는 16비트 버퍼를 주고받고, 마지막 패스가 data 에 쓴다.
  const tables = passTables(model, passCounts(needed, smooth), smooth, falloff);
  let words: Uint16Array | null = null;
  tables.forEach((table, index) => {
    const target = index < tables.length - 1 ? new Uint16Array(data.length) : null;
    if (words) wordPass(words, width, height, table, data, target);
    else bytePass(data, width, height, table, data, target);
    words = target;
  });
}

/**
 * 작업량(cost 단위, 1 단위 ≈ 50ns/px). 2026-11-30 실측(512² 사진형 그림): 패스 하나 0.95 단위, 픽셀마다 좌표를 계산하는 표본 하나
 * 0.65 단위(방사·회전), 평행 이동 빠른 길의 표본 하나 0.3 단위(움직임 흐림 안쪽 픽셀). 방사·회전은 경로 길이가 그림 크기에
 * 비례하므로 작업량 한도가 걸리는 크기인 2048² 그림으로 패스·표본 수를 셈한다(움직임 흐림은 거리만 따른다). 실측 흔들림 여유로
 * 1.15 를 곱해 0.1 단위로 올린다.
 */
const PASS_UNITS = 0.95;
const SAMPLE_UNITS = 0.65;
const TRANSLATION_SAMPLE_UNITS = 0.3;
const COST_REFERENCE_SIZE = 2048;

/**
 * 경로 모형의 작업량. drift 는 평행 이동 경로의 매개변수 1 당 픽셀 이동(|dx|, |dy|)으로, 주면 패스마다 표본이 그림 안에 다 드는
 * 픽셀 비율만큼 빠른 길 단가를 쓴다.
 */
function pathUnits(model: PathModel, width: number, height: number, smooth: boolean, drift?: readonly [number, number]): number {
  const needed = neededPositions(model, width, height), span = model.high - model.low;
  const sampleUnits = (reach: number): number => {
    if (!drift) return SAMPLE_UNITS;
    const inside = Math.max(0, 1 - (drift[0] * reach + 2) / width) * Math.max(0, 1 - (drift[1] * reach + 2) / height);
    return inside * TRANSLATION_SAMPLE_UNITS + (1 - inside) * SAMPLE_UNITS;
  };
  if (needed <= SINGLE_PASS_SAMPLES) return PASS_UNITS + needed * sampleUnits(span);
  const counts = passCounts(needed, smooth);
  let units = 0, cell = span;
  counts.forEach((count, index) => {
    const tent = smooth && index === 1, reach = index === 0 ? span : tent ? 2 * cell : cell;
    units += PASS_UNITS + (tent ? 2 * count : count) * sampleUnits(reach);
    cell /= count;
  });
  return units;
}

const roundCost = (units: number): number => Math.ceil(units * 1.15 * 10 - 1e-9) / 10;

const defaultParams = (specs: readonly StudioFilterGalleryParamSpec[]): StudioFilterGalleryParams =>
  Object.fromEntries(specs.map((spec) => [spec.key, spec.default]));

const contextScale = (context: StudioFilterGalleryContext): number =>
  (Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1);

// ── 움직임 흐림 ──────────────────────────────────────────────────

const MOTION_DISTANCE = paramSlider("distance", "거리", 1, 200, 20, "px");
const MOTION_ANGLE = paramSlider("angle", "각도", 0, 359, 0, "°");
const MOTION_DIRECTION = paramSelect(
  "direction",
  "흐림 방향",
  paramChoices(["both", "양쪽"], ["forward", "앞으로"], ["backward", "뒤로"]),
  "both",
);

interface MotionPath {
  readonly model: PathModel;
  readonly smooth: boolean;
  /** 매개변수 1 당 픽셀 이동(|dx|, |dy|). */
  readonly drift: readonly [number, number];
}

/** 움직임 흐림 경로: 거리(문서 px × scale)만큼 각도 방향 직선. */
function motionPath(params: StudioFilterGalleryParams, scale: number): MotionPath {
  const length = readSlider(params, MOTION_DISTANCE) * scale;
  const angle = (readSlider(params, MOTION_ANGLE) * Math.PI) / 180;
  const direction = readSelect(params, MOTION_DIRECTION), both = direction === "both";
  // 화면 기준 반시계 각도: y 가 아래로 자라는 픽셀 좌표에서는 sin 의 부호가 바뀐다. 앞으로는 꼬리가 각도 방향으로 끌리도록
  // 뒤쪽(−d)을, 뒤로는 앞쪽(+d)을 읽는다.
  const sign = direction === "forward" ? -1 : 1, dx = sign * Math.cos(angle), dy = -sign * Math.sin(angle);
  const model: PathModel = {
    low: both ? -length / 2 : 0,
    high: both ? length / 2 : length,
    length: () => length,
    jacobian: () => 1,
    position: (q) => Math.abs(q) / (both ? length / 2 : length),
    transform: (q, affine, offset) => {
      affine.set([1, 0, 0, 1, dx * q, dy * q], offset);
    },
  };
  return { model, smooth: readSelect(params, MODE) === "smooth", drift: [Math.abs(dx), Math.abs(dy)] };
}

function motionBlur(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  if (image.width <= 0 || image.height <= 0) return;
  const { model, smooth } = motionPath(params, contextScale(context));
  applyPathBlur(image, model, smooth);
}

function motionCost(params: StudioFilterGalleryParams): number {
  const { model, smooth, drift } = motionPath(params, 1);
  return roundCost(pathUnits(model, COST_REFERENCE_SIZE, COST_REFERENCE_SIZE, smooth, drift));
}

const motion: StudioFilterGalleryEffectDef = {
  id: "blur.motion",
  category: "blur",
  label: "움직임 흐림",
  description: "각도 방향 직선을 따라 거리만큼 평균해 움직이는 느낌을 줍니다. 앞으로·뒤로를 고르면 한쪽으로만 꼬리를 끌고, 가운데 무겁게 방식은 원래 자리를 더 남깁니다.",
  references: [
    "CLIP STUDIO PAINT · 움직임 흐림(Motion blur: 세기·각도·흐림 방향·방식)",
    "Procreate · 원근 흐림 방향(Perspective Blur: Directional)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [MOTION_DISTANCE, MOTION_ANGLE, MOTION_DIRECTION, MODE],
  cost: motionCost(defaultParams([MOTION_DISTANCE, MOTION_ANGLE, MOTION_DIRECTION, MODE])),
  costFor: motionCost,
  apply: motionBlur,
};

// ── 방사 흐림 ────────────────────────────────────────────────────

const RADIAL_AMOUNT = paramSlider("amount", "세기", 0, 100, 20, "%");
const CENTER_X = paramSlider("centerX", "중심 X", 0, 100, 50, "%");
const CENTER_Y = paramSlider("centerY", "중심 Y", 0, 100, 50, "%");
const RADIAL_DIRECTION = paramSelect(
  "direction",
  "방향",
  paramChoices(["both", "양쪽"], ["outward", "바깥쪽"], ["inward", "안쪽"]),
  "both",
);
/** 세기 100% 에서 경로가 중심까지 거리의 몇 배를 가로지르는지. */
const RADIAL_REACH = 0.6;

interface CentredPath {
  readonly model: PathModel;
  readonly smooth: boolean;
}

/** 방사 흐림 경로: 중심에서 픽셀까지 벡터의 배율(로그 공간). 세기 0 이면 null. */
function radialPath(params: StudioFilterGalleryParams, width: number, height: number): CentredPath | null {
  const amount = (readSlider(params, RADIAL_AMOUNT) / 100) * RADIAL_REACH;
  if (amount <= 0) return null;
  const centerX = (readSlider(params, CENTER_X) / 100) * width, centerY = (readSlider(params, CENTER_Y) / 100) * height;
  const direction = readSelect(params, RADIAL_DIRECTION), both = direction === "both";
  // 중심에서 픽셀까지 벡터 v 의 배율 m 범위: 바깥쪽 꼬리는 안쪽(1 − a … 1)을, 안쪽 꼬리는 바깥쪽(1 … 1 + a)을 읽는다.
  const low = both ? 1 - amount / 2 : direction === "outward" ? 1 - amount : 1;
  const high = both ? 1 + amount / 2 : direction === "outward" ? 1 : 1 + amount;
  const model: PathModel = {
    low: Math.log(low),
    high: Math.log(high),
    length: (px, py) => Math.hypot(px - centerX, py - centerY) * (high - low),
    jacobian: (q) => Math.exp(q),
    position: (q) => Math.abs(Math.exp(q) - 1) / (both ? amount / 2 : amount),
    transform: (q, affine, offset) => {
      const scale = Math.exp(q);
      affine.set([scale, 0, 0, scale, centerX * (1 - scale), centerY * (1 - scale)], offset);
    },
  };
  return { model, smooth: readSelect(params, MODE) === "smooth" };
}

function radialBlur(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams): void {
  if (image.width <= 0 || image.height <= 0) return;
  const path = radialPath(params, image.width, image.height);
  if (path) applyPathBlur(image, path.model, path.smooth);
}

/** 세기 0(아무것도 하지 않음)의 작업량. */
const IDLE_COST = 0.1;

function radialCost(params: StudioFilterGalleryParams): number {
  const path = radialPath(params, COST_REFERENCE_SIZE, COST_REFERENCE_SIZE);
  return path ? roundCost(pathUnits(path.model, COST_REFERENCE_SIZE, COST_REFERENCE_SIZE, path.smooth)) : IDLE_COST;
}

const radial: StudioFilterGalleryEffectDef = {
  id: "blur.radial",
  category: "blur",
  label: "방사 흐림",
  description: "중심에서 뻗는 반직선을 따라 평균해 중심으로 빨려 들거나 튀어나오는 줌 느낌을 줍니다. 바깥쪽·안쪽을 고르면 한쪽으로만 꼬리를 끌고, 중심은 그림 크기의 % 로 옮깁니다.",
  references: [
    "CLIP STUDIO PAINT · 방사 흐림(Radial blur: 세기·방향·방식·중심)",
    "Procreate · 원근 흐림 위치(Perspective Blur: Positional)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [RADIAL_AMOUNT, CENTER_X, CENTER_Y, RADIAL_DIRECTION, MODE],
  cost: radialCost(defaultParams([RADIAL_AMOUNT, CENTER_X, CENTER_Y, RADIAL_DIRECTION, MODE])),
  costFor: radialCost,
  apply: radialBlur,
};

// ── 회전 흐림 ────────────────────────────────────────────────────

const SPIN_ANGLE = paramSlider("angle", "세기(회전각)", 0, 90, 10, "°");
const SPIN_DIRECTION = paramSelect(
  "direction",
  "방향",
  paramChoices(["both", "양쪽"], ["right", "오른쪽으로 회전"], ["left", "왼쪽으로 회전"]),
  "both",
);
const SPIN_SHAPE = paramSlider("shape", "모양", 20, 500, 100, "%");
const SPIN_TILT = paramSlider("tilt", "기울기", -90, 90, 0, "°");

/** 회전 흐림 경로: 중심 둘레 타원 위 회전(타원을 원으로 편 좌표에서 각). 회전각 0 이면 null. */
function spinPath(params: StudioFilterGalleryParams, width: number, height: number): CentredPath | null {
  const sweep = (readSlider(params, SPIN_ANGLE) * Math.PI) / 180;
  if (sweep <= 0) return null;
  const centerX = (readSlider(params, CENTER_X) / 100) * width, centerY = (readSlider(params, CENTER_Y) / 100) * height;
  const direction = readSelect(params, SPIN_DIRECTION), both = direction === "both";
  // 모양 1.0 이면 원, 크면 세로로 긴 타원: 기울기 −tilt 로 돌린 좌표에서 세로를 모양으로 나눠 원으로 펴고, 그 원에서 돌린 뒤
  // 되돌린다. 원에서 돌린 각끼리는 더해진다.
  const ratio = readSlider(params, SPIN_SHAPE) / 100, tilt = (readSlider(params, SPIN_TILT) * Math.PI) / 180;
  const tiltCos = Math.cos(tilt), tiltSin = Math.sin(tilt), stretch = Math.max(1, ratio);
  // 픽셀 좌표(y 아래)에서 양의 각은 화면 시계 방향이다. 오른쪽(시계) 꼬리는 반시계 쪽(−각)을, 왼쪽 꼬리는 +각을 읽는다.
  const low = both ? -sweep / 2 : direction === "right" ? -sweep : 0;
  const high = both ? sweep / 2 : direction === "right" ? 0 : sweep;
  const model: PathModel = {
    low,
    high,
    length: (px, py) => {
      const vx = px - centerX, vy = py - centerY;
      const u = vx * tiltCos + vy * tiltSin, w = (-vx * tiltSin + vy * tiltCos) / ratio;
      return Math.sqrt(u * u + w * w) * stretch * (high - low);
    },
    jacobian: () => 1,
    position: (q) => Math.abs(q) / (both ? sweep / 2 : sweep),
    transform: (q, affine, offset) => {
      // M = R(tilt) · diag(1, ratio) · R(q) · diag(1, 1/ratio) · R(−tilt), 위치 = 중심 + M(p − 중심).
      const cos = Math.cos(q), sin = Math.sin(q);
      // N = diag(1, ratio) · R(q) · diag(1, 1/ratio)
      const n00 = cos, n01 = -sin / ratio, n10 = sin * ratio, n11 = cos;
      // N · R(−tilt), R(−tilt) = [[c, s], [−s, c]]
      const k00 = n00 * tiltCos - n01 * tiltSin, k01 = n00 * tiltSin + n01 * tiltCos;
      const k10 = n10 * tiltCos - n11 * tiltSin, k11 = n10 * tiltSin + n11 * tiltCos;
      // R(tilt) · (N · R(−tilt)), R(tilt) = [[c, −s], [s, c]]
      const m00 = tiltCos * k00 - tiltSin * k10, m01 = tiltCos * k01 - tiltSin * k11;
      const m10 = tiltSin * k00 + tiltCos * k10, m11 = tiltSin * k01 + tiltCos * k11;
      affine.set([m00, m01, m10, m11, centerX - m00 * centerX - m01 * centerY, centerY - m10 * centerX - m11 * centerY], offset);
    },
  };
  return { model, smooth: readSelect(params, MODE) === "smooth" };
}

function spinBlur(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams): void {
  if (image.width <= 0 || image.height <= 0) return;
  const path = spinPath(params, image.width, image.height);
  if (path) applyPathBlur(image, path.model, path.smooth);
}

function spinCost(params: StudioFilterGalleryParams): number {
  const path = spinPath(params, COST_REFERENCE_SIZE, COST_REFERENCE_SIZE);
  return path ? roundCost(pathUnits(path.model, COST_REFERENCE_SIZE, COST_REFERENCE_SIZE, path.smooth)) : IDLE_COST;
}

const spin: StudioFilterGalleryEffectDef = {
  id: "blur.spin",
  category: "blur",
  label: "회전 흐림",
  description: "중심 둘레의 원·타원 호를 따라 회전각만큼 평균해 도는 느낌을 줍니다. 오른쪽·왼쪽을 고르면 한쪽으로만 꼬리를 끌고, 모양(100% 원)과 기울기로 타원을 정합니다.",
  references: [
    "CLIP STUDIO PAINT · 회전 흐림(Spin blur: 세기·방향·모양·기울기·중심)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [SPIN_ANGLE, CENTER_X, CENTER_Y, SPIN_DIRECTION, SPIN_SHAPE, SPIN_TILT, MODE],
  cost: spinCost(defaultParams([SPIN_ANGLE, CENTER_X, CENTER_Y, SPIN_DIRECTION, SPIN_SHAPE, SPIN_TILT, MODE])),
  costFor: spinCost,
  apply: spinBlur,
};

/** 방향 흐림 세 효과(분류 blur). 등록부가 흐림 분류 끝에 둔다. */
export const STUDIO_FILTER_GALLERY_DIRECTIONAL_BLUR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [motion, radial, spin];
