/**
 * 리퀴파이 획 동역학 — 관성(손을 뗀 뒤 이어지는 효과)과 흐트러짐(dab 마다 비틀림·방향 어긋남).
 *
 * Procreate 핸드북 Liquify 의 두 조절을 공개 설명대로 기능으로만 본다(코드·기본값은 쓰지 않는다).
 *   - Momentum: "Keeps your Liquify effect continuing after you lift off the canvas" — 마지막 dab 뒤로 획이
 *     나가던 방향을 따라 관성 × 브러시 반경 `LIQUIFY_MOMENTUM_MAX_RADII` 배 거리만큼 dab 을 같은 간격으로
 *     이어 놓고 세기를 마지막 dab 세기에서 0 쪽으로 선형으로 줄인다. 점에 시간이 없어 손을 뗀 속도는 보지
 *     않는다. 나가는 방향이 없는 한 점 찍기는 밀기 계열은 그대로 두고, 나머지 방식은 그 자리에 dab 을 더해
 *     효과를 이어 간다.
 *   - Distortion: "Introduces chaotic elements into your effects to make them more twirly, jagged, or twisted" —
 *     획을 따라 브러시 반경 단위 호 길이로 매끄럽게 바뀌는 결정적 값 잡음(격자 1.5·0.5 반경, 비중 0.7·0.3)으로
 *     dab 마다 (1) 밀기 계열의 이동 방향을 최대 ±90° 돌리고 (2) dab 중심 둘레 비틀림 각(최대 ±60° × dab 세기)을
 *     더한다. 잡음 위상은 획 시작점(반경 단위)의 연속 함수라 획마다 무늬가 다르고, 같은 획은 늘 같다. 호 길이를
 *     반경 단위로 재므로 해상도·dab 간격이 다른 미리보기와 확정 굽기가 거의 같은 무늬를 낸다.
 * 두 값이 0(기본)이면 호출부가 이 모듈을 부르지 않아 dab 계획과 변위 필드가 이전과 바이트 단위로 같다.
 */
import { liquifyMomentumReachPx } from "../studio-liquify-contract";

/** dab 계획이 쓰는 모양(`studio-liquify.ts` 의 LiquifyBrushDab 과 구조가 같다). */
export interface LiquifyStrokeDynamicsDab {
  readonly x: number;
  readonly y: number;
  readonly previousX: number;
  readonly previousY: number;
  readonly radius: number;
  readonly strength: number;
  readonly moveX: number;
  readonly moveY: number;
  /** 흐트러짐이 더하는 dab 중심 둘레 비틀림 각(라디안, 셀 가중치를 곱해 쓴다). 없으면 0. */
  readonly twist?: number;
}

type LiquifyPathPoint = { readonly x: number; readonly y: number };

/** 흐트러짐 100% 에서 밀기 계열 이동 방향을 돌리는 최대 각. */
export const LIQUIFY_DISTORTION_MAX_TURN = Math.PI / 2;
/** 흐트러짐 100%·dab 세기 1 에서 dab 중심 둘레에 더하는 최대 비틀림 각. */
export const LIQUIFY_DISTORTION_MAX_TWIST = Math.PI / 3;
/** 값 잡음 두 겹의 격자 간격(브러시 반경 단위)과 비중. */
const LIQUIFY_DISTORTION_OCTAVES: readonly (readonly [spacing: number, weight: number])[] = [[1.5, 0.7], [0.5, 0.3]];
/** 시작점을 잡음 위상으로 바꾸는 무리수 계수(R2 수열). 가까운 시작점끼리도 위상이 겹치지 않게 한다. */
const LIQUIFY_DISTORTION_PHASE_X = 0.7548776662466927;
const LIQUIFY_DISTORTION_PHASE_Y = 0.5698402909980532;
const LIQUIFY_DISTORTION_TURN_CHANNEL = 11;
const LIQUIFY_DISTORTION_TWIST_CHANNEL = 23;

/** 정수 격자점의 결정적 해시 −1..1. */
function liquifyLatticeValue(cell: number, channel: number): number {
  let h = Math.imul(cell | 0, 0x9e3779b1) ^ Math.imul(channel, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 2_147_483_648 - 1;
}

/** 반경 단위 호 길이 u 의 매끄러운 값 잡음 −1..1(두 겹, smoothstep 보간). */
export function liquifyDistortionNoise(u: number, channel: number): number {
  let total = 0;
  for (let octave = 0; octave < LIQUIFY_DISTORTION_OCTAVES.length; octave += 1) {
    const [spacing, weight] = LIQUIFY_DISTORTION_OCTAVES[octave]!;
    const t = u / spacing;
    const cell = Math.floor(t);
    const f = t - cell;
    const ease = f * f * (3 - 2 * f);
    const layer = channel + octave * 101;
    const a = liquifyLatticeValue(cell, layer);
    total += weight * (a + (liquifyLatticeValue(cell + 1, layer) - a) * ease);
  }
  return total;
}

/**
 * 흐트러짐을 dab 에 입힌다. 위치·반경·세기는 그대로 두고 밀기 계열의 이동 벡터를 돌리고 비틀림 각을 단다.
 * `distortion` 은 0..1, `radius` 는 기준 브러시 반경(px)이다.
 */
export function applyLiquifyDistortion(
  dabs: readonly LiquifyStrokeDynamicsDab[],
  radius: number,
  distortion: number,
  directional: boolean,
): LiquifyStrokeDynamicsDab[] {
  const first = dabs[0];
  if (!first || !(radius > 0) || !(distortion > 0)) return dabs.slice();
  const phase = (first.x * LIQUIFY_DISTORTION_PHASE_X + first.y * LIQUIFY_DISTORTION_PHASE_Y) / radius;
  let arc = 0;
  return dabs.map((dab, index) => {
    if (index > 0) {
      const previous = dabs[index - 1]!;
      arc += Math.hypot(dab.x - previous.x, dab.y - previous.y);
    }
    const u = arc / radius + phase;
    const twist = distortion * liquifyDistortionNoise(u, LIQUIFY_DISTORTION_TWIST_CHANNEL)
      * LIQUIFY_DISTORTION_MAX_TWIST * dab.strength;
    if (!directional) return { ...dab, twist };
    const turn = distortion * liquifyDistortionNoise(u, LIQUIFY_DISTORTION_TURN_CHANNEL) * LIQUIFY_DISTORTION_MAX_TURN;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return {
      ...dab,
      moveX: dab.moveX * cos - dab.moveY * sin,
      moveY: dab.moveX * sin + dab.moveY * cos,
      twist,
    };
  });
}

/** 끝에서 경로를 따라 `span` 만큼 거슬러 올라간 점 → 끝점 단위 벡터. 길이가 없으면 null. */
export function liquifyExitDirection(
  path: readonly LiquifyPathPoint[],
  span: number,
): readonly [number, number] | null {
  const end = path[path.length - 1];
  if (!end) return null;
  let anchor = end;
  let travelled = 0;
  for (let index = path.length - 2; index >= 0; index -= 1) {
    const point = path[index]!;
    travelled += Math.hypot(anchor.x - point.x, anchor.y - point.y);
    anchor = point;
    if (travelled >= span) break;
  }
  const dx = end.x - anchor.x;
  const dy = end.y - anchor.y;
  const length = Math.hypot(dx, dy);
  return length > 1e-6 ? [dx / length, dy / length] : null;
}

/**
 * 관성 dab — `last` 뒤로 나가는 방향(경로 끝에서 반경만큼)을 따라 `liquifyMomentumReachPx` 거리를
 * `ceil(거리 / step)` 개로 나눈 같은 간격 dab. 세기는 k 번째가 last 세기 × (1 − k/(n+1)) 이다.
 * `momentum` 은 0..1, `step` 은 경로 리샘플 간격(px)이다.
 */
export function planLiquifyMomentumDabs(
  path: readonly LiquifyPathPoint[],
  last: LiquifyStrokeDynamicsDab | undefined,
  radius: number,
  step: number,
  momentum: number,
  directional: boolean,
): LiquifyStrokeDynamicsDab[] {
  const reach = liquifyMomentumReachPx(radius, momentum);
  if (!last || reach <= 0) return [];
  const direction = liquifyExitDirection(path, radius);
  if (!direction && directional) return [];
  const [dirX, dirY] = direction ?? [0, 0];
  const count = Math.max(1, Math.ceil(reach / Math.max(1, step)));
  const stride = direction ? reach / count : 0;
  const dabs: LiquifyStrokeDynamicsDab[] = [];
  for (let k = 1; k <= count; k += 1) {
    const strength = last.strength * (1 - k / (count + 1));
    const x = last.x + dirX * stride * k;
    const y = last.y + dirY * stride * k;
    dabs.push({
      x,
      y,
      previousX: directional ? x - dirX * stride : x,
      previousY: directional ? y - dirY * stride : y,
      radius: last.radius,
      strength,
      moveX: directional ? dirX * stride * strength : 0,
      moveY: directional ? dirY * stride * strength : 0,
    });
  }
  return dabs;
}
