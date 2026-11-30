/**
 * 필터 갤러리 · 렌더 · 수미나가시(먹 흘리기, `render.suminagashi`).
 *
 * 물 위에 먹과 물(계면활성제)을 번갈아 떨어뜨려 생긴 동심 고리를 부채질·휘젓기·빗질로 흘린 뒤 종이에 떠내는 마블링을, 공개 논문과 노트의
 * 변환만 보고 새로 구현했다: S. Lu·A. Jaffer·X. Jin·H. Zhao·X. Mao, "Mathematical Marbling", IEEE Computer Graphics and
 * Applications 32(6), 2012(doi:10.1109/MCG.2011.51)와 A. Jaffer 의 공개 노트 Marbling(Dropping-Paint·Mathematics·Serpentine).
 * 범위·기본값·자리 배치·색 순서·흐름 비율·소용돌이 모양은 여기서 정했다.
 *   - 방울: 중심 C·반지름 r 방울은 밖의 점 P 를 C + (P − C)·√(1 + r²/|P − C|²) 로 밀어 넓이를 지킨다(노트 Dropping-Paint). 한 자리에
 *     차례로 떨어뜨린 방울 n 개는 마지막 방울(가운데 원)부터 첫 방울(가장 바깥 고리)까지 고리 k 의 넓이가 πr_k² 인 동심 고리가 된다.
 *     그래서 픽셀에서 거꾸로 따라갈 때 한 자리를 한 번에 푼다: 자리 중심까지 제곱 거리 ρ² 가 그 자리 넓이 합 A = Σr_k² 이상이면 반지름
 *     √(ρ² − A) 자리로 돌아가고(방울 n 개의 역변환을 합친 것), 아니면 누적 넓이로 맞은 고리를 찾는다.
 *   - 흐름(부채질): 방향 M 으로 A·sin(2π(P·N)/L + φ) 만큼 미는 사인 밀기(노트 Serpentine)와, 그 수직 N 으로
 *     0.45A·sin(2π(P·M)/1.7L + φ') 만큼 미는 밀기를 차례로 건다. 미는 방향과 수직인 좌표가 그대로라 정확히 되돌린다.
 *   - 소용돌이: 중심에서 거리 h 인 점을 a(h) = S·e^(−h²/R²) 만큼 돌린다(가운데가 S 만큼 가장 많이 돌고 2R 밖은 거의 그대로, 노트
 *     Mathematics 의 거리에 따라 도는 원형 변환을 가우스 모양으로 정함). 거리가 그대로라 넓이를 지키고 정확히 되돌린다. 양수 세기는
 *     화면에서 반시계 방향이다.
 *   - 빗질: 빗살 선에서 d 떨어진 점을 z·u^d 만큼 빗질 방향 M 으로 민다(노트 Mathematics 의 tine line, u = 2^(−4/간격) — 빗살 사이
 *     가운데에서 z/4). 빗살은 그림을 빗질 방향과 수직으로 고르게 나눠 긋고, 오가기는 반 칸 어긋난 빗살로 되돌아온다. 빗살과 수직인
 *     좌표가 그대로라 정확히 되돌린다(노트: 역변환은 밀기를 뒤집은 것).
 *   - 픽셀 중심에서 이 변환들을 거꾸로(빗질 → 소용돌이 → 흐름 → 나중 자리부터 방울) 따라가며 야코비안도 함께 곱한다. 방울 자리에서
 *     반지름 ρ 의 기울기로 픽셀 한 칸이 덮는 ρ 구간을 재고, 그 구간에 걸친 고리(와 자리 밖) 색을 길이만큼 섞는다(경계가 픽셀 안에서
 *     곧고 나란하다고 보는 1차원 상자 거르기). 한 픽셀이 두 자리에 걸치면 4×4 부분 표본을 평균한다.
 *   - 바탕: 종이는 물 고리와 바탕을 종이 색으로 칠한다. 원본 그림은 처음 물 위에 원본 그림이 떠 있던 것처럼 방울·흐름이 그림을 밀어
 *     흘린다(물 고리는 종이 색, 그림 밖은 가장자리 색). 알파는 그대로 두고 알파가 0 인 픽셀은 건드리지 않는다.
 *   - 고르지 않음: 자리 크기(±35%)·고리 반지름(±30%)·먹 진하기(최대 50% 옅게)를 시드 해시로 흔든다.
 * 첫 자리는 그림 가운데, 둘째 자리부터와 소용돌이 자리는 시드로 어긋낸 R2 저불일치 수열(Roberts 2018)이라 자리·소용돌이 수를 늘려도
 * 있던 자리는 그대로다. 크기 매개변수는 문서 px 라 context.scale 을 곱한다.
 */
import { hash2 } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramColor, paramSelect, paramSlider, readColor, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const SOURCE = paramSelect("source", "바탕", paramChoices(["paper", "종이"], ["image", "원본 그림"]), "paper");
const PALETTE = paramSelect(
  "palette", "고리 색", paramChoices(["ink-water", "먹·물"], ["two-inks", "먹·물·둘째 색·물"], ["ink-second", "먹·둘째 색"]), "ink-water",
);
const INK = paramColor("ink", "먹 색", "#1b1f2c");
const SECOND = paramColor("second", "둘째 색", "#41618f");
const PAPER = paramColor("paper", "종이·물 색", "#f3eee3");
const SITES = paramSlider("sites", "방울 자리", 1, 40, 4);
const RINGS = paramSlider("rings", "자리마다 고리", 1, 60, 20);
const DROP_SIZE = paramSlider("dropSize", "방울 크기", 2, 150, 22, "px");
const VARIATION = paramSlider("variation", "고르지 않음", 0, 100, 30, "%");
const FLOW = paramSlider("flow", "흐름 세기", 0, 120, 16, "px");
const FLOW_SCALE = paramSlider("flowScale", "흐름 물결 길이", 20, 800, 220, "px");
const FLOW_ANGLE = paramSlider("flowAngle", "흐름 방향", 0, 179, 0, "°");
const SWIRLS = paramSlider("swirls", "소용돌이 수", 0, 12, 2);
const SWIRL_STRENGTH = paramSlider("swirlStrength", "소용돌이 세기", -720, 720, 150, "°");
const SWIRL_SIZE = paramSlider("swirlSize", "소용돌이 크기", 10, 500, 90, "px");
const COMB = paramSelect("comb", "빗질", paramChoices(["none", "없음"], ["one-way", "한 방향"], ["back-and-forth", "오가기"]), "none");
const TEETH = paramSlider("teeth", "빗살 수", 2, 40, 8);
const COMB_SHIFT = paramSlider("combShift", "빗질 거리", 0, 300, 60, "px");
const COMB_ANGLE = paramSlider("combAngle", "빗질 방향", 0, 359, 0, "°");
const AMOUNT = paramSlider("amount", "불투명도", 0, 100, 100, "%");

/** 효과 시드 상수(다른 효과와 자리가 겹치지 않게 섞는다). */
const SEED_SALT = 0x73756d69;
/** R2 수열의 두 무리수(평면 황금비 φ₂ 의 역수와 그 제곱). */
const R2_A = 0.7548776662466927, R2_B = 0.5698402909980532;
/** 고리 색 순서: 0 = 물(종이 색), 1 = 먹, 2 = 둘째 색. 자리마다 한 칸씩 밀어 시작한다. */
const PALETTES: Readonly<Record<string, readonly number[]>> = {
  "ink-water": [1, 0],
  "two-inks": [1, 0, 2, 0],
  "ink-second": [1, 2],
};
/** 둘째 흐름 밀기의 세기·물결 길이 비율(첫 밀기와 박자가 맞지 않게 한다). */
const CROSS_FLOW_AMPLITUDE = 0.45, CROSS_FLOW_LENGTH = 1.7;
/** 사인 표 칸 수(한 주기). */
const SINE_STEPS = 4096;
const SINE_TABLE = (() => {
  const table = new Float64Array(SINE_STEPS + 1);
  for (let index = 0; index <= SINE_STEPS; index += 1) table[index] = Math.sin((index / SINE_STEPS) * 2 * Math.PI);
  return table;
})();
/** 소용돌이 각 표: 코어 R 의 SWIRL_REACH 배까지 R/SWIRL_STEPS 간격(그 밖은 e^(−16) 아래라 돌리지 않는다). */
const SWIRL_REACH = 4, SWIRL_STEPS = 64;
/** 빗질 표 간격(px 당 칸 수)과 빗살 하나가 미치는 거리(간격의 배수, 2^(−16) 밖은 버린다). */
const COMB_STEPS_PER_PX = 4, COMB_REACH = 4;
/** 두 자리에 걸친 픽셀의 부분 표본(한 변). */
const SUBSAMPLES = 4;
/**
 * 이 위로 휜 픽셀(‖J‖²_F, 한 픽셀이 처음 물 위에서 4px 넘게 퍼짐)은 부분 표본 16개로도 풀리지 않아(센 소용돌이·짧은 흐름 물결·센 빗질),
 * 부분 표본 없이 자리마다 1차원 상자 거르기를 이어 붙인 근사로 칠한다(작업량이 픽셀당 한 번 따라가기에 묶인다).
 */
const TANGLED = 16;
/** 이 위로 휜 픽셀(‖J‖²_F, 한 픽셀이 처음 물 위에서 100px 넘게 퍼짐)은 거르기가 뜻이 없어 그 자리부터 픽셀 중심 한 점으로 따라간다. */
const SCATTERED = 1e4;

/** 한 주기를 [0, 1) 로 둔 사인(표 선형 보간). */
function periodicSine(turns: number): number {
  const position = (turns - Math.floor(turns)) * SINE_STEPS, index = position | 0;
  return SINE_TABLE[index]! + (SINE_TABLE[index + 1]! - SINE_TABLE[index]!) * (position - index);
}

const fraction = (value: number): number => value - Math.floor(value);

/**
 * 방울 자리: 중심, 고리 k(1 = 첫 방울 = 가장 바깥, n = 가운데)마다 누적 넓이 A_k = Σ_{m≥k} r_m²(A_{n+1} = 0)와 그 제곱근 B_k(고리 바깥
 * 반지름), 고리 색, 가운데부터 B_k 까지 반지름으로 적분한 색(어떤 반지름 구간의 색 합도 이분 탐색 두 번으로 구한다).
 */
interface Drops {
  readonly count: number;
  readonly rings: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly cumulative: Float64Array;
  readonly bounds: Float64Array;
  readonly red: Float32Array;
  readonly green: Float32Array;
  readonly blue: Float32Array;
  readonly prefixRed: Float64Array;
  readonly prefixGreen: Float64Array;
  readonly prefixBlue: Float64Array;
}

function buildDrops(params: StudioFilterGalleryParams, width: number, height: number, scale: number, seed: number): Drops {
  const count = Math.round(readSlider(params, SITES)), rings = Math.round(readSlider(params, RINGS));
  const radius = readSlider(params, DROP_SIZE) * scale, variation = readSlider(params, VARIATION) / 100;
  const order = PALETTES[readSelect(params, PALETTE)] ?? PALETTES["ink-water"]!;
  const paper = readColor(params, PAPER), colors = [paper, readColor(params, INK), readColor(params, SECOND)] as const;
  const x = new Float64Array(count), y = new Float64Array(count);
  const cumulative = new Float64Array(count * (rings + 1)), bounds = new Float64Array(count * (rings + 1));
  const red = new Float32Array(count * rings), green = new Float32Array(count * rings), blue = new Float32Array(count * rings);
  const prefixRed = new Float64Array(count * (rings + 1)), prefixGreen = new Float64Array(count * (rings + 1));
  const prefixBlue = new Float64Array(count * (rings + 1));
  const offsetX = hash2(1, 0, seed), offsetY = hash2(2, 0, seed);
  for (let site = 0; site < count; site += 1) {
    x[site] = site === 0 ? width / 2 : (0.08 + 0.84 * fraction(offsetX + site * R2_A)) * width;
    y[site] = site === 0 ? height / 2 : (0.08 + 0.84 * fraction(offsetY + site * R2_B)) * height;
    const siteRadius = radius * (1 + variation * 0.7 * (hash2(site, 3, seed) - 0.5));
    const base = site * (rings + 1);
    for (let ring = rings; ring >= 1; ring -= 1) {
      const r = siteRadius * (1 + variation * 0.6 * (hash2(site, 100 + ring, seed) - 0.5));
      cumulative[base + ring - 1] = cumulative[base + ring]! + r * r;
      bounds[base + ring - 1] = Math.sqrt(cumulative[base + ring - 1]!);
      const index = site * rings + ring - 1, kind = order[(site + ring - 1) % order.length]!, color = colors[kind]!;
      // 먹·둘째 색 고리는 진하기를 흔든다(종이 색 쪽으로 최대 50%).
      const strength = kind === 0 ? 1 : 1 - variation * 0.5 * hash2(site, 200 + ring, seed);
      red[index] = paper[0] + (color[0] - paper[0]) * strength;
      green[index] = paper[1] + (color[1] - paper[1]) * strength;
      blue[index] = paper[2] + (color[2] - paper[2]) * strength;
      const width = bounds[base + ring - 1]! - bounds[base + ring]!;
      prefixRed[base + ring - 1] = prefixRed[base + ring]! + red[index]! * width;
      prefixGreen[base + ring - 1] = prefixGreen[base + ring]! + green[index]! * width;
      prefixBlue[base + ring - 1] = prefixBlue[base + ring]! + blue[index]! * width;
    }
  }
  return { count, rings, x, y, cumulative, bounds, red, green, blue, prefixRed, prefixGreen, prefixBlue };
}

/** 빗질 밀기 표: 빗살과 수직인 좌표 n(px)마다 빗질 방향 밀기 z·Σ ±2^(−4|n − n_j|/간격). */
interface Comb {
  readonly mx: number;
  readonly my: number;
  readonly nx: number;
  readonly ny: number;
  readonly start: number;
  readonly table: Float64Array;
}

function buildComb(params: StudioFilterGalleryParams, width: number, height: number, scale: number): Comb | null {
  const mode = readSelect(params, COMB), shift = readSlider(params, COMB_SHIFT) * scale;
  if (mode === "none" || shift <= 0) return null;
  const angle = (readSlider(params, COMB_ANGLE) * Math.PI) / 180;
  // 빗질 방향 M 은 화면 반시계(0° 오른쪽, 90° 위), 빗살 위치는 수직 좌표 n = P·N.
  const mx = Math.cos(angle), my = -Math.sin(angle), nx = Math.sin(angle), ny = Math.cos(angle);
  const corners = [0, nx * width, ny * height, nx * width + ny * height];
  const low = Math.min(...corners), high = Math.max(...corners), teeth = Math.round(readSlider(params, TEETH));
  const gap = (high - low) / teeth;
  if (!(gap > 1e-6)) return null;
  const start = low - 1, steps = Math.ceil((high - low + 2) * COMB_STEPS_PER_PX) + 2;
  const table = new Float64Array(steps), decay = (4 * Math.LN2) / gap;
  const passes: readonly (readonly [number, number])[] = mode === "back-and-forth" ? [[0.5, 1], [1, -1]] : [[0.5, 1]];
  for (let step = 0; step < steps; step += 1) {
    const n = start + step / COMB_STEPS_PER_PX;
    let sum = 0;
    for (const [phase, sign] of passes) {
      const nearest = Math.round((n - low) / gap - phase);
      for (let tooth = Math.max(0, nearest - COMB_REACH); tooth <= Math.min(teeth - 1, nearest + COMB_REACH); tooth += 1) {
        sum += sign * Math.exp(-decay * Math.abs(n - (low + (tooth + phase) * gap)));
      }
    }
    table[step] = shift * sum;
  }
  return { mx, my, nx, ny, start, table };
}

/** 소용돌이: 중심들과, 거리 h 마다 돌림각 a·cos a·sin a 표(코어 R 의 SWIRL_REACH 배까지). */
interface Swirls {
  readonly count: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly reach: number;
  readonly invStep: number;
  /** a'(h)/h = −2a/R² 의 −2/R². */
  readonly slope: number;
  readonly angle: Float64Array;
  readonly cos: Float64Array;
  readonly sin: Float64Array;
}

function buildSwirls(params: StudioFilterGalleryParams, width: number, height: number, scale: number, seed: number): Swirls | null {
  const count = Math.round(readSlider(params, SWIRLS)), strength = (readSlider(params, SWIRL_STRENGTH) * Math.PI) / 180;
  if (count <= 0 || strength === 0) return null;
  const core = readSlider(params, SWIRL_SIZE) * scale;
  const x = new Float64Array(count), y = new Float64Array(count);
  const offsetX = hash2(3, 1, seed), offsetY = hash2(4, 1, seed);
  for (let index = 0; index < count; index += 1) {
    x[index] = (0.15 + 0.7 * fraction(offsetX + index * R2_A)) * width;
    y[index] = (0.15 + 0.7 * fraction(offsetY + index * R2_B)) * height;
  }
  const step = core / SWIRL_STEPS, size = SWIRL_REACH * SWIRL_STEPS + 2;
  const angle = new Float64Array(size), cos = new Float64Array(size), sin = new Float64Array(size);
  for (let index = 0; index < size; index += 1) {
    angle[index] = strength * Math.exp(-((index / SWIRL_STEPS) ** 2));
    cos[index] = Math.cos(angle[index]!);
    sin[index] = Math.sin(angle[index]!);
  }
  return { count, x, y, reach: SWIRL_REACH * core, invStep: 1 / step, slope: -2 / (core * core), angle, cos, sin };
}

function applySuminagashi(
  image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: { readonly seed: number; readonly scale: number },
): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const amount = readSlider(params, AMOUNT) / 100;
  if (amount <= 0) return;
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const seed = ((context.seed | 0) ^ SEED_SALT) | 0;
  const drops = buildDrops(params, width, height, scale, seed);
  const comb = buildComb(params, width, height, scale), swirls = buildSwirls(params, width, height, scale, seed);
  const flowAmplitude = readSlider(params, FLOW) * scale, flowLength = readSlider(params, FLOW_SCALE) * scale;
  const crossAmplitude = CROSS_FLOW_AMPLITUDE * flowAmplitude, crossLength = CROSS_FLOW_LENGTH * flowLength;
  const flowAngle = (readSlider(params, FLOW_ANGLE) * Math.PI) / 180, flowTurns = 1 / flowLength, crossTurns = 1 / crossLength;
  const flowSlope = flowAmplitude * 2 * Math.PI * flowTurns, crossSlope = crossAmplitude * 2 * Math.PI * crossTurns;
  const fmx = Math.cos(flowAngle), fmy = -Math.sin(flowAngle), fnx = Math.sin(flowAngle), fny = Math.cos(flowAngle);
  const phase1 = hash2(5, 2, seed), phase2 = hash2(6, 2, seed);
  const useImage = readSelect(params, SOURCE) === "image", paper = readColor(params, PAPER);
  const source = useImage ? new Uint8ClampedArray(data) : null;
  const { count: siteCount, rings, x: siteX, y: siteY, cumulative, bounds, red: ringRed, green: ringGreen, blue: ringBlue } = drops;
  const { prefixRed, prefixGreen, prefixBlue } = drops;
  const combTable = comb?.table, combLast = combTable ? combTable.length - 2 : 0;
  const inverseTotal = new Float64Array(siteCount);
  for (let site = 0; site < siteCount; site += 1) inverseTotal[site] = 1 / cumulative[site * (rings + 1)]!;

  // 매끄러운 부분(빗질·소용돌이·흐름)의 역변환과 야코비안 J = ∂(qx, qy)/∂(px, py). 결과는 qx·qy·j00~j11 에 둔다.
  let qx = 0, qy = 0, j00 = 1, j01 = 0, j10 = 0, j11 = 1;
  const smooth = (px: number, py: number): void => {
    let x = px, y = py, a00 = 1, a01 = 0, a10 = 0, a11 = 1;
    if (comb && combTable) {
      const position = (x * comb.nx + y * comb.ny - comb.start) * COMB_STEPS_PER_PX;
      const index = Math.max(0, Math.min(combLast, Math.floor(position))), weight = Math.min(1, Math.max(0, position - index));
      const low = combTable[index]!, step = combTable[index + 1]! - low, shift = low + step * weight, slope = step * COMB_STEPS_PER_PX;
      x -= shift * comb.mx;
      y -= shift * comb.my;
      // q' = q − D(n)M → J = I − D'(n)·M Nᵀ(처음이라 그대로 둔다).
      a00 = 1 - slope * comb.mx * comb.nx; a01 = -slope * comb.mx * comb.ny;
      a10 = -slope * comb.my * comb.nx; a11 = 1 - slope * comb.my * comb.ny;
    }
    if (swirls) {
      for (let index = swirls.count - 1; index >= 0; index -= 1) {
        const cx = swirls.x[index]!, cy = swirls.y[index]!, vx = x - cx, vy = y - cy, distance = Math.sqrt(vx * vx + vy * vy);
        if (distance >= swirls.reach) continue;
        const position = distance * swirls.invStep, cell = position | 0, weight = position - cell;
        const turn = swirls.angle[cell]! + (swirls.angle[cell + 1]! - swirls.angle[cell]!) * weight;
        const c = swirls.cos[cell]! + (swirls.cos[cell + 1]! - swirls.cos[cell]!) * weight;
        const s = swirls.sin[cell]! + (swirls.sin[cell + 1]! - swirls.sin[cell]!) * weight;
        // 정방향은 화면 반시계로 a(h) 돌림(y 가 아래로 자람), 거꾸로는 q' = C + R(a)v(R 은 그림 좌표의 [[c, −s], [s, c]]).
        x = cx + vx * c - vy * s;
        y = cy + vx * s + vy * c;
        // J ← (R(a) + a'(h)/h·(R(a + π/2)v)vᵀ)·J, a'(h)/h = −2a/R².
        const k = swirls.slope * turn, wx = -s * vx - c * vy, wy = c * vx - s * vy;
        const d00 = c + k * wx * vx, d01 = -s + k * wx * vy, d10 = s + k * wy * vx, d11 = c + k * wy * vy;
        const b00 = d00 * a00 + d01 * a10, b01 = d00 * a01 + d01 * a11, b10 = d10 * a00 + d11 * a10, b11 = d10 * a01 + d11 * a11;
        a00 = b00; a01 = b01; a10 = b10; a11 = b11;
      }
    }
    if (flowAmplitude > 0) {
      // 둘째 밀기(수직 N 으로)를 먼저 되돌린 뒤 첫 밀기(M 으로)를 되돌린다. J ← (I − κ·밀기 방향·좌표 방향ᵀ)·J.
      const t2 = (x * fmx + y * fmy) * crossTurns + phase2;
      const cross = crossAmplitude * periodicSine(t2), kappa2 = crossSlope * periodicSine(t2 + 0.25);
      x -= cross * fnx;
      y -= cross * fny;
      const b00 = a00 - kappa2 * fnx * (fmx * a00 + fmy * a10), b01 = a01 - kappa2 * fnx * (fmx * a01 + fmy * a11);
      const b10 = a10 - kappa2 * fny * (fmx * a00 + fmy * a10), b11 = a11 - kappa2 * fny * (fmx * a01 + fmy * a11);
      const t1 = (x * fnx + y * fny) * flowTurns + phase1;
      const along = flowAmplitude * periodicSine(t1), kappa1 = flowSlope * periodicSine(t1 + 0.25);
      x -= along * fmx;
      y -= along * fmy;
      a00 = b00 - kappa1 * fmx * (fnx * b00 + fny * b10); a01 = b01 - kappa1 * fmx * (fnx * b01 + fny * b11);
      a10 = b10 - kappa1 * fmy * (fnx * b00 + fny * b10); a11 = b11 - kappa1 * fmy * (fnx * b01 + fny * b11);
    }
    qx = x; qy = y; j00 = a00; j01 = a01; j10 = a10; j11 = a11;
  };

  // 방울 자리를 last 부터 0 까지 거꾸로 따라간다: 맞은 고리 번호(자리 × 고리 + 고리 − 1)나 −1(바탕, 처음 자리는 originX·originY).
  let originX = 0, originY = 0;
  const traceSites = (last: number, startX: number, startY: number): number => {
    let x = startX, y = startY;
    for (let site = last; site >= 0; site -= 1) {
      const cx = siteX[site]!, cy = siteY[site]!, vx = x - cx, vy = y - cy, squared = vx * vx + vy * vy;
      const base = site * (rings + 1), total = cumulative[base]!;
      if (squared < total) {
        // 누적 넓이 A_k > ρ² 인 가장 큰 k(1~n)가 맞은 고리다.
        let low = 1, high = rings;
        while (low < high) {
          const middle = (low + high + 1) >> 1;
          if (cumulative[base + middle - 1]! > squared) low = middle;
          else high = middle - 1;
        }
        return site * rings + low - 1;
      }
      const factor = Math.sqrt(1 - total / squared);
      x = cx + vx * factor;
      y = cy + vy * factor;
    }
    originX = x;
    originY = y;
    return -1;
  };

  // 바탕 색: 종이이거나, 처음 자리의 원본 그림(알파를 곱해 쌍선형, 그림 밖은 가장자리).
  let red = 0, green = 0, blue = 0;
  const background = (): void => {
    if (!source) {
      red = paper[0]; green = paper[1]; blue = paper[2];
      return;
    }
    const fx = Math.min(width - 1, Math.max(0, originX - 0.5)), fy = Math.min(height - 1, Math.max(0, originY - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
    const wx = fx - x0, wy = fy - y0;
    const o00 = (y0 * width + x0) * 4, o10 = (y0 * width + x1) * 4, o01 = (y1 * width + x0) * 4, o11 = (y1 * width + x1) * 4;
    const w00 = (1 - wx) * (1 - wy) * source[o00 + 3]!, w10 = wx * (1 - wy) * source[o10 + 3]!;
    const w01 = (1 - wx) * wy * source[o01 + 3]!, w11 = wx * wy * source[o11 + 3]!;
    const a = w00 + w10 + w01 + w11;
    if (a < 1e-3) {
      red = paper[0]; green = paper[1]; blue = paper[2];
      return;
    }
    red = (source[o00]! * w00 + source[o10]! * w10 + source[o01]! * w01 + source[o11]! * w11) / a;
    green = (source[o00 + 1]! * w00 + source[o10 + 1]! * w10 + source[o01 + 1]! * w01 + source[o11 + 1]! * w11) / a;
    blue = (source[o00 + 2]! * w00 + source[o10 + 2]! * w10 + source[o01 + 2]! * w01 + source[o11 + 2]! * w11) / a;
  };
  const shade = (hit: number): void => {
    if (hit < 0) background();
    else {
      red = ringRed[hit]!; green = ringGreen[hit]!; blue = ringBlue[hit]!;
    }
  };

  // 자리 site 의 반지름 구간 [low, high](0 ≤ low ≤ high ≤ 바깥 반지름)에 걸친 고리 색을 길이 × weight 만큼 더한다: 가운데부터의 색
  // 적분 F(ρ) = P_{j+1} + 색_j·(ρ − B_{j+1})(j 는 ρ 가 든 고리)의 차.
  let sumRed = 0, sumGreen = 0, sumBlue = 0;
  const ringAt = (base: number, value: number): number => {
    // 경계 B_k > value 인 가장 큰 k(바깥 경계와 같거나 크면 1).
    let ring = 1, top = rings;
    while (ring < top) {
      const middle = (ring + top + 1) >> 1;
      if (bounds[base + middle - 1]! > value) ring = middle;
      else top = middle - 1;
    }
    return ring;
  };
  const addRings = (site: number, low: number, high: number, weight: number): void => {
    const base = site * (rings + 1), colors = site * rings - 1;
    const upper = ringAt(base, high), lower = ringAt(base, low);
    const above = high - bounds[base + upper]!, below = low - bounds[base + lower]!;
    sumRed += weight * (prefixRed[base + upper]! + ringRed[colors + upper]! * above - prefixRed[base + lower]! - ringRed[colors + lower]! * below);
    sumGreen += weight
      * (prefixGreen[base + upper]! + ringGreen[colors + upper]! * above - prefixGreen[base + lower]! - ringGreen[colors + lower]! * below);
    sumBlue += weight
      * (prefixBlue[base + upper]! + ringBlue[colors + upper]! * above - prefixBlue[base + lower]! - ringBlue[colors + lower]! * below);
  };

  // 픽셀 하나: 상자 거르기 색을 red·green·blue 에 두고 true, 두 자리에 걸치면 false(부분 표본으로).
  const shadePixel = (px: number, py: number): boolean => {
    smooth(px, py);
    // J 는 a00~a11 / unscale 로 둔다(자리마다 1/g 배를 나누지 않고 unscale 에 g 를 곱한다).
    let x = qx, y = qy, a00 = j00, a01 = j01, a10 = j10, a11 = j11, unscale = 1, remaining = 1, straddled = false;
    sumRed = 0; sumGreen = 0; sumBlue = 0;
    for (let site = siteCount - 1; site >= 0; site -= 1) {
      const cx = siteX[site]!, cy = siteY[site]!, vx = x - cx, vy = y - cy, squared = vx * vx + vy * vy;
      const base = site * (rings + 1), total = cumulative[base]!;
      // 빠른 판정: 반 칸 ≤ ‖J‖_F/2 라 (ρ² − A − ‖J‖²_F/4)² ≥ A·‖J‖²_F(괄호 ≥ 0)이면 픽셀 전체가 자리 밖이다. ‖J‖²_F = F/unscale² 를
      // 넣고 unscale² 를 곱해 나눗셈·제곱근 없이 판정한다.
      const frobenius = a00 * a00 + a01 * a01 + a10 * a10 + a11 * a11, weight = unscale * unscale;
      if (frobenius > SCATTERED * weight) {
        shade(traceSites(site, x, y));
        red = sumRed + red * remaining; green = sumGreen + green * remaining; blue = sumBlue + blue * remaining;
        return true;
      }
      const margin = (squared - total) * weight - frobenius / 4;
      if (!(margin >= 0 && margin * margin >= total * frobenius * weight)) {
        const tangled = frobenius > TANGLED * weight;
        const rho = Math.sqrt(squared), outer = bounds[base]!;
        // 픽셀 한 칸이 덮는 ρ 길이 = |∇ρ| = |Jᵀv|/ρ(가운데에서는 국소 배율 √|det J|).
        let span: number;
        if (rho > 1e-9) {
          const gx = vx * a00 + vy * a10, gy = vx * a01 + vy * a11;
          span = Math.sqrt(gx * gx + gy * gy) / (rho * unscale);
        } else span = Math.sqrt(Math.abs(a00 * a11 - a01 * a10)) / unscale;
        const half = span / 2;
        if (rho - half < outer) {
          // 이 자리에 걸친다: 안쪽 몫은 고리 색, 바깥 몫은 자리 밖에서 이어 따라간 색.
          if (straddled && !tangled) return false;
          if (!(span > 1e-12)) {
            // 국소 배율이 0 인 점(접힘): 픽셀 중심 한 점으로 칠한다.
            shade(traceSites(site, x, y));
            red = sumRed + red * remaining; green = sumGreen + green * remaining; blue = sumBlue + blue * remaining;
            return true;
          }
          const low = rho - half, high = Math.min(outer, rho + half);
          let inside: number;
          if (low >= 0) {
            addRings(site, low, high, remaining / span);
            inside = (high - low) / span;
          } else {
            // 픽셀이 자리 중심을 넘으면 넘은 몫을 반대쪽 같은 반지름으로 접는다.
            const folded = Math.min(outer, -low);
            addRings(site, 0, high, remaining / span);
            addRings(site, 0, folded, remaining / span);
            inside = (high + folded) / span;
          }
          const outside = remaining * Math.max(0, 1 - inside);
          if (outside <= 1e-9) {
            red = sumRed; green = sumGreen; blue = sumBlue;
            return true;
          }
          if (rho < outer) {
            // 중심이 안쪽: 바깥 몫 가운데(ρ = (바깥 반지름 + ρ + 반 칸)/2)에서 이 자리를 되돌린 뒤 앞 자리들을 이어 따라간다.
            // 그 점이 앞 자리의 고리에 떨어지면 바깥 몫이 한 색이라 볼 수 없어 부분 표본으로 넘긴다.
            const target = (outer + rho + half) / 2, along = rho > 1e-9 ? Math.sqrt(Math.max(0, target * target - total)) / rho : 0;
            const hit = traceSites(site - 1, rho > 1e-9 ? cx + vx * along : cx + Math.sqrt(Math.max(0, target * target - total)), cy + vy * along);
            if (hit >= 0 && !tangled) return false;
            shade(hit);
            red = sumRed + red * outside; green = sumGreen + green * outside; blue = sumBlue + blue * outside;
            return true;
          }
          remaining = outside;
          straddled = true;
        }
      }
      // 자리 밖: 방울 n 개를 한 번에 되돌린다(g = √(1 − A/ρ²)). J ← (g·I + A/(g·ρ⁴)·v vᵀ)·J = (1/g)(g²·I + A/ρ⁴·v vᵀ)·J 라
      // 괄호만 곱하고 1/g 는 unscale 에 g 로 곱한다.
      const ratio = total / squared, squaredFactor = Math.max(1e-12, 1 - ratio), factor = Math.sqrt(squaredFactor);
      const coefficient = ratio * ratio * inverseTotal[site]!;
      const d00 = squaredFactor + coefficient * vx * vx, d01 = coefficient * vx * vy, d11 = squaredFactor + coefficient * vy * vy;
      const b00 = d00 * a00 + d01 * a10, b01 = d00 * a01 + d01 * a11, b10 = d01 * a00 + d11 * a10, b11 = d01 * a01 + d11 * a11;
      a00 = b00; a01 = b01; a10 = b10; a11 = b11;
      unscale *= factor;
      x = cx + vx * factor;
      y = cy + vy * factor;
    }
    originX = x;
    originY = y;
    background();
    red = sumRed + red * remaining; green = sumGreen + green * remaining; blue = sumBlue + blue * remaining;
    return true;
  };

  const inverse = 1 / (SUBSAMPLES * SUBSAMPLES);
  for (let y = 0, offset = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, offset += 4) {
      if (data[offset + 3] === 0) continue;
      let r: number, g: number, b: number;
      if (shadePixel(x + 0.5, y + 0.5)) {
        r = red; g = green; b = blue;
      } else {
        r = 0; g = 0; b = 0;
        for (let sy = 0; sy < SUBSAMPLES; sy += 1) {
          for (let sx = 0; sx < SUBSAMPLES; sx += 1) {
            smooth(x + (sx + 0.5) / SUBSAMPLES, y + (sy + 0.5) / SUBSAMPLES);
            shade(traceSites(siteCount - 1, qx, qy));
            r += red; g += green; b += blue;
          }
        }
        r *= inverse; g *= inverse; b *= inverse;
      }
      data[offset] = data[offset]! + (r - data[offset]!) * amount;
      data[offset + 1] = data[offset + 1]! + (g - data[offset + 1]!) * amount;
      data[offset + 2] = data[offset + 2]! + (b - data[offset + 2]!) * amount;
    }
  }
}

/**
 * 작업량: 2026-11-30 실측(512² 사진형 그림, 보정 효과 14종과 번갈아 잼) — 픽셀 고정 약 2.2 단위(고리 안 픽셀의 누적 적분 포함) + 자리마다
 * 약 0.5(자리 밖 역변환의 직렬 나눗셈·제곱근) + 소용돌이마다 약 0.45 + 흐름 약 0.8 + 빗질 약 0.6 + 원본 그림 바탕 약 0.9, × 1.15.
 * 측정(자리 1~40, 고리 1~60, 소용돌이 0~12·세기 ±720°·크기 10~500, 흐름 물결 길이 20, 빗살 40·거리 300, 원본 그림, 그 조합)은 모두
 * 이 값 이하다. 휜 픽셀의 부분 표본을 거르고(TANGLED) 크게 퍼진 픽셀을 한 점으로 따라가(SCATTERED) 센 왜곡이 작업량을 키우지 않는다.
 */
const suminagashiCost = (params: StudioFilterGalleryParams): number => {
  const swirls = readSlider(params, SWIRL_STRENGTH) === 0 ? 0 : Math.round(readSlider(params, SWIRLS));
  const units = 2.2 + 0.5 * Math.round(readSlider(params, SITES)) + 0.45 * swirls
    + (readSlider(params, FLOW) > 0 ? 0.8 : 0)
    + (readSelect(params, COMB) !== "none" && readSlider(params, COMB_SHIFT) > 0 ? 0.6 : 0)
    + (readSelect(params, SOURCE) === "image" ? 0.9 : 0);
  return Math.ceil(units * 1.15 * 10 - 1e-9) / 10;
};

const suminagashi: StudioFilterGalleryEffectDef = {
  id: "render.suminagashi",
  category: "render",
  label: "수미나가시(먹 흘리기)",
  description: "물 위에 먹과 물을 번갈아 떨어뜨린 동심 고리를 부채질·소용돌이·빗질로 흘린 마블링 무늬를 그립니다. 원본 그림을 바탕으로 고르면 그림이 물결에 밀려 흐릅니다.",
  references: [
    "Lu·Jaffer·Jin·Zhao·Mao, Mathematical Marbling(IEEE CG&A 32(6), 2012: 방울·빗살 변환)",
    "https://people.csail.mit.edu/jaffer/Marbling/Dropping-Paint",
    "https://people.csail.mit.edu/jaffer/Marbling/Mathematics",
    "https://people.csail.mit.edu/jaffer/Marbling/Serpentine",
  ],
  params: [
    SOURCE, PALETTE, INK, SECOND, PAPER, SITES, RINGS, DROP_SIZE, VARIATION, FLOW, FLOW_SCALE, FLOW_ANGLE, SWIRLS, SWIRL_STRENGTH,
    SWIRL_SIZE, COMB, TEETH, COMB_SHIFT, COMB_ANGLE, AMOUNT,
  ],
  cost: suminagashiCost({}),
  costFor: suminagashiCost,
  apply: applySuminagashi,
};

/** 수미나가시 효과(분류 render). 등록부가 렌더 분류 끝(두 색 노이즈 뒤)에 둔다. */
export const STUDIO_FILTER_GALLERY_SUMINAGASHI_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [suminagashi];
