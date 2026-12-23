/** 물감이 종이의 높낮이를 따라 가라앉고 가장자리에 모이는 계산. 종이의 높이는 `studio-paper-texture.ts`가 만든다. */

import {
  clampInt,
  clampNumber,
  clampUnit,
  effectiveGranulation,
  granulationWeights,
  type PaperHeightField,
  type PigmentSettleOptions,
  wrapIndex,
} from "./studio-paper-texture";

/** 주기 경계를 wrap 해 높이를 읽는다. 캔버스보다 작은 타일을 반복 적용할 때 쓴다. */
export function samplePaperHeight(field: PaperHeightField, x: number, y: number): number {
  const wx = wrapIndex(Math.floor(x), field.width);
  const wy = wrapIndex(Math.floor(y), field.height);
  return field.values[wy * field.width + wx]!;
}

// ---------------------------------------------------------------------------
// 입자 침착(granulation)
// ---------------------------------------------------------------------------

/**
 * 안료별 침착 성질. 실물 물감도 granulating(울트라마린·세룰리안)과
 * staining(프탈로·퀴나크리돈)이 확연히 다르다.
 */
export interface PigmentGranulationProfile {
  readonly id: string;
  readonly label: string;
  /** 0..1 — 종이 골에 가라앉는 경향. */
  readonly granulation: number;
  /** 0..1 — 섬유에 즉시 물들어 재분포가 억제되는 정도. */
  readonly staining: number;
}

/** 실물 수채 물감의 granulating/staining 성질을 근사한 프로파일 표. */
export const PIGMENT_GRANULATION_PROFILES: readonly PigmentGranulationProfile[] = [
  // 대표적 granulating 안료 — 무거운 입자가 골마다 눈에 띄게 뭉친다.
  { id: "ultramarine-blue", label: "울트라마린", granulation: 0.88, staining: 0.12 },
  { id: "cerulean-blue", label: "세룰리안", granulation: 0.94, staining: 0.06 },
  { id: "burnt-umber", label: "번트 엄버", granulation: 0.62, staining: 0.22 },
  // 먹/램프블랙은 중간 — 입자가 곱지만 완전 staining은 아니다.
  { id: "sumi-ink", label: "먹", granulation: 0.36, staining: 0.52 },
  // staining 안료 — 종이에 즉시 물들어 골로 재분포되지 않는다.
  { id: "phthalo-blue", label: "프탈로 블루", granulation: 0.06, staining: 0.94 },
  { id: "quinacridone-rose", label: "퀴나크리돈 로즈", granulation: 0.08, staining: 0.9 },
];

export interface PigmentSettleInput {
  readonly pigment: ArrayLike<number>;
  readonly paper: PaperHeightField;
}

/**
 * 안료 층을 종이 위에 정착시킨다. 항상 새 Float32Array를 반환하고 입력은 건드리지 않는다.
 *
 * 정규화 기준을 타일 평균이 아니라 **안료 가중 평균** `Σ p·w / Σ p`로 잡는다. 그래서
 * 원형 워시처럼 국소적인 분포에서도 `Σ settled == Σ pigment`가 정확히 성립한다 —
 * 침착은 있는 안료를 골로 재배치할 뿐 만들거나 없애지 않는다는 물리를 그대로 지킨다.
 *
 * 길이가 종이 타일보다 짧으면 조용히 잘라내지 않고 RangeError로 실패한다.
 */
export function settlePigmentOnPaper(input: PigmentSettleInput, options: PigmentSettleOptions): Float32Array {
  const count = input.paper.width * input.paper.height;
  if (input.pigment.length < count) {
    throw new RangeError(
      `settlePigmentOnPaper: pigment length ${input.pigment.length} is smaller than paper tile ${count}`,
    );
  }

  const settled = new Float32Array(count);
  for (let index = 0; index < count; index++) settled[index] = input.pigment[index]!;

  const effective = effectiveGranulation(options);
  if (effective <= 0) return settled;

  const weights = granulationWeights(input.paper, effective);
  let pigmentSum = 0;
  let weightedSum = 0;
  for (let index = 0; index < count; index++) {
    pigmentSum += settled[index]!;
    weightedSum += settled[index]! * weights[index]!;
  }
  const reference = pigmentSum > 0 ? weightedSum / pigmentSum : 0;
  // 안료가 없거나 종이에 골이 없으면 재배치할 것이 없다.
  if (!(reference > 0)) return settled;

  for (let index = 0; index < count; index++) {
    settled[index] = settled[index]! * (1 + effective * (weights[index]! / reference - 1));
  }
  return settled;
}

// ---------------------------------------------------------------------------
// 가장자리 어두워짐(edge darkening / backrun)
// ---------------------------------------------------------------------------

export interface EdgeDarkeningField {
  readonly pigment: ArrayLike<number>;
  /** 습윤도 0..1. 값이 큰 쪽이 더 젖어 있다. */
  readonly wetness: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
}

export interface EdgeDarkeningOptions {
  /** 0..1 — 0이면 입력을 그대로 복사해 반환한다(조작 감지용 항등). */
  readonly strength: number;
  /** 건조 반복 횟수 1..32. 기본 6. */
  readonly steps?: number;
  /** 이 값 이하는 마른 셀로 보고 안료를 고정(pinning)한다. 기본 0.02. */
  readonly wetThreshold?: number;
}

const EDGE_DEFAULT_STEPS = 6;
const EDGE_DEFAULT_WET_THRESHOLD = 0.02;
/** 최대 그래디언트 셀이 한 스텝에 내보내는 안료 비율(strength=1 기준). */
const EDGE_STEP_RATE = 0.5;
const EDGE_EPSILON = 1e-9;

function assertFieldGeometry(width: number, height: number, lengths: readonly [number, number]): number {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`accumulateEdgeDarkening: invalid field size ${width}x${height}`);
  }
  const count = width * height;
  if (lengths[0] < count || lengths[1] < count) {
    throw new RangeError(
      `accumulateEdgeDarkening: buffers (${lengths[0]}, ${lengths[1]}) are shorter than ${width}x${height}=${count}`,
    );
  }
  return count;
}

/**
 * 젖은 영역이 마르며 생기는 가장자리 안료 집적을 계산한다. 새 Float32Array를 반환한다.
 *
 * 각 젖은 셀에서 습윤도 그래디언트의 **내리막**(= 먼저 마르는 가장자리 쪽) 단위 벡터를
 * 구하고, 축 성분 비율대로 이웃 두 칸에 안료를 나눠 보낸다. 대상이 마른 셀이거나
 * 캔버스 밖이면 이송하지 않아 안료가 그 자리에 고정된다 — 이게 링(테두리)이 생기는 원리다.
 * 이동량은 국소 그래디언트를 전체 최대 그래디언트로 정규화해 정하므로, 40px 원형 워시든
 * 3px 점이든 같은 파라미터가 같은 세기로 동작한다(스케일 불변).
 *
 * 전달이 항상 (빼기, 더하기) 쌍으로 이뤄져 총 안료량은 부동소수 오차 내에서 보존된다.
 */
export function accumulateEdgeDarkening(field: EdgeDarkeningField, options: EdgeDarkeningOptions): Float32Array {
  const { width, height } = field;
  const count = assertFieldGeometry(width, height, [field.pigment.length, field.wetness.length]);

  let current = new Float32Array(count);
  for (let index = 0; index < count; index++) current[index] = field.pigment[index]!;

  const strength = clampUnit(clampNumber(options.strength, 0, 1, 0));
  if (strength <= 0) return current;

  const steps = clampInt(options.steps, 1, 32, EDGE_DEFAULT_STEPS);
  const wetThreshold = clampNumber(options.wetThreshold, 0, 1, EDGE_DEFAULT_WET_THRESHOLD);

  const wet = new Float32Array(count);
  for (let index = 0; index < count; index++) wet[index] = field.wetness[index]!;

  // 스케일 불변 정규화를 위해 전체 최대 그래디언트를 먼저 잰다.
  let maxGradient = 0;
  const gradientX = new Float32Array(count);
  const gradientY = new Float32Array(count);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (wet[index]! <= wetThreshold) continue;
      const left = wet[y * width + (x > 0 ? x - 1 : 0)]!;
      const right = wet[y * width + (x + 1 < width ? x + 1 : width - 1)]!;
      const up = wet[(y > 0 ? y - 1 : 0) * width + x]!;
      const down = wet[(y + 1 < height ? y + 1 : height - 1) * width + x]!;
      const gx = (right - left) * 0.5;
      const gy = (down - up) * 0.5;
      gradientX[index] = gx;
      gradientY[index] = gy;
      const magnitude = Math.hypot(gx, gy);
      if (magnitude > maxGradient) maxGradient = magnitude;
    }
  }
  if (maxGradient <= EDGE_EPSILON) return current;

  let next = new Float32Array(count);
  for (let step = 0; step < steps; step++) {
    next.set(current);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        if (wet[index]! <= wetThreshold) continue;
        const pigment = current[index]!;
        if (pigment <= EDGE_EPSILON) continue;
        const gx = gradientX[index]!;
        const gy = gradientY[index]!;
        const magnitude = Math.hypot(gx, gy);
        if (magnitude <= EDGE_EPSILON) continue;

        // 내리막 = 마르는 쪽. 안료는 물을 따라 이쪽으로 실려 나간다.
        const move = pigment * strength * EDGE_STEP_RATE * (magnitude / maxGradient);
        const axisWeightX = Math.abs(gx) / (Math.abs(gx) + Math.abs(gy));
        const stepX = gx < 0 ? 1 : -1;
        const stepY = gy < 0 ? 1 : -1;

        const moveX = move * axisWeightX;
        if (moveX > EDGE_EPSILON) {
          const targetX = x + stepX;
          if (targetX >= 0 && targetX < width) {
            const target = y * width + targetX;
            if (wet[target]! > wetThreshold) {
              next[target] += moveX;
              next[index] -= moveX;
            }
          }
        }

        const moveY = move - moveX;
        if (moveY > EDGE_EPSILON) {
          const targetY = y + stepY;
          if (targetY >= 0 && targetY < height) {
            const target = targetY * width + x;
            if (wet[target]! > wetThreshold) {
              next[target] += moveY;
              next[index] -= moveY;
            }
          }
        }
      }
    }
    const swap = current;
    current = next;
    next = swap;
  }

  return current;
}

// ---------------------------------------------------------------------------
// 참조 건조 파이프라인 — 두 특징을 순서대로 적용한다.
// ---------------------------------------------------------------------------

export interface DryWashInput {
  readonly pigment: ArrayLike<number>;
  readonly wetness: ArrayLike<number>;
  readonly paper: PaperHeightField;
}

export interface DryWashOptions {
  readonly edgeDarkening: EdgeDarkeningOptions;
  readonly granulation: PigmentSettleOptions;
}

/**
 * 젖은 워시가 마르는 전 과정의 CPU 참조 구현.
 * 물이 먼저 안료를 가장자리로 옮기고(이송), 그다음 남은 안료가 종이 골에 정착한다.
 * 순서를 바꾸면 링이 골 패턴으로만 흩어져 실제 수채와 어긋난다.
 */
export function dryWashOnPaper(input: DryWashInput, options: DryWashOptions): Float32Array {
  const moved = accumulateEdgeDarkening(
    { pigment: input.pigment, wetness: input.wetness, width: input.paper.width, height: input.paper.height },
    options.edgeDarkening,
  );
  return settlePigmentOnPaper({ pigment: moved, paper: input.paper }, options.granulation);
}
