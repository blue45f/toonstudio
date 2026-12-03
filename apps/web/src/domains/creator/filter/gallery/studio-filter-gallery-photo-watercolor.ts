/**
 * 필터 갤러리 · 자동 수채화(`artistic.photo-watercolor`) — 그림을 투명 안료 세 겹(유약)으로 나눠 종이 위에 다시 칠한다.
 *
 * Curtis·Anderson·Seims·Fleischer·Salesin "Computer-Generated Watercolor"(SIGGRAPH 1997,
 * https://grail.cs.washington.edu/projects/watercolor/)의 5절 Kubelka-Munk(KM) 광학 모델과 6.2절 자동 수채화(색 분해 + 붓질
 * 계획)를 기능 설명으로 삼아 새로 구현했다. 논문의 유체 시뮬레이션 붓질 계획은 아래의 그림 공간 근사로 대신했다.
 *   - 안료(5.1절): 안료마다 흰 바탕 위 단위 두께 색 Rw(색 매개변수)와 검은 바탕 위 색 Rb = Rw·(0.02 + 0.9·불투명도)에서 채널마다
 *     a = ½(Rw + (Rb − Rw + 1)/Rb), b = √(a² − 1), S = (1/b)·arcoth((b² − (a − Rw)(a − 1))/(b(1 − Rw))) 로 산란 S 를 거꾸로
 *     구한다(흡수 K = S(a − 1) 는 아래 식에 a·b 로 들어간다). 0 < Rb < Rw < 1 이 되게 Rw 를 0.02~0.97 로 자르고, 계산은 sRGB 를
 *     푼 선형 빛에서 한다.
 *   - 층 합성(5.2절): 두께 x 인 층의 반사·투과 R = sinh(bSx)/c, T = b/c(c = a·sinh(bSx) + b·cosh(bSx))를 Kubelka 합성식
 *     R = R₁ + T₁²R₂/(1 − R₁R₂)로 종이 색 위에 첫 겹부터 차례로 쌓는다.
 *   - 색 분해(6.2절): 겹마다 두께 0~최대(3 × 농도 범위)를 (R, T) 여섯 값의 맨해튼 거리가 같은 간격이 되게 m = 20 단계로 나누고
 *     (논문은 이분법, 여기서는 같은 호 길이), m³ 조합의 합성 색을 3차원 트리에 넣는다. 1/255 격자에서 같은 색이 되는 조합은
 *     안료 합이 가장 적은 것만 남긴다(논문의 가지치기). 픽셀마다 sRGB 거리로 가장 가까운 조합을 찾되, RGB 를 64³ 칸으로 나눠
 *     칸 가운데 색으로 칸마다 한 번만 찾는다. 같은 안료·불투명도·농도·종이 색이면 분해 표를 다시 쓴다(최근 4개).
 *   - 붓질 계획 대신: 단순화 반지름만큼 흐린 그림을 나눈다(논문이 저주파 차이만 보는 것과 같은 뜻). 조합이 20 단계로 끊겨 경계가
 *     계단지지 않게 겹마다 안료량(단계 번호 비율)을 1px 상자 흐림한 뒤, 덧칠 단계 수만큼의 평평한 바림으로 나눠 쌓는다(마른
 *     바림 위 덧칠). 바림 경계 안쪽은 4.3.3절 가장자리 짙어짐처럼 경계로 밀려 쌓인 안료로 짙게 하고(안료량에서 반지름 2px 상자
 *     흐림을 두 번 거친 안료량을 뺀 양수 몫), 4.5절 과립처럼 종이 높이(4px 크기 2옥타브 값 노이즈)가 낮은 골에 안료를 더 앉히며,
 *     겹마다 다른 48px 크기 3옥타브 노이즈(6px 격자 값을 쌍선형으로 이음)로 물이 흐른 얼룩을 남긴다.
 * 위 근사의 반지름·노이즈 크기·세기 배율, 기본 안료 세 색, 칸 수는 여기서 정했고 단계 수 m = 20 은 논문 값이다. 하이라이트를 덜어 내는
 * 매트, 겹마다 다른 영역의 안료, 실제 물 흐름 시뮬레이션은 없다. 알파는 그대로 두고 완전히 투명한 픽셀은 건드리지 않으며, 흐림은
 * 알파를 곱해 숨은 RGB 가 새지 않게 한다. 투명한 곳은 안료가 없는 종이로 보아 모양 경계 안쪽에도 가장자리가 짙어진다.
 * px 매개변수와 노이즈 크기는 문서 px 라 context.scale 을 곱하고, 노이즈는 context.seed 로 정한다.
 * cost 21.6 은 2026-12-03 실측이다(문서 3절 방법, 512² 사진형 그림 × 1.15). 기본값과 무거운 값(단순화 0·30px, 가장자리 짙어짐
 * 0%, 과립·물 얼룩 0·100%, 덧칠 단계 16, 농도 300%·불투명도 100%, 모두 최대인 불투명 그림)을 두 번 재어 가장 큰 모두 최대의
 * 21.53 을 0.1 단위로 올렸다(기본값 17.2~20.6, 단순화 0 은 9.8~11.8). 분해 표를 새로 만드는 약 20~30ms 는 픽셀 수와 상관없는
 * 고정 시간이라 넣지 않았다.
 */
import { boxBlurPlane, fbm2, gaussianPlane } from "./studio-filter-gallery-kernel-utils";
import { paramColor, paramSlider, readColor, readSlider } from "./studio-filter-gallery-param-specs";

import type { Rgb } from "./studio-filter-gallery-param-specs";
import type {
  StudioFilterGalleryContext, StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const PW_PIGMENT_1 = paramColor("pigment1", "첫 겹 안료", "#fae11e");
const PW_PIGMENT_2 = paramColor("pigment2", "둘째 겹 안료", "#d7286e");
const PW_PIGMENT_3 = paramColor("pigment3", "셋째 겹 안료", "#0a78e1");
const PW_OPACITY = paramSlider("opacity", "안료 불투명도", 0, 100, 0, "%");
const PW_DENSITY = paramSlider("density", "농도 범위", 25, 300, 100, "%");
const PW_WASHES = paramSlider("washes", "덧칠 단계", 2, 16, 6);
const PW_SOFTNESS = paramSlider("softness", "단순화", 0, 30, 3, "px");
const PW_EDGE = paramSlider("edgeDarkening", "가장자리 짙어짐", 0, 100, 50, "%");
const PW_GRANULATION = paramSlider("granulation", "과립", 0, 100, 35, "%");
const PW_FLOW = paramSlider("flow", "물 얼룩", 0, 100, 35, "%");
const PW_PAPER = paramColor("paper", "종이 색", "#fbf8f0");

/** 색 분해 단계 수(논문 6.2절 m). */
const STEPS = 20;
/** 겹 수(논문 6.2절 n). */
const GLAZES = 3;
/** 농도 범위 100% 일 때 겹 하나의 최대 두께(단위 두께의 배수). */
const BASE_MAX_THICKNESS = 3;
/** 렌더 두께 표가 덮는 범위(최대 두께의 배수). 가장자리 짙어짐·과립·얼룩이 최대 두께를 넘긴다. */
const TABLE_RANGE = 3;
const TABLE_SIZE = 1024;
/** RGB 한 채널을 나누는 칸 수(64 칸 = 4 단계씩). */
const LOOKUP_BITS = 6;
/** 가장자리 짙어짐의 상자 흐림 반지름(문서 px, 두 번 거친다). */
const EDGE_RADIUS = 2;
const EDGE_GAIN = 2;
const PAPER_GRAIN = 4;
const GRANULATION_GAIN = 0.4;
const FLOW_SIZE = 48;
const FLOW_GAIN = 0.35;
const CACHE_LIMIT = 4;

const SRGB_TO_LINEAR = new Float32Array(256);
for (let value = 0; value < 256; value += 1) {
  const c = value / 255;
  SRGB_TO_LINEAR[value] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const ENCODE_SIZE = 8192;
const LINEAR_TO_SRGB = new Uint8ClampedArray(ENCODE_SIZE + 1);
for (let index = 0; index <= ENCODE_SIZE; index += 1) {
  const c = index / ENCODE_SIZE;
  LINEAR_TO_SRGB[index] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
}
const toSrgbUnit = (linear: number): number =>
  linear <= 0.0031308 ? linear * 12.92 : 1.055 * Math.min(1, linear) ** (1 / 2.4) - 0.055;

/** KM 안료 한 개(채널마다 a, b, S). */
interface Pigment {
  readonly a: Float64Array;
  readonly b: Float64Array;
  readonly s: Float64Array;
}

/** 흰 바탕·검은 바탕 위 단위 두께 색에서 KM 계수를 거꾸로 구한다(논문 5.1절). */
function pigmentFrom(color: Rgb, opacity: number): Pigment {
  const a = new Float64Array(3), b = new Float64Array(3), s = new Float64Array(3);
  for (let channel = 0; channel < 3; channel += 1) {
    const white = Math.min(0.97, Math.max(0.02, SRGB_TO_LINEAR[color[channel]!]!));
    const black = white * (0.02 + 0.9 * opacity);
    const aValue = 0.5 * (white + (black - white + 1) / black), bValue = Math.sqrt(aValue * aValue - 1);
    const z = (bValue * bValue - (aValue - white) * (aValue - 1)) / (bValue * (1 - white));
    a[channel] = aValue;
    b[channel] = bValue;
    s[channel] = (0.5 * Math.log((z + 1) / (z - 1))) / bValue;
  }
  return { a, b, s };
}

/** 두께 x 층의 반사·투과를 out[0..2] = R, out[3..5] = T 로 낸다(논문 5.2절). */
function layerOptics(pigment: Pigment, thickness: number, out: Float64Array): void {
  for (let channel = 0; channel < 3; channel += 1) {
    const bValue = pigment.b[channel]!, bsx = bValue * pigment.s[channel]! * thickness;
    const sinh = Math.sinh(bsx), c = pigment.a[channel]! * sinh + bValue * Math.cosh(bsx);
    out[channel] = sinh / c;
    out[channel + 3] = bValue / c;
  }
}

/** (R, T) 여섯 값의 맨해튼 호 길이가 같은 간격이 되는 STEPS 개 두께(0 부터 최대까지). */
function stepThicknesses(pigment: Pigment, maxThickness: number): Float64Array {
  const samples = 256, cumulative = new Float64Array(samples + 1), current = new Float64Array(6), previous = new Float64Array(6);
  previous.set([0, 0, 0, 1, 1, 1]);
  for (let index = 1; index <= samples; index += 1) {
    layerOptics(pigment, (maxThickness * index) / samples, current);
    let distance = 0;
    for (let k = 0; k < 6; k += 1) distance += Math.abs(current[k]! - previous[k]!);
    cumulative[index] = cumulative[index - 1]! + distance;
    previous.set(current);
  }
  const out = new Float64Array(STEPS), total = cumulative[samples]!;
  let cursor = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const target = (total * step) / (STEPS - 1);
    while (cursor < samples - 1 && cumulative[cursor + 1]! < target) cursor += 1;
    const span = cumulative[cursor + 1]! - cumulative[cursor]!;
    const fraction = span > 0 ? Math.min(1, Math.max(0, (target - cumulative[cursor]!) / span)) : 0;
    out[step] = (maxThickness * (cursor + fraction)) / samples;
  }
  out[STEPS - 1] = maxThickness;
  return out;
}

/** 정적 3차원 트리(가운데 값 분할, 배열 하나에 묻은 꼴). */
interface ColorTree {
  readonly points: Float32Array;
  readonly order: Int32Array;
}

function selectNth(tree: ColorTree, low: number, high: number, nth: number, axis: number): void {
  const { points, order } = tree;
  let lo = low, hi = high - 1;
  while (lo < hi) {
    const pivot = points[order[(lo + hi) >> 1]! * 3 + axis]!;
    let i = lo, j = hi;
    while (i <= j) {
      while (points[order[i]! * 3 + axis]! < pivot) i += 1;
      while (points[order[j]! * 3 + axis]! > pivot) j -= 1;
      if (i <= j) {
        const swap = order[i]!;
        order[i] = order[j]!;
        order[j] = swap;
        i += 1;
        j -= 1;
      }
    }
    if (nth <= j) hi = j;
    else if (nth >= i) lo = i;
    else return;
  }
}

function buildTree(tree: ColorTree, low: number, high: number, axis: number): void {
  if (high - low < 2) return;
  const middle = (low + high) >> 1, next = axis === 2 ? 0 : axis + 1;
  selectNth(tree, low, high, middle, axis);
  buildTree(tree, low, middle, next);
  buildTree(tree, middle + 1, high, next);
}

interface TreeQuery {
  x: number;
  y: number;
  z: number;
  best: number;
  distance: number;
}

function searchTree(tree: ColorTree, query: TreeQuery, low: number, high: number, axis: number): void {
  if (low >= high) return;
  const middle = (low + high) >> 1, id = tree.order[middle]!, offset = id * 3, { points } = tree;
  const dx = query.x - points[offset]!, dy = query.y - points[offset + 1]!, dz = query.z - points[offset + 2]!;
  const distance = dx * dx + dy * dy + dz * dz;
  if (distance < query.distance) {
    query.distance = distance;
    query.best = id;
  }
  const diff = axis === 0 ? dx : axis === 1 ? dy : dz, next = axis === 2 ? 0 : axis + 1;
  const nearLow = diff < 0;
  searchTree(tree, query, nearLow ? low : middle + 1, nearLow ? middle : high, next);
  if (diff * diff < query.distance) searchTree(tree, query, nearLow ? middle + 1 : low, nearLow ? high : middle, next);
}

/** 한 안료·불투명도·농도·종이 색 조합의 분해 표. */
interface Separation {
  readonly tree: ColorTree;
  /** 트리 점마다 겹별 단계 번호(점 × 3). */
  readonly stepsOf: Uint8Array;
  /** RGB 칸 → 트리 점 번호(−1 은 아직 찾지 않음). */
  readonly lookup: Int32Array;
  /** 겹마다 단계 두께(STEPS 개). */
  readonly thickness: readonly Float64Array[];
  /** 겹마다 두께 → (R·T) 표. 칸마다 R0 R1 R2 T0 T1 T2. */
  readonly optics: readonly Float32Array[];
  readonly tableScale: number;
  readonly paper: Float64Array;
}

function buildSeparation(pigments: readonly Pigment[], maxThickness: number, paperColor: Rgb): Separation {
  const thickness = pigments.map((pigment) => stepThicknesses(pigment, maxThickness));
  const layer = new Float64Array(6);
  // 겹·단계마다 (R, T) 를 미리 구한다.
  const stepOptics = pigments.map((pigment, glaze) => {
    const table = new Float64Array(STEPS * 6);
    for (let step = 0; step < STEPS; step += 1) {
      layerOptics(pigment, thickness[glaze]![step]!, layer);
      table.set(layer, step * 6);
    }
    return table;
  });
  const paper = new Float64Array(3);
  for (let channel = 0; channel < 3; channel += 1) paper[channel] = SRGB_TO_LINEAR[paperColor[channel]!]!;
  // 안료 합이 적은 조합부터 넣고, 1/255 격자에서 이미 있는 색은 버린다.
  const total = STEPS ** GLAZES, combos: number[] = [];
  for (let combo = 0; combo < total; combo += 1) combos.push(combo);
  const amount = (combo: number) =>
    thickness[0]![Math.floor(combo / (STEPS * STEPS))]! + thickness[1]![Math.floor(combo / STEPS) % STEPS]! + thickness[2]![combo % STEPS]!;
  const amounts = new Float64Array(total);
  for (let combo = 0; combo < total; combo += 1) amounts[combo] = amount(combo);
  combos.sort((left, right) => amounts[left]! - amounts[right]! || left - right);
  const seen = new Set<number>(), points: number[] = [], steps: number[] = [];
  for (const combo of combos) {
    const indices = [Math.floor(combo / (STEPS * STEPS)), Math.floor(combo / STEPS) % STEPS, combo % STEPS];
    let key = 0;
    const rgb = [0, 0, 0];
    for (let channel = 0; channel < 3; channel += 1) {
      let reflectance = paper[channel]!;
      for (let glaze = 0; glaze < GLAZES; glaze += 1) {
        const base = indices[glaze]! * 6, table = stepOptics[glaze]!;
        const r = table[base + channel]!, t = table[base + 3 + channel]!;
        reflectance = r + (t * t * reflectance) / (1 - r * reflectance);
      }
      rgb[channel] = toSrgbUnit(reflectance);
      key = key * 256 + Math.round(rgb[channel]! * 255);
    }
    if (seen.has(key)) continue;
    seen.add(key);
    points.push(rgb[0]!, rgb[1]!, rgb[2]!);
    steps.push(indices[0]!, indices[1]!, indices[2]!);
  }
  const count = points.length / 3, order = new Int32Array(count);
  for (let index = 0; index < count; index += 1) order[index] = index;
  const tree: ColorTree = { points: Float32Array.from(points), order };
  buildTree(tree, 0, count, 0);
  // 렌더용 두께 → (R, T) 표.
  const range = maxThickness * TABLE_RANGE, tableScale = TABLE_SIZE / range;
  const optics = pigments.map((pigment) => {
    const table = new Float32Array((TABLE_SIZE + 1) * 6);
    for (let index = 0; index <= TABLE_SIZE; index += 1) {
      layerOptics(pigment, index / tableScale, layer);
      table.set(layer, index * 6);
    }
    return table;
  });
  return {
    tree, stepsOf: Uint8Array.from(steps), lookup: new Int32Array(1 << (LOOKUP_BITS * 3)).fill(-1), thickness, optics, tableScale, paper,
  };
}

const CACHE: { key: string; separation: Separation }[] = [];

function separationFor(colors: readonly Rgb[], opacity: number, maxThickness: number, paper: Rgb): Separation {
  const key = `${colors.map((color) => color.join(",")).join("|")}|${opacity}|${maxThickness}|${paper.join(",")}`;
  const found = CACHE.findIndex((entry) => entry.key === key);
  if (found >= 0) {
    const [entry] = CACHE.splice(found, 1);
    CACHE.unshift(entry!);
    return entry!.separation;
  }
  const separation = buildSeparation(colors.map((color) => pigmentFrom(color, opacity)), maxThickness, paper);
  CACHE.unshift({ key, separation });
  if (CACHE.length > CACHE_LIMIT) CACHE.pop();
  return separation;
}

/** RGB 칸의 가장 가까운 조합(트리 점 번호). 칸마다 한 번만 찾는다. */
function nearestCombo(separation: Separation, query: TreeQuery, red: number, green: number, blue: number): number {
  const shift = 8 - LOOKUP_BITS;
  const cell = ((red >> shift) << (LOOKUP_BITS * 2)) | ((green >> shift) << LOOKUP_BITS) | (blue >> shift);
  const cached = separation.lookup[cell]!;
  if (cached >= 0) return cached;
  const half = (1 << shift) / 2;
  query.x = (((red >> shift) << shift) + half) / 255;
  query.y = (((green >> shift) << shift) + half) / 255;
  query.z = (((blue >> shift) << shift) + half) / 255;
  query.best = 0;
  query.distance = Number.POSITIVE_INFINITY;
  searchTree(separation.tree, query, 0, separation.tree.order.length, 0);
  separation.lookup[cell] = query.best;
  return query.best;
}

/** 단계 비율(0~1, 1 을 넘으면 마지막 간격으로 늘림) → 두께. */
function thicknessAt(steps: Float64Array, amount: number): number {
  const position = amount * (STEPS - 1);
  if (position <= 0) return 0;
  if (position >= STEPS - 1) return steps[STEPS - 1]! + (position - (STEPS - 1)) * (steps[STEPS - 1]! - steps[STEPS - 2]!);
  const lower = Math.floor(position);
  return steps[lower]! + (steps[lower + 1]! - steps[lower]!) * (position - lower);
}

/**
 * 안료량(0~1)을 washes 개의 평평한 바림 합으로 나눈다. j 번째 바림은 안료량 × washes 가 j − 0.5 를 넘는 곳에 칠하고, 경계는
 * 바림 한 단의 0.25 폭에서 smoothstep 으로 잇는다(경계 구간이 겹치지 않아 걸친 바림은 하나뿐이다).
 */
function layerWashes(amount: number, washes: number): number {
  const level = amount * washes, whole = Math.max(0, Math.min(washes, Math.floor(level + 0.375)));
  if (whole >= washes) return 1;
  const t = 4 * (level - whole) - 1.5;
  return (whole + (t <= 0 ? 0 : t * t * (3 - 2 * t))) / washes;
}

/** 단순화 반지름만큼 흐린(알파를 곱한) 색을 평면 4개(R·G·B 는 0~255, 알파 0~1)로 낸다. 모두 불투명하면 알파 평면은 흐리지 않는다. */
function softenedPlanes(image: StudioFilterGalleryImage, radius: number): Float32Array[] {
  const { width, height, data } = image, count = width * height;
  const planes = [new Float32Array(count), new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  let opaque = true;
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    const alpha = data[offset + 3]! / 255;
    if (alpha < 1) opaque = false;
    planes[0]![index] = data[offset]! * alpha;
    planes[1]![index] = data[offset + 1]! * alpha;
    planes[2]![index] = data[offset + 2]! * alpha;
    planes[3]![index] = alpha;
  }
  if (radius < 0.5) return planes;
  for (let channel = 0; channel < (opaque ? 3 : 4); channel += 1) gaussianPlane(planes[channel]!, width, height, radius);
  return planes;
}

/** 겹마다 물 얼룩 노이즈(−1~1)를 거친 격자에 미리 구한다. 낮은 주파수라 격자 사이는 쌍선형으로 잇는다. */
interface FlowGrid {
  readonly values: Float32Array;
  readonly columns: number;
  readonly rows: number;
  readonly spacing: number;
}

function flowGrid(width: number, height: number, size: number, seed: number): FlowGrid {
  const spacing = Math.max(1, size / 8), columns = Math.ceil(width / spacing) + 2, rows = Math.ceil(height / spacing) + 2;
  const values = new Float32Array(GLAZES * columns * rows);
  for (let glaze = 0, index = 0; glaze < GLAZES; glaze += 1) {
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1, index += 1) {
        const noise = fbm2((column * spacing) / size, (row * spacing) / size, seed + glaze * 7919, 3);
        values[index] = Math.max(-1, Math.min(1, (noise - 0.5) * 4));
      }
    }
  }
  return { values, columns, rows, spacing };
}

/** 격자에서 (column + fx, row + fy) 의 물 얼룩 값. */
function sampleFlow(grid: FlowGrid, glaze: number, row: number, fy: number, column: number, fx: number): number {
  const base = (glaze * grid.rows + row) * grid.columns + column, { values, columns } = grid;
  const top = values[base]! + (values[base + 1]! - values[base]!) * fx;
  const bottom = values[base + columns]! + (values[base + columns + 1]! - values[base + columns]!) * fx;
  return top + (bottom - top) * fy;
}

function applyPhotoWatercolor(
  image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext,
): void {
  const { width, height, data } = image, count = width * height;
  if (count === 0) return;
  const scale = context.scale > 0 ? context.scale : 1;
  const colors = [readColor(params, PW_PIGMENT_1), readColor(params, PW_PIGMENT_2), readColor(params, PW_PIGMENT_3)];
  const opacity = readSlider(params, PW_OPACITY) / 100;
  const maxThickness = (BASE_MAX_THICKNESS * readSlider(params, PW_DENSITY)) / 100;
  const separation = separationFor(colors, opacity, maxThickness, readColor(params, PW_PAPER));
  const washes = Math.round(readSlider(params, PW_WASHES));
  const edge = readSlider(params, PW_EDGE) / 100, granulation = readSlider(params, PW_GRANULATION) / 100;
  const flow = readSlider(params, PW_FLOW) / 100;
  // 1) 흐린 그림을 나눠 겹마다 안료량(단계 비율)을 평면 0~2 에 바림으로 쌓는다.
  const planes = softenedPlanes(image, readSlider(params, PW_SOFTNESS) * scale);
  const query: TreeQuery = { x: 0, y: 0, z: 0, best: 0, distance: 0 };
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    const coverage = planes[3]![index]!;
    if (data[offset + 3] === 0 || coverage <= 1e-6) {
      planes[0]![index] = planes[1]![index] = planes[2]![index] = 0;
      continue;
    }
    const red = Math.min(255, Math.round(planes[0]![index]! / coverage));
    const green = Math.min(255, Math.round(planes[1]![index]! / coverage));
    const blue = Math.min(255, Math.round(planes[2]![index]! / coverage));
    const point = nearestCombo(separation, query, red, green, blue) * 3;
    for (let glaze = 0; glaze < GLAZES; glaze += 1) planes[glaze]![index] = separation.stepsOf[point + glaze]! / (STEPS - 1);
  }
  // 조합이 20 단계로 끊겨 바림 경계가 계단지지 않게 안료량을 살짝 흐린 뒤 바림으로 나눈다.
  const antialias = Math.max(1, Math.round(scale));
  for (let glaze = 0; glaze < GLAZES; glaze += 1) {
    const plane = planes[glaze]!;
    boxBlurPlane(plane, width, height, antialias);
    for (let index = 0; index < count; index += 1) plane[index] = layerWashes(plane[index]!, washes);
  }
  // 2) 가장자리 짙어짐: 바림 경계 안쪽(안료량 − 흐린 안료량 > 0)에 안료를 더 쌓는다.
  const scratch = planes[3]!, rimRadius = Math.max(1, Math.round(EDGE_RADIUS * scale));
  if (edge > 0) {
    for (let glaze = 0; glaze < GLAZES; glaze += 1) {
      const plane = planes[glaze]!;
      scratch.set(plane);
      boxBlurPlane(scratch, width, height, rimRadius);
      boxBlurPlane(scratch, width, height, rimRadius);
      for (let index = 0; index < count; index += 1) {
        const rim = plane[index]! - scratch[index]!;
        if (rim > 0) plane[index] = plane[index]! + EDGE_GAIN * edge * rim;
      }
    }
  }
  // 3) 과립·물 얼룩으로 두께를 고르고 종이 위에 쌓는다.
  const grainSize = PAPER_GRAIN * scale, paperSeed = (context.seed ^ 0x5a17) | 0;
  const mottles = flow > 0 ? flowGrid(width, height, FLOW_SIZE * scale, (context.seed ^ 0x2c3e) | 0) : null;
  const { optics, tableScale, thickness, paper } = separation;
  const reflectance = new Float64Array(3);
  const flowStep = mottles ? 1 / mottles.spacing : 0;
  for (let y = 0, index = 0; y < height; y += 1) {
    const flowRow = Math.floor(y * flowStep), flowFy = y * flowStep - flowRow;
    for (let x = 0; x < width; x += 1, index += 1) {
      const offset = index * 4;
      if (data[offset + 3] === 0) continue;
      const flowColumn = Math.floor(x * flowStep), flowFx = x * flowStep - flowColumn;
      const grain = granulation > 0 ? Math.max(-1, Math.min(1, (fbm2(x / grainSize, y / grainSize, paperSeed, 2) - 0.5) * 4)) : 0;
      const paperShade = 1 - 0.05 * granulation * grain, settle = 1 - GRANULATION_GAIN * granulation * grain;
      reflectance[0] = paper[0]! * paperShade;
      reflectance[1] = paper[1]! * paperShade;
      reflectance[2] = paper[2]! * paperShade;
      for (let glaze = 0; glaze < GLAZES; glaze += 1) {
        const amount = planes[glaze]![index]!;
        if (amount <= 0) continue;
        const mottle = mottles ? sampleFlow(mottles, glaze, flowRow, flowFy, flowColumn, flowFx) : 0;
        const depth = thicknessAt(thickness[glaze]!, amount) * settle * (1 + FLOW_GAIN * flow * mottle);
        const position = Math.max(0, Math.min(TABLE_SIZE, depth * tableScale)), lower = Math.min(TABLE_SIZE - 1, Math.floor(position));
        const fraction = position - lower, table = optics[glaze]!, base = lower * 6;
        for (let channel = 0; channel < 3; channel += 1) {
          const r = table[base + channel]! + (table[base + 6 + channel]! - table[base + channel]!) * fraction;
          const t = table[base + 3 + channel]! + (table[base + 9 + channel]! - table[base + 3 + channel]!) * fraction;
          const below = reflectance[channel]!;
          reflectance[channel] = r + (t * t * below) / (1 - r * below);
        }
      }
      for (let channel = 0; channel < 3; channel += 1) {
        data[offset + channel] = LINEAR_TO_SRGB[Math.round(Math.max(0, Math.min(1, reflectance[channel]!)) * ENCODE_SIZE)]!;
      }
    }
  }
}

const photoWatercolor: StudioFilterGalleryEffectDef = {
  id: "artistic.photo-watercolor",
  category: "artistic",
  label: "자동 수채화",
  description:
    "그림을 투명 안료 세 겹으로 나눠 종이 위에 수채 바림처럼 다시 칠해요. 안료 색과 불투명도·농도 범위로 물감을 고르고, 덧칠 단계·단순화로 바림 수와 뭉개짐을, 가장자리 짙어짐·과립·물 얼룩으로 마른 물감의 흔적을 정해요.",
  references: [
    "Curtis·Anderson·Seims·Fleischer·Salesin, Computer-Generated Watercolor(SIGGRAPH 1997: 5절 Kubelka-Munk 안료·6.2절 자동 수채화)",
    "https://grail.cs.washington.edu/projects/watercolor/",
  ],
  params: [
    PW_PIGMENT_1, PW_PIGMENT_2, PW_PIGMENT_3, PW_OPACITY, PW_DENSITY, PW_WASHES, PW_SOFTNESS, PW_EDGE, PW_GRANULATION, PW_FLOW, PW_PAPER,
  ],
  cost: 21.6,
  apply: applyPhotoWatercolor,
};

/** 자동 수채화 효과(분류 artistic). 등록부가 예술 효과의 확장 계열 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_PHOTO_WATERCOLOR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [photoWatercolor];
