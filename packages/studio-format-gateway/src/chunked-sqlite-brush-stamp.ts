/**
 * `.clip` 브러시 설정(`BrushStyle`)으로 획을 한 번 찍을 때의 값(크기·불투명도·흐름·두께·회전·다음 찍기까지의 거리)을 계산한다(29차 개정, 설계 문서
 * 3.13절). 획을 따라가며 그리지는 않는다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 저장된 획을 다시 그릴 때 찍기마다 부르는 계산과 그 입력(펜 각도 보간, 선의 방향)을 정적 분석해(R1)
 * 식, 비교 방향, 계산 차례, 상수를 알아냈다. 같은 코드를 서로 다른 두 방법으로 다시 확인했다(반박 없음). 디컴파일한 코드는 옮기지 않았고 식만 자체
 * 표현으로 적었다. 28차 개정의 `clipBrushSize`·`clipBrushFlow`·`clipBrushThickness`는 CSP의 값 조회 함수(외곽선 경로와 편집 코드가 쓴다)이고, 찍는
 * 경로는 그 함수들을 부르지 않고 아래 계산을 쓴다.
 *
 * 계산 차례(난수를 쓰는 차례이기도 하다): 크기 → 끝 모양 고르기 → 회전 → 두께 → 간격 → 불투명도 → 흐름 → 크기 하한 → 흐름 보정 → 종이 질감 농도 →
 * 부드러운 끝의 확대.
 *
 * 옮기지 않은 것(CSP와 값이 달라지는 자리는 이유를 돌려주거나 아래에 적었다):
 * - 리본 설정(`StyleFlag` 0x20): CSP가 다른 계산으로 그린다(`chunked-sqlite-ribbon.ts`). `clipBrushStamp`는 이유를 돌려준다.
 * - 끝 모양 고르기(`StyleFlag` 0x10이고 스프레이가 아닐 때)는 부르는 쪽이 `chooseTip`으로 준다. 파일의 끝 모양 표를 읽었으면
 *   `createClipBrushTipPicker`(`chunked-sqlite-brush-tips.ts`)가 만든 함수를 그대로 넘긴다.
 * - 스프레이 설정(`SprayFlag` 0x1)의 입자 단계: 이 계산의 결과는 입자를 뿌리는 단계의 입력이고, 그 단계(입자 자리, 입자 회전 등)는 옮기지 않았다.
 * - 색 효과(보조 색·색조·채도·명도·색 섞기·흐리기): CSP는 찍기마다 이 계산보다 먼저 그 효과들을 같은 난수 상태로 계산한다. 그 효과에 난수(0x80)가
 *   켜진 설정은 부르는 쪽이 그만큼 난수 상태를 먼저 넘겨야 CSP와 같은 난수 열이 된다.
 * - 외곽선으로 채워 그리는 경로, 획을 따라 찍는 자리를 정하는 코드(구간 길이, 남은 간격, 첫 찍기), 화면 배율.
 */

import { CLIP_BRUSH_EFFECTOR_COLUMNS, CLIP_BRUSH_EFFECTOR_FLAG, applyClipBrushEffector, nextClipBrushRandom } from "./chunked-sqlite-brush";

import type { ClipBrushEffector, ClipBrushEffectorColumn, ClipBrushInput, ClipBrushStyle } from "./chunked-sqlite-brush-types";

/**
 * 찍는 자리의 점 값. CSP는 구간의 두 끝 점(설계 문서 3.9절의 점 칸)에서 이 값을 만든다(R1): 필압·기울기·속도·입출 계수는 구간 안의 자리 t로 곧게
 * 보간하고, 각도는 `interpolateClipBrushPenAngle`로 보간한다.
 */
export interface ClipBrushStampPoint extends ClipBrushInput {
  /** 펜의 각도(도). `RotationEffector`에 0x10이나 0x20이 있으면 회전에 더한다. */
  readonly angle: number;
  /**
   * 선의 방향(도, `clipBrushLineDirection`). `RotationEffector`에 0x30이 없고 0x40이 있으면 회전에 더한다. CSP는 `clipBrushUsesLineDirection`이
   * 참인 설정에서만 이 값을 구하고 아니면 0으로 둔다.
   */
  readonly direction: number;
  /**
   * 폭 배율(점 +56). 효과를 건 크기에 곱한다. R1: 구간의 두 끝 점 모두 플래그 0x1000이 없으면 두 점의 배율을 t로 보간한다. 둘 다 있으면 같게
   * 보간하고 `directSize`가 참이다. 한쪽에만 있으면 플래그가 없는 쪽 점의 배율을 구간 내내 쓰고 `directSize`는 거짓이다.
   */
  readonly width: number;
  /** 불투명도(흐름) 배율(점 +60). 효과를 건 흐름에 곱한다. 고르는 규칙은 `width`와 같고 플래그는 0x2000, 표지는 `directFlow`다. */
  readonly opacity: number;
  /** 크기 효과가 점의 폭 배율에 이미 들어 있는 구간인지. 참이면 크기 효과에서 난수 항만 건다. */
  readonly directSize: boolean;
  /** 흐름 효과가 점의 불투명도 배율에 이미 들어 있는 구간인지. 참이면 흐름 효과에서 난수 항만 건다(스프레이 설정은 그것도 걸지 않는다). */
  readonly directFlow: boolean;
}

/**
 * 끝 모양 고르기가 내는 값(R1: CSP의 끝 모양 고르기는 고른 끝 모양과 함께 이 셋을 낸다).
 */
export interface ClipBrushTipChoice {
  /** 세로 뒤집기. 참이면 회전에 180도를 더한다(R1: 세로 뒤집기는 좌우 뒤집기와 180도 회전으로 그린다). */
  readonly flip: boolean;
  /**
   * 끝 모양을 좌우로 뒤집어 찍는지. 계산에는 쓰이지 않고 찍기 값에 그대로 실린다(R1: 가로 뒤집기와 세로 뒤집기 가운데 하나만 켜졌을 때 참이다.
   * 둘 다 켜지면 180도 회전만 남는다). 생략하면 거짓이다.
   */
  readonly mirror?: boolean;
  /**
   * 고를 끝 모양이 더 없는지(끝 모양을 한 번씩만 쓰는 차례 방식에서 다 쓴 뒤). 참이면 CSP는 뒤집기를 정하지 않고(둘 다 거짓) 끝 모양 차례도
   * 넘기지 않으며, 이 찍기의 값은 끝까지 계산하지만(난수도 쓴다) 찍지는 않는다(R1). 생략하면 거짓이다.
   */
  readonly end?: boolean;
}

export interface ClipBrushStampOptions {
  /**
   * 참이면 `AntiAlias`를 0으로 본다. CSP가 그리는 쪽에서 이 계산에 넘기는 값이 0이 아닐 때다(R1. 2값으로 그리는 대상일 때로 보이지만 그 뜻까지는
   * 확인하지 못했다). 기본은 거짓이다.
   */
  readonly antiAliasOff?: boolean;
  /**
   * CSP가 이 계산에 넘기는 "센다" 표지. 선의 방향을 쓰는 설정(`clipBrushUsesLineDirection`)에서 획의 첫 점에 놓이는 찍기는 찍지 않고 다음 간격만
   * 정하는 호출이고 그때 거짓이다(R1. 색을 섞는 합성 방식에서 거짓이 더 나올 수 있는데 그 조건은 따라가지 않았다). 거짓이면 `chooseTip`에 거짓을
   * 넘기고, `AutoIntervalType`이 4·5가 아닌 설정에서는 간격 계수를 0.25 이하로 누른다(4·5는 누르지 않는다). `StyleFlag` 0x8000이 없는 설정은 이
   * 값을 보지 않고 늘 참으로 계산한다. 기본은 참이다.
   */
  readonly advance?: boolean;
  /**
   * 끝 모양 고르기. `StyleFlag` 0x10(끝 모양 그림)이고 스프레이가 아닌 설정에서 크기 계산 뒤, 회전 계산 앞에 한 번 부른다. CSP는 여기서 끝 모양을
   * 고르면서 같은 난수 상태를 쓸 수 있고(무작위 차례, 무작위 뒤집기) 뒤집기와 "끝"을 정한다(`ClipBrushTipChoice`). `advance`가 거짓이면 CSP는
   * 끝 모양 차례를 넘기지 않는다. 이 함수가 없으면 그런 설정은 계산하지 않는다. 끝 모양이 하나이고 뒤집기가 없으며 차례 방식이 "한 번씩만"이 아닌
   * 설정이면 `() => ({ flip: false })`가 CSP와 같다(R1. "한 번씩만"인 설정은 끝 모양이 하나여도 첫 "센다" 찍기 뒤로 `end`가 참이다).
   */
  readonly chooseTip?: (random: { state: number }, advance: boolean) => ClipBrushTipChoice;
}

/** 한 번 찍는 값(R1: CSP의 찍기 계산이 내는 값). */
export interface ClipBrushStamp {
  /** 찍는 반지름(px, 화면 배율을 곱하기 전). */
  readonly size: number;
  /** 불투명도(1 이하. NaN은 그대로다). 흐름과 따로 나가는 값이고 점의 불투명도 배율은 들어가지 않는다. */
  readonly opacity: number;
  /** 흐름(1 이하. NaN은 그대로다). */
  readonly flow: number;
  /** 두께(끝 모양의 한 축에 거는 배율, 1이면 그대로). */
  readonly thickness: number;
  /** 회전(도). `RotationEffector`에 0x1이 없으면 0이고, 아니면 0 이상 360 이하다(양 끝 값이 모두 나온다. NaN은 그대로다). */
  readonly rotation: number;
  /** 다음 찍기까지 선을 따라가는 거리(px). */
  readonly step: number;
  /** 안티에일리어싱 단계(`AntiAlias` 또는 0). */
  readonly antiAlias: number;
  /** `StyleFlag` 0x40이 있는지. 그리는 쪽이 두께를 거는 축을 이 값으로 고른다. */
  readonly thicknessAxisFlag: boolean;
  /** 종이 질감 농도. `TextureFlag`에 0x1과 0x10이 모두 있을 때만 값이 있고 아니면 0이다. */
  readonly textureDensity: number;
  /** 끝 모양을 좌우로 뒤집어 찍는지(`ClipBrushTipChoice.mirror`. 끝 모양을 고르지 않는 설정은 거짓). */
  readonly mirror: boolean;
  /**
   * 끝 모양 고르기가 "끝"을 냈는지(`ClipBrushTipChoice.end`). 참이면 CSP는 이 찍기를 찍지 않는다(R1). 나머지 값은 CSP도 계산해 두는 값이고 난수
   * 상태도 그만큼 나아간다.
   */
  readonly tipEnded: boolean;
}

/** 360을 더하고 빼는 계산이 정확한 각도의 한계(2^56). 이보다 작은 수는 유효 자리의 단위가 8 이하라 360의 배수를 정확히 담는다. */
const WRAP_LIMIT = 2 ** 56;
/** 한 번에 줄이는 가장 큰 걸음(360 × 2^47). 한계 안의 각도는 이 걸음부터 반씩 줄여 가면 720 걸음 뒤에 1080 안쪽이 된다. */
const WRAP_LARGEST_STEP = 360 * 2 ** 47;

/**
 * 각도를 CSP처럼 감는다(R1): 360보다 크면 360 이하가 될 때까지 360을 빼고, 0보다 작으면 0 이상이 될 때까지 360을 더한다. 비교가 엄격해서 360과
 * 0은 그대로 남고(결과는 0 이상 360 이하), NaN도 그대로다. 아주 작은 음수는 360을 더할 때 반올림되어 360이 된다.
 *
 * CSP는 360을 한 번씩 빼고 더한다. 판독기는 같은 결과를 큰 걸음(360 × 2의 거듭제곱)으로 먼저 줄여 구한다: 2^56보다 작은 각도에서는 그 뺄셈과 덧셈이
 * 모두 정확하므로 한 번씩 뺀 것과 값이 같다. 절댓값이 2^56 이상이거나 무한대면 null이다(CSP는 그런 값에서 2 × 10^14번 넘게 돌거나 끝나지 않는다).
 */
export function wrapClipBrushAngle(angle: number): number | null {
  if (!(angle > 360) && !(0 > angle)) return angle;
  if (!(Math.abs(angle) < WRAP_LIMIT)) return null;
  let result = angle;
  if (result > 360) {
    for (let step = WRAP_LARGEST_STEP; step >= 720; step /= 2) {
      const next = result - step;
      if (next > 360) result = next;
    }
    do result += -360;
    while (result > 360);
  }
  if (0 > result) {
    for (let step = WRAP_LARGEST_STEP; step >= 720; step /= 2) {
      const next = result + step;
      if (0 > next) result = next;
    }
    do result += 360;
    while (0 > result);
  }
  return result;
}

/**
 * 구간 안의 자리 t에서 펜의 각도(R1). 두 끝 점의 각도(점 +48, 도) 차이를 가까운 쪽으로 돌려(180보다 크면 360을 빼고, −180보다 작으면 360을 더한다)
 * t만큼 간 뒤 `wrapClipBrushAngle`로 감는다. 감을 수 없는 값이면 null이다.
 */
export function interpolateClipBrushPenAngle(start: number, end: number, t: number): number | null {
  let delta = end - start;
  if (delta > 180) delta += -360;
  else if (-180 > delta) delta += 360;
  return wrapClipBrushAngle(delta * t + start);
}

/** 라디안을 도로 바꾸는 CSP의 상수(R1). */
const DEGREES_PER_RADIAN = 57.29577951308232;

/**
 * 선의 방향(도, R1). 접선 (x, y)가 x > 0이면 atan(y ÷ x)를 도로 바꾼 값(음수면 360을 더한다), x < 0이면 그 값에 180을 더한 값, 그 밖에는(x가 0이나
 * NaN) y가 0 이상이면 90, 아니면(음수나 NaN) 270이다. 0은 캔버스의 +x, 90은 +y(아래) 쪽이다. CSP는 운영체제 수학 라이브러리의 아크탄젠트를 쓰므로
 * 마지막 자리가 `Math.atan`과 다를 수 있다.
 */
export function clipBrushLineDirection(x: number, y: number): number {
  if (x > 0) {
    const degrees = Math.atan(y / x) * DEGREES_PER_RADIAN;
    return degrees < 0 ? 360 + degrees : degrees;
  }
  if (0 > x) return Math.atan(y / x) * DEGREES_PER_RADIAN + 180;
  return y >= 0 ? 90 : 270;
}

/**
 * 설정이 선의 방향을 쓰는지(R1): `RotationEffector`나 `RotationEffectorInSpray`에 0x40이 있거나 `StyleFlag`에 0x10과 0x20이 모두 있을 때다. CSP는
 * 이때만 찍는 자리의 선 방향을 구하고, 획의 첫 점에 놓이는 찍기를 찍지 않는다(`ClipBrushStampOptions.advance`).
 */
export function clipBrushUsesLineDirection(style: Pick<ClipBrushStyle, "integers">): boolean {
  const { RotationEffector, RotationEffectorInSpray, StyleFlag } = style.integers;
  return (RotationEffector & 0x40) !== 0 || (RotationEffectorInSpray & 0x40) !== 0 || (StyleFlag & 0x30) === 0x30;
}

/** 효과의 난수 항만 건다(R1: 0x80이 있으면 (1 − 최소) × 난수 + 최소를 곱한다). 점의 배율을 바로 쓰는 구간에서 쓴다. */
export function applyClipBrushRandomTerm(value: number, effector: ClipBrushEffector, random: { state: number }): number {
  if ((effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.random) === 0) return value;
  const draw = nextClipBrushRandom(random);
  const min = Math.fround(effector.randomMin);
  return value * ((1 - min) * draw + min);
}

type ReadableEffectors = Readonly<Record<ClipBrushEffectorColumn, ClipBrushEffector>>;

const checkedEffectors = new WeakMap<ClipBrushStyle["effectors"], ReadableEffectors | string>();

/**
 * 설정의 효과 칸들. 풀지 못한 칸이 있으면 그 이유다. CSP는 효과 칸 하나라도 풀지 못하면 그 행에서 읽기를 끝내므로, 찍기 계산이 쓰지 않는 칸(색 효과
 * 등)도 같이 본다. 찍을 때마다 부르므로 설정마다 한 번만 살핀다.
 */
function readableEffectors(effectors: ClipBrushStyle["effectors"]): ReadableEffectors | string {
  const known = checkedEffectors.get(effectors);
  if (known !== undefined) return known;
  const unreadable = CLIP_BRUSH_EFFECTOR_COLUMNS.filter((name) => effectors[name] === null);
  const checked = unreadable.length > 0 ? `풀지 못한 효과 칸이 있는 설정이다(${unreadable.join(", ")})` : (effectors as ReadableEffectors);
  checkedEffectors.set(effectors, checked);
  return checked;
}

/**
 * 한 번 찍는 값을 CSP처럼 계산한다(R1). `size`는 획의 브러시 크기(반지름, 벡터 객체의 `brushSize`)이고, 이중 브러시의 둘째 설정(`dualStyle`)은 그
 * 설정의 `PenRadius`를 크기로 써서 따로 계산한다. `random.state`는 획의 난수 상태이고 난수를 쓸 때마다 바뀐다(구간의 시작 값은 점 +80).
 *
 * - 크기: 스프레이면 `size`를 쓰지 않고 `SpraySizeBase`에 `SpraySizeEffector`를 건다(난수 없음). 아니면 `size`에 `SizeEffector`를 건다(비트가
 *   0x1뿐이면 그대로, `directSize`면 난수 항만). 그 뒤 점의 폭 배율을 곱한다.
 * - 끝의 굳기: 끝 모양 그림(`StyleFlag` 0x10)이거나 `Hardness`가 0.99999999 이상(NaN 포함)이면 굳은 끝(굳기 1)이고 아니면 부드러운 끝이다. 부드러운
 *   끝은 크기가 3보다 크고 (1 − 굳기) × 크기가 25보다 크면 안티에일리어싱을 끈다.
 * - 회전: `RotationEffector`에 0x1이 없으면 0이다. 있으면 `RotationBase`에 펜 각도(0x10·0x20)나 선의 방향(0x40, 앞의 둘이 없을 때)을 더하고,
 *   0x80이면 (난수 − 0.5) × `RotationRandom` × 360을 더하고, 끝 모양을 세로로 뒤집으면 180을 더한 뒤 감는다. 회전의 난수는 스프레이에서도 쓴다.
 * - 두께: `ThicknessEffector`에 0x1이 없으면 1이다. 있으면 `ThicknessBase`(비트가 0x1뿐) 또는 효과를 건 값이고, 크기 × 두께가 1보다 작을 때만
 *   크기가 1 이상이면 1 ÷ 크기, 아니면 1(두께가 1보다 작을 때)로 올린다.
 * - 간격(`AutoIntervalType`): 0이면 `IntervalBase`에 `IntervalEffector`를 건 값, 1·3·그 밖이면 0.12·0.04·0.08에 굳기와 두께를 반영한 값을 계수로
 *   삼아 거리 = 2 × max(크기, 0.1) × 계수다. 거리의 하한은 1이고 안티에일리어싱이 켜져 있고 두께가 1보다 작으면 max(두께, 0.5)다. 4·5는 따로다:
 *   거리 1, 크기가 3보다 크고 (1 − 굳기) × 크기가 4보다 크면 그 값의 0.25배(5는 `IntervalBase`를 넘지 않는다).
 * - 불투명도: `OpacityEffector`에 0x1이 없거나 비트가 0x1뿐이면 1, 아니면 1에 효과를 건 값(1보다 크면 1)이다.
 * - 흐름: `FlowEffector`에 0x1이 없으면 1이고 점의 배율도 곱하지 않는다. 있으면 `FlowBase`(비트가 0x1뿐) 또는 효과를 건 값에 점의 불투명도 배율을
 *   곱한다.
 * - 크기 하한: 크기가 1보다 작을 때만 본다. `StyleFlag` 0x8이면 0.51까지 올리고, 안티에일리어싱이 꺼져 있고 굳은 끝인 경우가 아니면 흐름에 크기를
 *   곱하고 크기를 1로 둔다(모자란 크기를 흐름으로 바꾼다). 크기의 상한은 없다.
 * - 흐름 보정(`StyleFlag`에 0x4가 있고 0x1000이 없을 때): 간격 계수가 0.33보다 작으면 흐름에 3 × 계수를 곱하고, 두께가 1보다 작으면 두께로 나눈다.
 * - 끝으로 부드러운 끝은 크기에 (1.5 − 0.5 × 굳기)를 곱하고, 흐름은 1로 누른다.
 *
 * 계산하지 않는 경우에는 이유를 문자열로 돌려준다: 리본 설정, `chooseTip`이 없는 끝 모양 설정, 효과 칸 열다섯 가운데 풀지 못한 칸(null)이 하나라도
 * 있는 설정(이 계산이 쓰지 않는 칸이어도 그렇다. CSP는 그런 행에서 브러시 관리자 읽기를 끝내므로 찍을 설정이 없다), 감을 수 없는 회전 값. 수 열이
 * 유한하지 않은 값이어도 비교 방향은 CSP와 같다(NaN은 대부분의 한도를 그대로 지나간다).
 */
export function clipBrushStamp(
  style: ClipBrushStyle,
  point: ClipBrushStampPoint,
  size: number,
  random: { state: number },
  options: ClipBrushStampOptions = {},
): ClipBrushStamp | string {
  const { integers, values } = style;
  const styleFlag = integers.StyleFlag;
  if ((styleFlag & 0x20) !== 0) return "리본 설정(StyleFlag 0x20)은 CSP가 다른 계산으로 그린다";
  const effectors = readableEffectors(style.effectors);
  if (typeof effectors === "string") return effectors;
  const { SizeEffector, SpraySizeEffector, ThicknessEffector, IntervalEffector, OpacityEffector, FlowEffector, TextureDensityEffector } = effectors;
  const spray = (integers.SprayFlag & 1) !== 0;
  const tipImage = (styleFlag & 0x10) !== 0;
  // CSP는 끝 모양 그림을 쓰는 설정이 스프레이가 아닐 때만 여기서 끝 모양을 고른다.
  const needsTip = tipImage && !spray;
  const chooseTip = needsTip ? options.chooseTip : undefined;
  if (needsTip && chooseTip === undefined) return "끝 모양 설정(StyleFlag 0x10)은 chooseTip 없이 계산하지 않는다";
  const advance = (styleFlag & 0x8000) !== 0 ? options.advance !== false : true;
  // 스프레이 설정은 효과의 난수 항을 걸지 않는다(회전의 난수는 건다).
  const effectRandom = spray ? null : random;

  let stampSize: number;
  if (spray) {
    stampSize = SpraySizeEffector.flags === 1 ? values.SpraySizeBase : applyClipBrushEffector(values.SpraySizeBase, SpraySizeEffector, point, null);
  } else if (SizeEffector.flags === 1) {
    stampSize = size;
  } else if (point.directSize) {
    stampSize = applyClipBrushRandomTerm(size, SizeEffector, random);
  } else {
    stampSize = applyClipBrushEffector(size, SizeEffector, point, random);
  }
  let antiAlias = options.antiAliasOff === true ? 0 : integers.AntiAlias;
  stampSize *= point.width;

  let hardness = 1;
  let soft = false;
  let flip = false;
  let mirror = false;
  let tipEnded = false;
  if (chooseTip !== undefined) {
    const choice = chooseTip(random, advance);
    tipEnded = choice.end === true;
    // "끝"이면 CSP는 뒤집기를 정하지 않는다(둘 다 거짓으로 남는다).
    flip = !tipEnded && choice.flip;
    mirror = !tipEnded && choice.mirror === true;
  }
  if (!tipImage && 0.99999999 > values.Hardness) {
    soft = true;
    hardness = values.Hardness;
    if (stampSize > 3 && (1 - hardness) * stampSize > 25) antiAlias = 0;
  }

  let rotation = 0;
  const rotationFlags = integers.RotationEffector;
  if ((rotationFlags & 0x1) !== 0) {
    let angle = values.RotationBase;
    if ((rotationFlags & 0x30) !== 0) angle += point.angle;
    else if ((rotationFlags & 0x40) !== 0) angle += point.direction;
    if ((rotationFlags & 0x80) !== 0) angle += (nextClipBrushRandom(random) + -0.5) * values.RotationRandom * 360;
    if (flip) angle += 180;
    const wrapped = wrapClipBrushAngle(angle);
    if (wrapped === null) return "회전 값이 너무 커서 감을 수 없다(CSP도 이 값에서는 끝나지 않는다)";
    rotation = wrapped;
  }

  let thickness = 1;
  const thicknessFlags = ThicknessEffector.flags;
  if ((thicknessFlags & 0x1) !== 0) {
    thickness = thicknessFlags === 1 ? values.ThicknessBase : applyClipBrushEffector(values.ThicknessBase, ThicknessEffector, point, effectRandom);
    if (1 > stampSize * thickness) {
      if (!(1 > stampSize)) thickness = 1 / stampSize;
      else if (1 > thickness) thickness = 1;
    }
  }

  const intervalType = integers.AutoIntervalType;
  let step = 1;
  let factor = 1;
  if (intervalType === 4 || intervalType === 5) {
    if (stampSize > 3) {
      const softSpan = (1 - hardness) * stampSize;
      if (softSpan > 4) {
        step = softSpan * 0.25;
        if (intervalType === 5 && step > values.IntervalBase) step = values.IntervalBase;
      }
    }
  } else {
    if (intervalType === 0) {
      factor = IntervalEffector.flags === 1 ? values.IntervalBase : applyClipBrushEffector(values.IntervalBase, IntervalEffector, point, effectRandom);
    } else {
      const rate = intervalType === 1 ? 0.12 : intervalType === 3 ? 0.04 : 0.08;
      const byHardness = ((hardness > 0.2 ? hardness : 0.2) * -2.5 + 3.5) * rate;
      factor = thickness < 1 ? (thickness > 0.01 ? thickness : 0.01) * byHardness : byHardness;
    }
    if (!advance) factor = 0.25 < factor ? 0.25 : factor;
    const base = 0.1 > stampSize ? 0.1 : stampSize;
    step = base * factor;
    step += step;
    let minimum = 1;
    if (antiAlias !== 0 && 1 > thickness) minimum = 0.5 > thickness ? 0.5 : thickness;
    if (minimum > step) {
      step = minimum;
      factor = (minimum * 0.5) / base;
    }
  }

  let opacity = 1;
  const opacityFlags = OpacityEffector.flags;
  if ((opacityFlags & 0x1) !== 0 && opacityFlags !== 1) {
    opacity = applyClipBrushEffector(1, OpacityEffector, point, effectRandom);
    if (opacity > 1) opacity = 1;
  }

  let flow = 1;
  const flowFlags = FlowEffector.flags;
  if ((flowFlags & 0x1) !== 0) {
    if (flowFlags === 1) flow = values.FlowBase;
    else if (!point.directFlow) flow = applyClipBrushEffector(values.FlowBase, FlowEffector, point, effectRandom);
    else flow = spray ? values.FlowBase : applyClipBrushRandomTerm(values.FlowBase, FlowEffector, random);
    flow *= point.opacity;
  }

  if (1 > stampSize) {
    if ((styleFlag & 0x8) !== 0) stampSize = 0.51 > stampSize ? 0.51 : stampSize;
    if (antiAlias !== 0 || soft) {
      flow *= stampSize;
      stampSize = 1;
    }
  }

  if ((styleFlag & 0x1004) === 0x4) {
    flow = factor < 0.33 ? 3 * factor * flow : flow;
    if (1 > thickness) flow = flow / thickness;
  }

  let textureDensity = 0;
  const textureFlag = integers.TextureFlag;
  if ((textureFlag & 0x11) === 0x11) {
    if ((textureFlag & 0x20) !== 0 || TextureDensityEffector.flags === 1) {
      textureDensity = values.TextureDensityBase;
    } else {
      textureDensity = applyClipBrushEffector(values.TextureDensityBase, TextureDensityEffector, point, effectRandom);
      if (textureDensity > 1) textureDensity = 1;
    }
  }

  if (soft) stampSize *= hardness * -0.5 + 1.5;

  return {
    size: stampSize,
    opacity,
    flow: 1 < flow ? 1 : flow,
    thickness,
    rotation,
    step,
    antiAlias,
    thicknessAxisFlag: (styleFlag & 0x40) !== 0,
    textureDensity,
    mirror,
    tipEnded,
  };
}
