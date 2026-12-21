/**
 * 3D 블로킹 무대용 NOAA/Spencer 천문 태양 위치(위도·계절·시각 기반 고도/방위각/그림자비) ·
 * 플랑크 흑체 상관 색온도(Planckian CCT 2200K~8200K) 디렉터 및
 * 히치콕 돌리 줌(Contrazoom / Vertigo — 피사체 배율 불변 초점거리×카메라 거리 공변) 광학 솔버.
 */
import type {
  PlotrLightingMoodId,
  StoryThreeDBlockingActor,
  StoryThreeDBlockingState,
} from "./story-beat-types";

export interface SolarTimePreset {
  readonly id: "dawn-golden" | "high-noon" | "sunset-magic" | "midnight-moon";
  readonly labelKo: string;
  readonly solarHour: number;
}

export const SOLAR_TIME_PRESETS: readonly SolarTimePreset[] = Object.freeze([
  Object.freeze({ id: "dawn-golden", labelKo: "새벽 06:30", solarHour: 6.5 }),
  Object.freeze({ id: "high-noon", labelKo: "정오 12:30", solarHour: 12.5 }),
  Object.freeze({ id: "sunset-magic", labelKo: "석양 17:45", solarHour: 17.75 }),
  Object.freeze({ id: "midnight-moon", labelKo: "심야 22:00", solarHour: 22.0 }),
]);

export interface PhysicalSolarEphemerisReport {
  readonly latitudeDeg: number;
  readonly dayOfYear: number;
  readonly solarHour: number;
  readonly solarElevationDeg: number;
  readonly solarAzimuthDeg: number;
  readonly airMass: number;
  readonly colorTemperatureKelvin: number;
  readonly groundShadowLengthRatio: number;
  readonly skyDomeOklch: string;
  readonly recommendedMood: PlotrLightingMoodId;
  readonly phaseLabelKo: string;
}

export interface DollyZoomLensPreset {
  readonly id: "wide-24" | "standard-50" | "tele-85";
  readonly labelKo: string;
  readonly focalLengthMm: number;
}

export const DOLLY_ZOOM_LENS_PRESETS: readonly DollyZoomLensPreset[] = Object.freeze([
  Object.freeze({ id: "wide-24", labelKo: "24mm 광각 압도", focalLengthMm: 24 }),
  Object.freeze({ id: "standard-50", labelKo: "50mm 표준 유지", focalLengthMm: 50 }),
  Object.freeze({ id: "tele-85", labelKo: "85mm 망원 압축", focalLengthMm: 85 }),
]);

export interface DollyZoomSolveResult {
  readonly nextState: StoryThreeDBlockingState;
  readonly previousFocalMm: number;
  readonly targetFocalMm: number;
  readonly distanceScaleFactor: number;
  readonly preservedSubjectFovRatio: number;
  readonly backgroundFovHorizontalDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const STAGE_MIN_X = 24;
const STAGE_MAX_X = 336;
const STAGE_MIN_Z = 24;
const STAGE_MAX_Z = 156;

/**
 * 위도(기본 서울 37.57°N), 연중 일수(기본 춘추분 인근 265일), 태양시(0~24h)로부터
 * Bennett 대기 굴절 보정 태양 고도, 방위각, Kasten-Young 대기 질량(Air Mass),
 * 상관 색온도(Kelvin), 바닥 그림자 배율 및 OKLCH 하늘색을 계산한다.
 */
export function solvePhysicalSolarEphemeris(options?: {
  readonly latitudeDeg?: number;
  readonly dayOfYear?: number;
  readonly solarHour?: number;
}): PhysicalSolarEphemerisReport {
  const latDeg = Math.max(-66, Math.min(66, options?.latitudeDeg ?? 37.57));
  const day = Math.max(1, Math.min(365, Math.round(options?.dayOfYear ?? 265)));
  const hourRaw = Number.isFinite(options?.solarHour) ? (options?.solarHour ?? 17.5) : 17.5;
  const solarHour = ((hourRaw % 24) + 24) % 24;

  // Cooper 태양 적위 공식 delta = 23.45 * sin(360/365 * (284 + N))
  const declRad = 23.45 * Math.sin(((2 * Math.PI) / 365) * (284 + day)) * DEG_TO_RAD;
  const latRad = latDeg * DEG_TO_RAD;
  const hourAngleDeg = 15 * (solarHour - 12);
  const hourAngleRad = hourAngleDeg * DEG_TO_RAD;

  const sinElev =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const geometricElevDeg = Math.asin(Math.max(-1, Math.min(1, sinElev))) * RAD_TO_DEG;

  // Bennett 대기 굴절 보정 (지평선 부근에서 태양 고도 +0.57° 부상)
  const refractionDeg =
    geometricElevDeg > -1.0
      ? 1.02 /
        Math.tan((geometricElevDeg + 10.3 / (geometricElevDeg + 5.11)) * DEG_TO_RAD) /
        60
      : 0;
  const solarElevationDeg = Number((geometricElevDeg + refractionDeg).toFixed(2));

  const cosElev = Math.max(1e-4, Math.cos(geometricElevDeg * DEG_TO_RAD));
  const cosAz = Math.max(
    -1,
    Math.min(
      1,
      (Math.sin(declRad) - Math.sin(latRad) * sinElev) /
        (Math.max(1e-4, Math.cos(latRad)) * cosElev),
    ),
  );
  const baseAzDeg = Math.acos(cosAz) * RAD_TO_DEG;
  const solarAzimuthDeg = Number(
    (hourAngleDeg <= 0 ? baseAzDeg : 360 - baseAzDeg).toFixed(1),
  );

  // Kasten-Young (1989) 상대 대기 질량 (Air Mass)
  const airMass =
    solarElevationDeg > 0.5
      ? Number(
          (
            1 /
            (Math.sin(solarElevationDeg * DEG_TO_RAD) +
              0.50572 * Math.pow(solarElevationDeg + 6.07995, -1.6364))
          ).toFixed(2),
        )
      : 38;

  let colorTemperatureKelvin: number;
  let skyDomeOklch: string;
  let recommendedMood: PlotrLightingMoodId;
  let phaseLabelKo: string;

  if (solarElevationDeg <= -4) {
    colorTemperatureKelvin = 8200;
    skyDomeOklch = "oklch(0.26 0.08 262)";
    recommendedMood = "neon-night";
    phaseLabelKo = "심야 달빛 · 야경";
  } else if (solarElevationDeg < 14) {
    const t = Math.max(0, (solarElevationDeg + 4) / 18);
    colorTemperatureKelvin = Math.round(2200 + t * 1450);
    skyDomeOklch = `oklch(${(0.58 + t * 0.14).toFixed(2)} 0.15 ${(38 + t * 24).toFixed(0)})`;
    recommendedMood = "sunset";
    phaseLabelKo = solarHour < 12 ? "새벽 골든아워" : "석양 매직아워";
  } else if (solarElevationDeg < 34) {
    const t = (solarElevationDeg - 14) / 20;
    colorTemperatureKelvin = Math.round(3650 + t * 1550);
    skyDomeOklch = "oklch(0.76 0.09 82)";
    recommendedMood = "sunny";
    phaseLabelKo = "오전·오후 사광";
  } else {
    colorTemperatureKelvin = Math.round(5400 + Math.min(1100, (solarElevationDeg - 34) * 28));
    skyDomeOklch = "oklch(0.84 0.07 235)";
    recommendedMood = "sunny";
    phaseLabelKo = "정오 주광";
  }

  const effectiveAngleDeg = solarElevationDeg > 3 ? solarElevationDeg : 18;
  const groundShadowLengthRatio = Number(
    Math.min(6.5, Math.max(0.25, 1 / Math.tan(effectiveAngleDeg * DEG_TO_RAD))).toFixed(2),
  );

  return {
    latitudeDeg: latDeg,
    dayOfYear: day,
    solarHour: Number(solarHour.toFixed(2)),
    solarElevationDeg,
    solarAzimuthDeg,
    airMass,
    colorTemperatureKelvin,
    groundShadowLengthRatio,
    skyDomeOklch,
    recommendedMood,
    phaseLabelKo,
  };
}

function clampStageX(v: number): number {
  return Math.max(STAGE_MIN_X, Math.min(STAGE_MAX_X, Math.round(v)));
}

function clampStageZ(v: number): number {
  return Math.max(STAGE_MIN_Z, Math.min(STAGE_MAX_Z, Math.round(v)));
}

/**
 * 히치콕 돌리 줌(Contrazoom / Vertigo):
 * 렌즈 초점거리 `focalLengthMm`를 `targetFocalLengthMm`(24~85mm)로 바꿀 때,
 * 주연 피사체(`focusActorId`)와 카메라 사이의 광축 거리를 `f_target / f_prev` 비율로 동시 신축하여
 * 화면 속 주연 인물의 프레이밍 크기는 보존하면서 배경 공간 화각과 원근 압축감만 극적으로 전환한다.
 */
export function solveDollyZoomBlockingState(
  state: StoryThreeDBlockingState,
  targetFocalLengthMmRaw: number,
  focusActorId: "actor-a" | "actor-b" = "actor-a",
): DollyZoomSolveResult {
  const prevFocal = Math.max(24, Math.min(85, Math.round(state.focalLengthMm)));
  const targetFocal = Math.max(24, Math.min(85, Math.round(targetFocalLengthMmRaw)));
  const ratio = targetFocal / prevFocal;

  const [actorA, actorB] = state.actors;
  const midX = (actorA.x + actorB.x) * 0.5;
  const midZ = (actorA.z + actorB.z) * 0.5;
  const azRad = state.cameraAzimuthDeg * DEG_TO_RAD;

  // StoryThreeDPerspectiveCamera / BlockingStrip 과 동일한 카메라 기준점 유도
  const camX = midX + Math.sin(azRad) * 62;
  const camZ = midZ + Math.cos(azRad) * 62;

  const focusActor = focusActorId === "actor-a" ? actorA : actorB;
  const otherActor = focusActorId === "actor-a" ? actorB : actorA;

  // 카메라 -> 주연 피사체 벡터를 ratio 배율로 스케일, 조연은 주연 뒤/앞 상대 깊이를 배경 압축 효과에 맞게 보존
  const fVecX = focusActor.x - camX;
  const fVecZ = focusActor.z - camZ;
  const prevDist = Math.max(12, Math.hypot(fVecX, fVecZ));

  const nextFocusX = clampStageX(camX + fVecX * ratio);
  const nextFocusZ = clampStageZ(camZ + fVecZ * ratio);
  const actualFocusDist = Math.max(12, Math.hypot(nextFocusX - camX, nextFocusZ - camZ));

  // 조연은 주연과의 원래 월드 오프셋을 유지해 망원에서 가까워 보이고 광각에서 멀어 보이도록 배치
  const relOtherX = otherActor.x - focusActor.x;
  const relOtherZ = otherActor.z - focusActor.z;
  const nextOtherX = clampStageX(nextFocusX + relOtherX);
  const nextOtherZ = clampStageZ(nextFocusZ + relOtherZ);

  const updatedFocus: StoryThreeDBlockingActor = {
    ...focusActor,
    x: nextFocusX,
    z: nextFocusZ,
  };
  const updatedOther: StoryThreeDBlockingActor = {
    ...otherActor,
    x: nextOtherX,
    z: nextOtherZ,
  };

  const nextActors: readonly [StoryThreeDBlockingActor, StoryThreeDBlockingActor] =
    focusActorId === "actor-a" ? [updatedFocus, updatedOther] : [updatedOther, updatedFocus];

  const preservedSubjectFovRatio = Number(
    ((targetFocal / actualFocusDist) / (prevFocal / prevDist)).toFixed(3),
  );
  // 36mm 풀프레임 센서 기준 수평 화각 = 2 * atan(18 / f)
  const backgroundFovHorizontalDeg = Number(
    (2 * Math.atan(18 / targetFocal) * RAD_TO_DEG).toFixed(1),
  );

  return {
    nextState: {
      ...state,
      focalLengthMm: targetFocal,
      actors: nextActors,
    },
    previousFocalMm: prevFocal,
    targetFocalMm: targetFocal,
    distanceScaleFactor: Number((actualFocusDist / prevDist).toFixed(3)),
    preservedSubjectFovRatio,
    backgroundFovHorizontalDeg,
  };
}
