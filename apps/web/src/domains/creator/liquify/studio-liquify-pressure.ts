/**
 * 리퀴파이 획이 펜 필압을 쓰는 방법. 다른 픽셀 붓과 같은 설정(`retouch-pressure`)을 쓴다.
 *
 * 리퀴파이 계산은 점의 `pressure`를 켠 항목(크기·세기)에 그대로 곱한다. 그래서 점에는 펜이 보낸 값 대신 고른 최소값과 곡선을 거친
 * 배율을 적는다.
 */
import { getRetouchPressure, retouchPressureWeights } from "../workspace/retouch-pressure";

import type { StudioLiquifyPointerPoint } from "../filter/liquify-pointer";

export interface LiquifyPressure {
  readonly points: (points: readonly StudioLiquifyPointerPoint[]) => StudioLiquifyPointerPoint[];
  readonly options: { readonly pressureAffectsRadius?: true; readonly pressureAffectsStrength?: true };
}

/** 지금 고른 설정으로 굳힌다. curve 는 작가가 펜에 맞춰 고른 필압 곡선의 지수다. */
export function holdLiquifyPressure(curve?: number): LiquifyPressure {
  const settings = getRetouchPressure("liquify");
  const weigh = retouchPressureWeights(settings, curve);
  return {
    points: (points) => points.map(({ x, y, pressure }) => {
      const { size, strength } = weigh(pressure);
      const scale = size ?? strength; // 둘 다 켜도 같은 값이다.
      return scale === undefined ? { x, y } : { x, y, pressure: scale };
    }),
    options: {
      ...(settings.size ? { pressureAffectsRadius: true } : {}),
      ...(settings.strength ? { pressureAffectsStrength: true } : {}),
    },
  };
}
