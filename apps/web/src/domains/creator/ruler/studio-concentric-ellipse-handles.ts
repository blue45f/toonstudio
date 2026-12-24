/**
 * 타원인 동심원자의 손잡이 둘. 긴 축의 손잡이는 각도를, 짧은 축의 손잡이는 비율을 바꾼다. 자리는 모두 중심에서 잰 문서 px이고, `scale`은 화면
 * 배율이다. 확대해도 손잡이는 화면에서 같은 거리에 있다.
 */
import {
  clamp,
  directionFromAngleDeg,
  normalizeStudioParallelAngleDeg,
  STUDIO_CONCENTRIC_MIN_RATIO,
  type StudioConcentricEllipse,
  type StudioGuidePoint,
} from "../workspace/advanced-ruler-guide-snap";

/** 중심에서 긴 축의 손잡이까지의 화면 거리. */
const FAR_DISTANCE = 96;
/** 비율이 0일 때 중심에서 짧은 축의 손잡이까지의 화면 거리. 더 가까우면 중심의 손잡이에 가린다. */
const NEAR_DISTANCE = 24;
/** 끄는 동안의 가장 둥근 비율. 1이면 원이 되어 끌던 손잡이가 사라지므로 여기서 멈춘다. */
const ROUNDEST_RATIO = 0.99;

export function concentricAngleHandle({ angleDeg }: StudioConcentricEllipse, scale: number): StudioGuidePoint {
  const axis = directionFromAngleDeg(angleDeg);
  return { x: (axis.x * FAR_DISTANCE) / scale, y: (axis.y * FAR_DISTANCE) / scale };
}

export function concentricRatioHandle({ ratio, angleDeg }: StudioConcentricEllipse, scale: number): StudioGuidePoint {
  const axis = directionFromAngleDeg(angleDeg);
  const distance = (NEAR_DISTANCE + (FAR_DISTANCE - NEAR_DISTANCE) * ratio) / scale;
  return { x: -axis.y * distance, y: axis.x * distance };
}

/** 긴 축의 손잡이를 `at`으로 끌었을 때의 모양. */
export function turnConcentricEllipse(ellipse: StudioConcentricEllipse, at: StudioGuidePoint): StudioConcentricEllipse {
  return { ...ellipse, angleDeg: normalizeStudioParallelAngleDeg((Math.atan2(at.y, at.x) * 180) / Math.PI) };
}

/** 짧은 축의 손잡이를 `at`으로 끌었을 때의 모양. 축에서 벗어난 만큼은 보지 않는다. 비율은 1000분의 1까지 적는다. */
export function pressConcentricEllipse(ellipse: StudioConcentricEllipse, at: StudioGuidePoint, scale: number): StudioConcentricEllipse {
  const axis = directionFromAngleDeg(ellipse.angleDeg);
  const distance = (at.y * axis.x - at.x * axis.y) * scale;
  const ratio = Math.round(((distance - NEAR_DISTANCE) / (FAR_DISTANCE - NEAR_DISTANCE)) * 1000) / 1000;
  return { ...ellipse, ratio: clamp(ratio, STUDIO_CONCENTRIC_MIN_RATIO, ROUNDEST_RATIO) };
}

/** 손잡이를 놓은 모양을 자에 적을 값. 끝까지 끌었으면 원이라 없다. */
export function releasedConcentricEllipse(ellipse: StudioConcentricEllipse): StudioConcentricEllipse | undefined {
  return ellipse.ratio < ROUNDEST_RATIO ? ellipse : undefined;
}
