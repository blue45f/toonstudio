/**
 * @file chunked-sqlite-degree-sine.ts
 * @description CSP가 획을 그릴 때 쓰는 도 단위의 사인(31·36차 개정, 설계 문서 3.19·3.25절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)의 정적 분석(R1). 1도마다의 값을 유효 숫자 15자리로 적어 두고 쓴다. 여기서는 표를 옮기지 않고 계산해 같은
 * 자릿수로 맞춘다. 90도의 배수에서는 정확히 0이거나 ±1이다.
 */

/** 표의 끝(도). 361도의 코사인과 그다음 값까지 읽는다. */
const LAST_DEGREE = 451;

/** 1도마다의 사인. 코사인은 90도 뒤의 값이다. */
export const CLIP_SINES = Float64Array.from({ length: LAST_DEGREE + 1 }, (_value, degrees) => (degrees % 180 === 0 ? 0 : Number(Math.sin((degrees * Math.PI) / 180).toPrecision(15))));

/** 각도(0~450도)의 사인. 1도마다의 값 사이를 곧게 잇는다(R1). */
export function clipSineAt(degrees: number): number {
  const at = Math.floor(degrees);
  return CLIP_SINES[at]! + (CLIP_SINES[at + 1]! - CLIP_SINES[at]!) * (degrees - at);
}
