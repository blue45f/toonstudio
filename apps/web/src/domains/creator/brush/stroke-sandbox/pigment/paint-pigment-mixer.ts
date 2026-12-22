/**
 * 물감 혼합기(toonstudio-paint-pigment-v1): 실제 물감처럼 섞이는 색 혼합.
 *
 * 색 하나를 네 물감(흰색·노랑·파랑·자홍)의 농도와 잔차로 바꾼 뒤, 농도와 잔차를 비율대로 섞고 다시 색으로 바꾼다.
 *  - 농도 → 색: 31밴드 두 상수 Kubelka–Munk(흡수 K와 산란 S를 따로 더한다) + Saunderson 표면 보정 + CIE 측색.
 *    다항식 근사를 거치지 않고 실행 시간에 스펙트럼을 직접 계산한다.
 *  - 색 → 농도: 농도 단체(합 1, 0 이상) 위에서 감쇠 뉴턴법을 되풀이해 가장 가까운 배합을 찾는다.
 *  - 잔차 = 입력 색 − 배합의 색. 물감으로 만들 수 없는 색도 이 값 덕분에 그대로 돌아온다(끝점 무손실).
 *
 * 두 경로가 있다.
 *  - 검증 경로(rgbToPaintPigment·mixRgbPaintPigments 등): 매번 배합을 풀고 입력을 검사하며 동결된 값을 돌려준다.
 *  - 고속 경로(mixSrgb8PaintPigmentInto): 33³ 농도 표를 삼선형으로 읽는다. 표는 이 함수를 처음 부를 때 한 번만 굽는다.
 *    잔차는 읽어 낸 농도로 정확히 다시 계산하므로 표의 오차가 끝점에는 나타나지 않는다.
 *
 * 안료 상수의 출처와 실측·합성 구분은 paint-pigment-model.generated.ts 와
 * third_party/usgs-spectral-library/README.md 에 있다.
 */
import {
  PAINT_PIGMENT_ABSORPTION,
  PAINT_PIGMENT_BAND_COUNT,
  PAINT_PIGMENT_EXTERNAL_REFLECTANCE,
  PAINT_PIGMENT_INTERNAL_REFLECTANCE,
  PAINT_PIGMENT_SCATTERING,
  PAINT_PIGMENT_TO_LINEAR_SRGB,
} from "./paint-pigment-model.generated";

export const PAINT_PIGMENT_MODEL_ID = "toonstudio-paint-pigment-v1";

/** 감마 인코딩된 sRGB 세 채널(0~1). */
export type PaintPigmentRgb = readonly [number, number, number];

export interface PaintPigment {
  /** 흰색·노랑·파랑·자홍 물감의 농도. 0 이상이고 합이 1이다. */
  readonly concentrations: readonly [number, number, number, number];
  /** 입력 색 − 배합의 색(감마 인코딩 sRGB). 물감으로 만들 수 있는 색이면 0에 가깝다. */
  readonly residual: PaintPigmentRgb;
}

/** 밴드 하나에 K 4개, S 4개, 색 행렬 3개를 이어 붙인다. 안쪽 반복문이 메모리를 차례로 읽게 하려는 배치다. */
const BAND_STRIDE = 11;
const SPECTRUM_LENGTH = PAINT_PIGMENT_BAND_COUNT * BAND_STRIDE;
const SPECTRUM = Float64Array.from({ length: SPECTRUM_LENGTH }, (_, index) => {
  const band = Math.floor(index / BAND_STRIDE);
  const slot = index % BAND_STRIDE;
  if (slot < 4) return PAINT_PIGMENT_ABSORPTION[slot][band];
  return slot < 8 ? PAINT_PIGMENT_SCATTERING[slot - 4][band] : PAINT_PIGMENT_TO_LINEAR_SRGB[slot - 8][band];
});
const INTERNAL = PAINT_PIGMENT_INTERNAL_REFLECTANCE;
const TRANSMITTED = (1 - PAINT_PIGMENT_EXTERNAL_REFLECTANCE) * (1 - PAINT_PIGMENT_INTERNAL_REFLECTANCE);

/** 농도 검사에서 부동소수 오차로 봐주는 폭. */
const NEGATIVE_CONCENTRATION_TOLERANCE = 1e-9;
const CONCENTRATION_SUM_TOLERANCE = 1e-6;

/**
 * 밝기 오차를 색조 오차의 1/6로 친다. 물감으로 만들 수 없는 색에서 색상을 먼저 맞추고 밝기 차이를 잔차에 남기기
 * 위해서다. 비중을 키우면 검정과 흰색을 섞은 회색이 보라를 띤다. 식으로는 |오차|² − NEUTRAL_DISCOUNT·(세 채널 오차의 합)² 이다.
 */
const LIGHTNESS_ERROR_WEIGHT = 1 / 6;
const NEUTRAL_DISCOUNT = (1 - LIGHTNESS_ERROR_WEIGHT) / 3;

/** 출발점 격자의 분할 수. 배합 455개가 나온다. */
const START_DIVISIONS = 12;
const MAXIMUM_ITERATIONS = 60;
const EXACT_TOLERANCE = 1e-9;
/** 마지막 걸음이 이보다 작으면 남은 오차는 그 제곱쯤이라, 표의 보간 오차(농도 약 1e-3)에 견주면 없는 것과 같다. */
const TABLE_TOLERANCE = 1e-4;

const TABLE_SIZE = 33;
const TABLE_CELLS = TABLE_SIZE - 1;
const TABLE_STEP_GREEN = TABLE_SIZE * 4;
const TABLE_STEP_BLUE = TABLE_SIZE * TABLE_SIZE * 4;

const LINEAR_SEGMENT = 0.0031308;

function encodeSrgb(linear: number): number {
  return linear <= LINEAR_SEGMENT ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
}

const clampUnit = (value: number): number => (value > 0 ? (value < 1 ? value : 1) : 0);

/** mixes[offset..offset+3] 의 배합 → 그 색. 농도는 비율만 뜻이 있으므로 합이 1이 아니어도 된다. */
function writeModelColor(mixes: Float64Array, offset: number, out: Float64Array): void {
  const white = mixes[offset];
  const yellow = mixes[offset + 1];
  const blue = mixes[offset + 2];
  const magenta = mixes[offset + 3];
  let linearRed = 0;
  let linearGreen = 0;
  let linearBlue = 0;
  for (let at = 0; at < SPECTRUM_LENGTH; at += BAND_STRIDE) {
    const ratio = (white * SPECTRUM[at] + yellow * SPECTRUM[at + 1] + blue * SPECTRUM[at + 2] + magenta * SPECTRUM[at + 3])
      / (white * SPECTRUM[at + 4] + yellow * SPECTRUM[at + 5] + blue * SPECTRUM[at + 6] + magenta * SPECTRUM[at + 7]);
    const layer = 1 + ratio - Math.sqrt(ratio * (ratio + 2));
    const reflectance = TRANSMITTED * layer / (1 - INTERNAL * layer);
    linearRed += reflectance * SPECTRUM[at + 8];
    linearGreen += reflectance * SPECTRUM[at + 9];
    linearBlue += reflectance * SPECTRUM[at + 10];
  }
  out[0] = encodeSrgb(linearRed);
  out[1] = encodeSrgb(linearGreen);
  out[2] = encodeSrgb(linearBlue);
}

/* ------------------------------------------------------------------ 색 → 배합 풀이 */

/**
 * 배합 c 둘레에서 "목표색과의 오차"를 다른 배합 x 의 이차식으로 본 것. 단체 위(Σx = 1)에서
 *   오차(x) ≈ |Σ x_i·points_i|² + Σ x_i·x_j·curvature_ij
 * 이다. |·|² 은 밝기 오차를 덜 세는 위의 가중 제곱합이다. points_i 는 (배합의 색 − 목표색) + 물감 i 를 늘릴 때의 색
 * 변화이고, curvature 는 색이 배합에 따라 휘는 만큼의 2차 항이다. 색은 농도의 비율에만 달려 있어
 * Σ c_i·∂색/∂c_i = 0 이고, 그래서 따로 남는 1차 항이 없다.
 */
interface LocalModel {
  /** 물감 4 × 채널 3. */
  readonly points: Float64Array;
  /** 4×4 대칭 행렬. 아래 삼각만 채운다. */
  readonly curvature: Float64Array;
}

const createLocalModel = (): LocalModel => ({ points: new Float64Array(12), curvature: new Float64Array(16) });

/** 밴드마다 물감별 ∂(K/S)/∂c 4개, 반사율의 2차 미분, 반사율의 1차 미분/산란을 적어 두는 임시 칸. */
const bandTerms = new Float64Array(PAINT_PIGMENT_BAND_COUNT * 6);

/** 배합 mix 둘레의 이차식을 model 에 쓰고, mix 자신의 오차(가중 제곱합)를 돌려준다. */
function writeLocalModel(mix: Float64Array, red: number, green: number, blue: number, model: LocalModel): number {
  const { points, curvature } = model;
  let linearRed = 0;
  let linearGreen = 0;
  let linearBlue = 0;
  points.fill(0);
  curvature.fill(0);
  for (let at = 0, term = 0; at < SPECTRUM_LENGTH; at += BAND_STRIDE, term += 6) {
    const scattering = mix[0] * SPECTRUM[at + 4] + mix[1] * SPECTRUM[at + 5] + mix[2] * SPECTRUM[at + 6] + mix[3] * SPECTRUM[at + 7];
    const ratio = (mix[0] * SPECTRUM[at] + mix[1] * SPECTRUM[at + 1] + mix[2] * SPECTRUM[at + 2] + mix[3] * SPECTRUM[at + 3]) / scattering;
    const root = Math.sqrt(ratio * (ratio + 2));
    const layer = 1 + ratio - root;
    const surface = 1 - INTERNAL * layer;
    const reflectance = TRANSMITTED * layer / surface;
    const matrixRed = SPECTRUM[at + 8];
    const matrixGreen = SPECTRUM[at + 9];
    const matrixBlue = SPECTRUM[at + 10];
    linearRed += reflectance * matrixRed;
    linearGreen += reflectance * matrixGreen;
    linearBlue += reflectance * matrixBlue;
    // q = K/S 로 쓰면 R∞'(q) = −R∞/root, R∞''(q) = 1/root³ 이다. 나머지는 Saunderson 식의 연쇄 법칙이다.
    const layerSlope = -layer / root;
    const slope = -reflectance / (root * surface);
    bandTerms[term + 4] = TRANSMITTED * (1 / (root * root * root) + 2 * INTERNAL * layerSlope * layerSlope / surface) / (surface * surface);
    bandTerms[term + 5] = slope / scattering;
    for (let pigment = 0; pigment < 4; pigment += 1) {
      const ratioSlope = (SPECTRUM[at + pigment] - ratio * SPECTRUM[at + 4 + pigment]) / scattering;
      bandTerms[term + pigment] = ratioSlope;
      points[pigment * 3] += slope * ratioSlope * matrixRed;
      points[pigment * 3 + 1] += slope * ratioSlope * matrixGreen;
      points[pigment * 3 + 2] += slope * ratioSlope * matrixBlue;
    }
  }
  const encodedRed = encodeSrgb(linearRed);
  const encodedGreen = encodeSrgb(linearGreen);
  const encodedBlue = encodeSrgb(linearBlue);
  const errorRed = encodedRed - red;
  const errorGreen = encodedGreen - green;
  const errorBlue = encodedBlue - blue;
  const total = errorRed + errorGreen + errorBlue;
  const weightRed = errorRed - NEUTRAL_DISCOUNT * total;
  const weightGreen = errorGreen - NEUTRAL_DISCOUNT * total;
  const weightBlue = errorBlue - NEUTRAL_DISCOUNT * total;
  // 감마 인코딩의 기울기는 (인코딩 값 + 0.055)/(2.4·선형 값), 2차 미분은 −(7/12)·기울기/선형 값이다.
  const slopeRed = linearRed <= LINEAR_SEGMENT ? 12.92 : (encodedRed + 0.055) / (2.4 * linearRed);
  const slopeGreen = linearGreen <= LINEAR_SEGMENT ? 12.92 : (encodedGreen + 0.055) / (2.4 * linearGreen);
  const slopeBlue = linearBlue <= LINEAR_SEGMENT ? 12.92 : (encodedBlue + 0.055) / (2.4 * linearBlue);
  const bendRed = linearRed <= LINEAR_SEGMENT ? 0 : -weightRed * 7 / (12 * linearRed * slopeRed);
  const bendGreen = linearGreen <= LINEAR_SEGMENT ? 0 : -weightGreen * 7 / (12 * linearGreen * slopeGreen);
  const bendBlue = linearBlue <= LINEAR_SEGMENT ? 0 : -weightBlue * 7 / (12 * linearBlue * slopeBlue);

  const pullRed = weightRed * slopeRed;
  const pullGreen = weightGreen * slopeGreen;
  const pullBlue = weightBlue * slopeBlue;
  for (let at = 0, term = 0; at < SPECTRUM_LENGTH; at += BAND_STRIDE, term += 6) {
    const pull = pullRed * SPECTRUM[at + 8] + pullGreen * SPECTRUM[at + 9] + pullBlue * SPECTRUM[at + 10];
    const half = 0.5 * pull * bandTerms[term + 4];
    const cross = pull * bandTerms[term + 5];
    const slope0 = bandTerms[term];
    const slope1 = bandTerms[term + 1];
    const slope2 = bandTerms[term + 2];
    const slope3 = bandTerms[term + 3];
    const part0 = half * slope0 - cross * SPECTRUM[at + 4];
    const part1 = half * slope1 - cross * SPECTRUM[at + 5];
    const part2 = half * slope2 - cross * SPECTRUM[at + 6];
    const part3 = half * slope3 - cross * SPECTRUM[at + 7];
    curvature[0] += 2 * part0 * slope0;
    curvature[4] += part1 * slope0 + part0 * slope1;
    curvature[5] += 2 * part1 * slope1;
    curvature[8] += part2 * slope0 + part0 * slope2;
    curvature[9] += part2 * slope1 + part1 * slope2;
    curvature[10] += 2 * part2 * slope2;
    curvature[12] += part3 * slope0 + part0 * slope3;
    curvature[13] += part3 * slope1 + part1 * slope3;
    curvature[14] += part3 * slope2 + part2 * slope3;
    curvature[15] += 2 * part3 * slope3;
  }
  for (let row = 0; row < 4; row += 1) {
    const changeRed = points[row * 3] * slopeRed;
    const changeGreen = points[row * 3 + 1] * slopeGreen;
    const changeBlue = points[row * 3 + 2] * slopeBlue;
    const rowPull = weightRed * changeRed + weightGreen * changeGreen + weightBlue * changeBlue;
    points[row * 3] = changeRed;
    points[row * 3 + 1] = changeGreen;
    points[row * 3 + 2] = changeBlue;
    for (let column = 0; column <= row; column += 1) {
      const otherRed = points[column * 3];
      const otherGreen = points[column * 3 + 1];
      const otherBlue = points[column * 3 + 2];
      curvature[row * 4 + column] += bendRed * changeRed * otherRed + bendGreen * changeGreen * otherGreen + bendBlue * changeBlue * otherBlue
        + rowPull + weightRed * otherRed + weightGreen * otherGreen + weightBlue * otherBlue;
    }
  }
  for (let at = 0; at < 12; at += 3) {
    points[at] += errorRed;
    points[at + 1] += errorGreen;
    points[at + 2] += errorBlue;
  }
  return errorRed * weightRed + errorGreen * weightGreen + errorBlue * weightBlue;
}

/** 물감 넷의 부분집합 15개. 많이 섞는 쪽부터 본다. */
const PIGMENT_SUBSETS: readonly (readonly number[])[] = [
  [0, 1, 2, 3], [0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3],
  [0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3], [0], [1], [2], [3],
];
const solution = new Float64Array(4);
const trial = new Float64Array(4);
const candidate = new Float64Array(4);
const gram = new Float64Array(16);
const factor = new Float64Array(16);
const multipliers = new Float64Array(4);
let currentModel = createLocalModel();
let trialModel = createLocalModel();

/** 부분집합의 G 를 촐레스키로 분해하며 앞쪽 대입까지 끝낸다. 양의 정부호가 아니면 false 다. */
function factorizeSubset(subset: readonly number[]): boolean {
  for (let row = 0; row < subset.length; row += 1) {
    let value = 1;
    for (let column = 0; column < row; column += 1) {
      let sum = gram[subset[row] * 4 + subset[column]];
      for (let inner = 0; inner < column; inner += 1) sum -= factor[row * 4 + inner] * factor[column * 4 + inner];
      factor[row * 4 + column] = sum / factor[column * 4 + column];
      value -= factor[row * 4 + column] * multipliers[column];
    }
    let pivot = gram[subset[row] * 5];
    for (let inner = 0; inner < row; inner += 1) pivot -= factor[row * 4 + inner] ** 2;
    if (!(pivot > 0)) return false;
    factor[row * 5] = Math.sqrt(pivot);
    multipliers[row] = value / factor[row * 5];
  }
  return true;
}

/** 뒤쪽 대입으로 G·y = 1 의 해 y 를 multipliers 에 완성하고 Σy 를 돌려준다. 음수가 나오면 -1 이다. */
function finishSubset(size: number): number {
  let total = 0;
  for (let row = size - 1; row >= 0; row -= 1) {
    let value = multipliers[row];
    for (let inner = row + 1; inner < size; inner += 1) value -= factor[inner * 4 + row] * multipliers[inner];
    multipliers[row] = value / factor[row * 5];
    if (!(multipliers[row] >= 0)) return -1;
    total += multipliers[row];
  }
  return total;
}

/**
 * 단체 위에서 x'Gx 의 극소점을 trial 에 쓴다. 찾지 못하면 false 다.
 * 부분집합마다 G·y = 1 을 풀어 y 가 모두 0 이상이면 x = y/Σy 가 그 물감들만 쓴 극소점이고 그때의 값은 1/Σy 다.
 * 빠진 물감을 넣어도 값이 줄지 않으면(KKT 조건) 단체 전체의 극소점이다. G 가 양의 정부호면 그런 점은 하나뿐이다.
 * 아니면 여럿일 수 있으므로 지금 배합에서 가장 가까운 것을 고른다. 멀리 있는 점에서는 이차식이 맞지 않는다.
 */
function minimizeOnSimplex(): boolean {
  let nearest = Infinity;
  let convex = false;
  for (const subset of PIGMENT_SUBSETS) {
    const definite = factorizeSubset(subset);
    if (subset.length === 4) convex = definite;
    if (!definite) continue;
    const total = finishSubset(subset.length);
    if (total < 0) continue;
    candidate.fill(0);
    for (let row = 0; row < subset.length; row += 1) candidate[subset[row]] = multipliers[row] / total;
    let optimal = true;
    let distance = 0;
    for (let pigment = 0; pigment < 4; pigment += 1) {
      const gradient = gram[pigment * 4] * candidate[0] + gram[pigment * 4 + 1] * candidate[1]
        + gram[pigment * 4 + 2] * candidate[2] + gram[pigment * 4 + 3] * candidate[3];
      if (candidate[pigment] === 0 && !(gradient * total >= 1 - 1e-12)) optimal = false;
      distance += (candidate[pigment] - solution[pigment]) ** 2;
    }
    if (!optimal) continue;
    if (distance < nearest) {
      nearest = distance;
      trial.set(candidate);
    }
    if (convex) return true;
  }
  return nearest < Infinity;
}

/** 이차식에 감쇠 항 damping·|x − c|² 을 더해 x'Gx 꼴로 쓴다. 상수 1은 단체 위의 답을 바꾸지 않고 G 를 안정시킨다. */
function writeGram({ points, curvature }: LocalModel, damping: number): void {
  const spread = solution[0] ** 2 + solution[1] ** 2 + solution[2] ** 2 + solution[3] ** 2;
  for (let row = 0; row < 4; row += 1) {
    const red = points[row * 3];
    const green = points[row * 3 + 1];
    const blue = points[row * 3 + 2];
    const discount = NEUTRAL_DISCOUNT * (red + green + blue);
    for (let column = 0; column <= row; column += 1) {
      const value = 1 + (red - discount) * points[column * 3] + (green - discount) * points[column * 3 + 1] + (blue - discount) * points[column * 3 + 2]
        + curvature[row * 4 + column]
        + damping * ((row === column ? 1 : 0) - solution[row] - solution[column] + spread);
      gram[row * 4 + column] = value;
      gram[column * 4 + row] = value;
    }
  }
}

/** 풀이의 출발점 후보: 고른 배합 격자와 그 색. 처음 풀 때 한 번 만든다. */
interface StartLattice {
  readonly mixes: Float64Array;
  readonly colors: Float64Array;
}
let startLattice: StartLattice | null = null;

function buildStartLattice(): StartLattice {
  const mixes: number[] = [];
  for (let white = 0; white <= START_DIVISIONS; white += 1) {
    for (let yellow = 0; white + yellow <= START_DIVISIONS; yellow += 1) {
      for (let blue = 0; white + yellow + blue <= START_DIVISIONS; blue += 1) {
        const magenta = START_DIVISIONS - white - yellow - blue;
        mixes.push(white / START_DIVISIONS, yellow / START_DIVISIONS, blue / START_DIVISIONS, magenta / START_DIVISIONS);
      }
    }
  }
  const lattice = { mixes: Float64Array.from(mixes), colors: new Float64Array(mixes.length / 4 * 3) };
  for (let index = 0; index * 4 < mixes.length; index += 1) {
    writeModelColor(lattice.mixes, index * 4, lattice.colors.subarray(index * 3, index * 3 + 3));
  }
  return lattice;
}

/** 색에 가장 가까운 격자 배합을 solution 에 쓴다. */
function startFromNearestMix(red: number, green: number, blue: number): void {
  startLattice ??= buildStartLattice();
  const { mixes, colors } = startLattice;
  let nearest = 0;
  let nearestError = Infinity;
  for (let index = 0, at = 0; at < colors.length; index += 1, at += 3) {
    const errorRed = colors[at] - red;
    const errorGreen = colors[at + 1] - green;
    const errorBlue = colors[at + 2] - blue;
    const total = errorRed + errorGreen + errorBlue;
    const error = errorRed * errorRed + errorGreen * errorGreen + errorBlue * errorBlue - NEUTRAL_DISCOUNT * total * total;
    if (error < nearestError) {
      nearestError = error;
      nearest = index;
    }
  }
  for (let pigment = 0; pigment < 4; pigment += 1) solution[pigment] = mixes[nearest * 4 + pigment];
}

/**
 * 색에 가장 가까운 배합을 solution 에 쓴다. 감쇠 뉴턴법으로 풀며, 출발점이 입력 색에만 달려 있어 같은 입력이면 답도 같다.
 * 물감으로 만들 수 없는 짙은 보라·청록 일부에는 거의 똑같이 가까운 배합이 둘 있어, 그 경계에서는 답이 갈아탈 수 있다.
 */
function solveConcentrations(red: number, green: number, blue: number, tolerance: number): void {
  startFromNearestMix(red, green, blue);
  let error = writeLocalModel(solution, red, green, blue, currentModel);
  let damping = 1e-3;
  for (let iteration = 0; iteration < MAXIMUM_ITERATIONS; iteration += 1) {
    writeGram(currentModel, damping);
    if (!minimizeOnSimplex()) {
      damping *= 10;
      continue;
    }
    let move = 0;
    for (let pigment = 0; pigment < 4; pigment += 1) move = Math.max(move, Math.abs(trial[pigment] - solution[pigment]));
    if (move < tolerance) {
      solution.set(trial);
      return;
    }
    const trialError = writeLocalModel(trial, red, green, blue, trialModel);
    if (trialError < error) {
      const previous = currentModel;
      currentModel = trialModel;
      trialModel = previous;
      error = trialError;
      solution.set(trial);
      damping = Math.max(damping * 0.1, 1e-12);
    } else {
      damping *= 10;
    }
  }
}

/* ------------------------------------------------------------------ 검증 경로 */

/** subject 는 "색은"처럼 조사까지 붙인 주어다. 값의 범위는 부르는 쪽에서 검사한다. */
function readNumberList(value: unknown, length: number, subject: string): readonly number[] {
  if (!Array.isArray(value) || value.length !== length || !value.every((item) => typeof item === "number")) {
    throw new TypeError(`${subject} 길이 ${length}의 숫자 배열이어야 해요.`);
  }
  return value;
}

function assertRgb(value: unknown): PaintPigmentRgb {
  const [red, green, blue] = readNumberList(value, 3, "색은");
  [red, green, blue].forEach((channel, index) => {
    if (!(channel >= 0 && channel <= 1)) {
      throw new RangeError(`색의 ${index}번째 값은 0~1 사이의 유한한 수여야 해요(받은 값: ${String(channel)}).`);
    }
  });
  return [red, green, blue];
}

function assertLatent(value: PaintPigment, label: string): PaintPigment {
  if (typeof value !== "object" || value === null || !("concentrations" in value) || !("residual" in value)) {
    throw new TypeError(`${label}에는 concentrations와 residual이 필요해요.`);
  }
  const concentrations = readNumberList(value.concentrations, 4, `${label}의 농도는`);
  concentrations.forEach((concentration, index) => {
    if (!(concentration >= -NEGATIVE_CONCENTRATION_TOLERANCE && concentration < Infinity)) {
      throw new RangeError(`${label}의 ${index}번째 농도는 0 이상의 유한한 수여야 해요(받은 값: ${String(concentration)}).`);
    }
  });
  const sum = concentrations.reduce((total, concentration) => total + concentration, 0);
  if (Math.abs(sum - 1) > CONCENTRATION_SUM_TOLERANCE) {
    throw new RangeError(`${label}의 농도 합은 1이어야 해요(받은 합: ${sum}).`);
  }
  readNumberList(value.residual, 3, `${label}의 잔차는`).forEach((channel, index) => {
    if (!Number.isFinite(channel)) {
      throw new RangeError(`${label}의 ${index}번째 잔차는 유한한 수여야 해요(받은 값: ${String(channel)}).`);
    }
  });
  return value;
}

/** 가중치를 검사하고 합이 1이 되도록 나눈다. 아주 큰 값끼리 더해도 넘치지 않게 가장 큰 값으로 먼저 나눈다. */
function normalizeWeights(entries: readonly unknown[], payload: "latent" | "rgb"): readonly number[] {
  if (!Array.isArray(entries)) throw new TypeError("entries는 배열이어야 해요.");
  if (entries.length === 0) throw new RangeError("섞을 색이 하나 이상 필요해요.");
  const weights = entries.map((entry: unknown, index) => {
    if (typeof entry !== "object" || entry === null || !(payload in entry) || !("weight" in entry)) {
      throw new TypeError(`entries[${index}]에는 ${payload}와 weight가 필요해요.`);
    }
    const { weight } = entry;
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0) {
      throw new RangeError(`entries[${index}]의 가중치는 0 이상의 유한한 수여야 해요(받은 값: ${String(weight)}).`);
    }
    return weight;
  });
  const largest = weights.reduce((maximum, weight) => Math.max(maximum, weight), 0);
  if (!(largest > 0)) throw new RangeError("가중치 합이 0보다 커야 해요.");
  const scaled = weights.map((weight) => weight / largest);
  const total = scaled.reduce((sum, weight) => sum + weight, 0);
  return scaled.map((weight) => weight / total);
}

function freezeLatent(concentrations: readonly [number, number, number, number], residual: PaintPigmentRgb): PaintPigment {
  return Object.freeze({ concentrations: Object.freeze(concentrations), residual: Object.freeze(residual) });
}

const latentMix = new Float64Array(4);
const latentColor = new Float64Array(3);

/** sRGB(0~1) → 네 물감의 농도와 잔차. 배합을 정밀하게 푼다(표를 쓰지 않는다). */
export function rgbToPaintPigment(rgb: PaintPigmentRgb): PaintPigment {
  const [red, green, blue] = assertRgb(rgb);
  solveConcentrations(red, green, blue, EXACT_TOLERANCE);
  const [white, yellow, blueInk, magenta] = solution;
  writeModelColor(solution, 0, latentColor);
  return freezeLatent(
    [white, yellow, blueInk, magenta],
    [red - latentColor[0], green - latentColor[1], blue - latentColor[2]],
  );
}

/** 농도와 잔차 → sRGB(0~1로 자른다). */
export function paintPigmentToRgb(latent: PaintPigment): PaintPigmentRgb {
  const { concentrations, residual } = assertLatent(latent, "잠재 색");
  for (let pigment = 0; pigment < 4; pigment += 1) latentMix[pigment] = Math.max(0, concentrations[pigment]);
  writeModelColor(latentMix, 0, latentColor);
  return Object.freeze([
    clampUnit(latentColor[0] + residual[0]),
    clampUnit(latentColor[1] + residual[1]),
    clampUnit(latentColor[2] + residual[2]),
  ] as const);
}

/** 여러 잠재 색을 가중치 비율대로 섞는다. 가중치는 합이 1이 아니어도 되고 0인 항목은 무시한다. */
export function mixPaintPigments(
  entries: readonly { readonly latent: PaintPigment; readonly weight: number }[],
): PaintPigment {
  const weights = normalizeWeights(entries, "latent");
  const concentrations: [number, number, number, number] = [0, 0, 0, 0];
  const residual: [number, number, number] = [0, 0, 0];
  entries.forEach(({ latent }, index) => {
    const valid = assertLatent(latent, `entries[${index}].latent`);
    for (let pigment = 0; pigment < 4; pigment += 1) concentrations[pigment] += weights[index] * Math.max(0, valid.concentrations[pigment]);
    for (let channel = 0; channel < 3; channel += 1) residual[channel] += weights[index] * valid.residual[channel];
  });
  return freezeLatent(concentrations, residual);
}

/** 여러 sRGB 색을 물감처럼 섞는다. 입력을 검사하고 배합을 정밀하게 푸는 경로다. */
export function mixRgbPaintPigments(
  entries: readonly { readonly rgb: PaintPigmentRgb; readonly weight: number }[],
): PaintPigmentRgb {
  const weights = normalizeWeights(entries, "rgb");
  const colors = entries.map(({ rgb }) => assertRgb(rgb));
  return paintPigmentToRgb(mixPaintPigments(
    colors.flatMap((rgb, index) => (weights[index] > 0 ? [{ latent: rgbToPaintPigment(rgb), weight: weights[index] }] : [])),
  ));
}

/* ------------------------------------------------------------------ 고속 경로 */

/** 농도 표. 색 (r, g, b)/32 의 농도 넷이 ((b·33 + g)·33 + r)·4 부터 놓인다. */
let concentrationTable: Float32Array | null = null;

/** 농도 표를 이미 구웠는지 알려 준다. 불러오기만 해서는 굽지 않는다. */
export function isPaintPigmentTableBaked(): boolean {
  return concentrationTable !== null;
}

function bakeConcentrationTable(): Float32Array {
  const table = new Float32Array(TABLE_SIZE * TABLE_STEP_BLUE);
  let at = 0;
  for (let blue = 0; blue < TABLE_SIZE; blue += 1) {
    for (let green = 0; green < TABLE_SIZE; green += 1) {
      for (let red = 0; red < TABLE_SIZE; red += 1, at += 4) {
        solveConcentrations(red / TABLE_CELLS, green / TABLE_CELLS, blue / TABLE_CELLS, TABLE_TOLERANCE);
        table.set(solution, at);
      }
    }
  }
  return table;
}

/** colors[colorAt..] 의 색(0~1)에 맞는 농도를 표에서 삼선형으로 읽어 out[offset..offset+3] 에 쓴다. */
function lookupConcentrations(table: Float32Array, colors: Float64Array, colorAt: number, out: Float64Array, offset: number): void {
  const scaledRed = colors[colorAt] * TABLE_CELLS;
  const scaledGreen = colors[colorAt + 1] * TABLE_CELLS;
  const scaledBlue = colors[colorAt + 2] * TABLE_CELLS;
  const cellRed = Math.min(TABLE_CELLS - 1, Math.floor(scaledRed));
  const cellGreen = Math.min(TABLE_CELLS - 1, Math.floor(scaledGreen));
  const cellBlue = Math.min(TABLE_CELLS - 1, Math.floor(scaledBlue));
  const highRed = scaledRed - cellRed;
  const highGreen = scaledGreen - cellGreen;
  const highBlue = scaledBlue - cellBlue;
  const lowRed = 1 - highRed;
  const base = cellBlue * TABLE_STEP_BLUE + cellGreen * TABLE_STEP_GREEN + cellRed * 4;
  const nearLow = (1 - highGreen) * (1 - highBlue);
  const nearHigh = highGreen * (1 - highBlue);
  const farLow = (1 - highGreen) * highBlue;
  const farHigh = highGreen * highBlue;
  for (let pigment = 0; pigment < 4; pigment += 1) {
    const near = base + pigment;
    const far = near + TABLE_STEP_BLUE;
    out[offset + pigment] = nearLow * (table[near] * lowRed + table[near + 4] * highRed)
      + nearHigh * (table[near + TABLE_STEP_GREEN] * lowRed + table[near + TABLE_STEP_GREEN + 4] * highRed)
      + farLow * (table[far] * lowRed + table[far + 4] * highRed)
      + farHigh * (table[far + TABLE_STEP_GREEN] * lowRed + table[far + TABLE_STEP_GREEN + 4] * highRed);
  }
}

/** 고속 경로의 임시 칸. 두 입력 색(0~1), 두 색과 혼합의 농도, 세 배합의 색을 담는다. */
const pairColors = new Float64Array(6);
const pairMixes = new Float64Array(12);
const firstColor = new Float64Array(3);
const secondColor = new Float64Array(3);
const mixedColor = new Float64Array(3);

/** 0~255 실수를 0~1로 바꾼다. 유한하지 않으면 0, 범위를 벗어나면 끝값이다. */
const sanitizeByte = (value: number): number => (Number.isFinite(value) ? clampUnit(value / 255) : 0);

/**
 * 고속 경로: 0~255 실수 채널 두 색을 비율 t(0이면 첫 색, 1이면 둘째 색)로 섞어 out[0..2] 에 0~255 실수로 쓴다.
 * 할당하지 않고, NaN·범위 밖 값은 예외 대신 정리한다. 농도 표가 없으면 이때 한 번 굽는다.
 */
export function mixSrgb8PaintPigmentInto(
  r0: number, g0: number, b0: number,
  r1: number, g1: number, b1: number,
  t: number,
  out: Float64Array,
): void {
  concentrationTable ??= bakeConcentrationTable();
  const colors = pairColors;
  colors[0] = sanitizeByte(r0);
  colors[1] = sanitizeByte(g0);
  colors[2] = sanitizeByte(b0);
  colors[3] = sanitizeByte(r1);
  colors[4] = sanitizeByte(g1);
  colors[5] = sanitizeByte(b1);
  const share = Number.isFinite(t) ? clampUnit(t) : 0;
  const same = colors[0] === colors[3] && colors[1] === colors[4] && colors[2] === colors[5];
  if (same || share === 0 || share === 1) {
    const offset = share === 1 ? 3 : 0;
    for (let channel = 0; channel < 3; channel += 1) out[channel] = colors[offset + channel] * 255;
    return;
  }
  const rest = 1 - share;
  const mixes = pairMixes;
  lookupConcentrations(concentrationTable, colors, 0, mixes, 0);
  lookupConcentrations(concentrationTable, colors, 3, mixes, 4);
  for (let pigment = 0; pigment < 4; pigment += 1) mixes[8 + pigment] = rest * mixes[pigment] + share * mixes[4 + pigment];
  writeModelColor(mixes, 0, firstColor);
  writeModelColor(mixes, 4, secondColor);
  writeModelColor(mixes, 8, mixedColor);
  for (let channel = 0; channel < 3; channel += 1) {
    const residual = rest * (colors[channel] - firstColor[channel]) + share * (colors[3 + channel] - secondColor[channel]);
    out[channel] = clampUnit(mixedColor[channel] + residual) * 255;
  }
}
