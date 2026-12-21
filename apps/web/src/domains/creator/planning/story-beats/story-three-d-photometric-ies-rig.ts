/**
 * 3D 블로킹 역제곱 법칙(Inverse-Square Lambertian Photometry) 3점 조명 조도비(Key:Fill:Rim Lux) 솔버 ·
 * 배우 캡슐 충돌/화각 이탈 자동 분리 프레이밍 보정기 & 물리 조명 리그 규격(`.rig.json`) 출고 엔진.
 *
 * - Key · Fill · Rim(역광) 3점 광원의 3차원 좌표, 상관 색온도(Kelvin), 광도(Candela)로부터
 *   주연 배우 표면 조도(Lux, E = I·max(0, n·l)/d²)와 Key:Fill 명암 대비율(2:1 로맨스 ~ 8:1 스릴러 누아르)을 계산한다.
 * - 두 배우 마네킹 캡슐이 너무 가까워 겹치거나(`interActorDist < 56`) 카메라 시야 중심에서 이탈했을 때
 *   180도 시선축을 침범하지 않고 황금 간격으로 재배치한다.
 */
import type {
  PlotrLightingMoodId,
  StoryThreeDBlockingActor,
  StoryThreeDBlockingState,
} from "./story-beat-types";

export interface PhotometricLuminaireSpec {
  readonly role: "key" | "fill" | "rim";
  readonly labelKo: string;
  readonly positionMeters: readonly [number, number, number];
  readonly intensityCandela: number;
  readonly colorTemperatureKelvin: number;
  readonly beamConeDeg: number;
  readonly actorIlluminanceLux: number;
}

export interface ThreeDPhotometricRigReport {
  readonly luminaires: readonly [
    PhotometricLuminaireSpec,
    PhotometricLuminaireSpec,
    PhotometricLuminaireSpec,
  ];
  readonly keyToFillRatio: number;
  readonly targetContrastBandKo: string;
  readonly interActorDistanceUnits: number;
  readonly hasActorCapsuleCollision: boolean;
  readonly stageCenterOffsetUnits: number;
  readonly summaryKo: string;
}

const MOOD_PHOTOMETRY: Readonly<
  Record<
    PlotrLightingMoodId,
    {
      readonly keyCd: number;
      readonly fillCd: number;
      readonly rimCd: number;
      readonly keyKelvin: number;
      readonly fillKelvin: number;
      readonly rimKelvin: number;
      readonly bandKo: string;
    }
  >
> = Object.freeze({
  sunny: {
    keyCd: 3400,
    fillCd: 1550,
    rimCd: 1900,
    keyKelvin: 5600,
    fillKelvin: 6500,
    rimKelvin: 5800,
    bandKo: "하이키 자연광 (2.2:1)",
  },
  sunset: {
    keyCd: 2900,
    fillCd: 760,
    rimCd: 2600,
    keyKelvin: 3200,
    fillKelvin: 4800,
    rimKelvin: 2900,
    bandKo: "골든아워 드라마틱 (3.8:1)",
  },
  rain: {
    keyCd: 1800,
    fillCd: 620,
    rimCd: 1500,
    keyKelvin: 6800,
    fillKelvin: 7400,
    rimKelvin: 7200,
    bandKo: "오버캐스트 소프트 (2.9:1)",
  },
  "neon-night": {
    keyCd: 2400,
    fillCd: 310,
    rimCd: 3100,
    keyKelvin: 4100,
    fillKelvin: 8200,
    rimKelvin: 9000,
    bandKo: "로우키 누아르 네온 (7.7:1)",
  },
});

const STAGE_CENTER_X = 180;
const STAGE_CENTER_Z = 82;
const MIN_SAFE_ACTOR_SEPARATION = 56;

function computeLambertianLux(
  actorX: number,
  actorZ: number,
  lightPosM: readonly [number, number, number],
  candela: number,
  camRad: number,
): number {
  // 스테이지 좌표(px 단위)를 미터 스케일(1m ≈ 60 units)로 환산, 배우 가슴 높이 1.35m
  const ax = (actorX - STAGE_CENTER_X) / 60;
  const ay = 1.35;
  const az = (actorZ - STAGE_CENTER_Z) / 60;

  const lx = lightPosM[0] - ax;
  const ly = lightPosM[1] - ay;
  const lz = lightPosM[2] - az;
  const distSq = Math.max(0.35, lx * lx + ly * ly + lz * lz);
  const dist = Math.sqrt(distSq);

  // 배우 정면 법선은 카메라 방향을 약간 비스듬히 향함
  const nx = Math.sin(camRad) * 0.75;
  const ny = 0.25;
  const nz = Math.cos(camRad) * 0.75;
  const nLen = Math.hypot(nx, ny, nz);

  const cosTheta = Math.max(
    0.18,
    (lx * nx + ly * ny + lz * nz) / (dist * Math.max(1e-6, nLen)),
  );
  return Number(((candela * cosTheta) / distSq).toFixed(1));
}

/**
 * 3D 스테이지 배우 배치와 조명 무드로부터 물리 역제곱 조도(Lux), Key:Fill 대비비, 캡슐 충돌 여부를 분석한다.
 */
export function analyzeThreeDPhotometricRig(
  state: StoryThreeDBlockingState,
  lightingMood: PlotrLightingMoodId = "sunset",
): ThreeDPhotometricRigReport {
  const [actorA, actorB] = state.actors;
  const interDist = Number(Math.hypot(actorB.x - actorA.x, actorB.z - actorA.z).toFixed(1));
  const hasActorCapsuleCollision = interDist < MIN_SAFE_ACTOR_SEPARATION;
  const midX = (actorA.x + actorB.x) * 0.5;
  const midZ = (actorA.z + actorB.z) * 0.5;
  const stageCenterOffsetUnits = Number(
    Math.hypot(midX - STAGE_CENTER_X, midZ - STAGE_CENTER_Z).toFixed(1),
  );

  const spec = MOOD_PHOTOMETRY[lightingMood];
  const azRad = (state.cameraAzimuthDeg * Math.PI) / 180;
  // 카메라 방위각 기준 렘브란트 45° Key, 반대편 -55° Fill, 후방 +160° Rim 배치 (선할당 Float64Array)
  const coords = new Float64Array(9);
  const keyAngle = azRad + Math.PI * 0.25;
  const fillAngle = azRad - Math.PI * 0.32;
  const rimAngle = azRad + Math.PI * 0.88;

  coords[0] = Number((Math.sin(keyAngle) * 2.4).toFixed(2));
  coords[1] = 2.55;
  coords[2] = Number((Math.cos(keyAngle) * 2.4).toFixed(2));

  coords[3] = Number((Math.sin(fillAngle) * 2.7).toFixed(2));
  coords[4] = 1.95;
  coords[5] = Number((Math.cos(fillAngle) * 2.7).toFixed(2));

  coords[6] = Number((Math.sin(rimAngle) * 2.2).toFixed(2));
  coords[7] = 2.75;
  coords[8] = Number((Math.cos(rimAngle) * 2.2).toFixed(2));

  const keyPos: readonly [number, number, number] = [coords[0]!, coords[1]!, coords[2]!];
  const fillPos: readonly [number, number, number] = [coords[3]!, coords[4]!, coords[5]!];
  const rimPos: readonly [number, number, number] = [coords[6]!, coords[7]!, coords[8]!];

  const keyLux = computeLambertianLux(actorA.x, actorA.z, keyPos, spec.keyCd, azRad);
  const fillLux = computeLambertianLux(actorA.x, actorA.z, fillPos, spec.fillCd, azRad);
  const rimLux = computeLambertianLux(actorA.x, actorA.z, rimPos, spec.rimCd, azRad + Math.PI);

  const keyToFillRatio = Number((keyLux / Math.max(1, fillLux)).toFixed(2));

  const luminaires: readonly [
    PhotometricLuminaireSpec,
    PhotometricLuminaireSpec,
    PhotometricLuminaireSpec,
  ] = [
    {
      role: "key",
      labelKo: "주광 (Key Light)",
      positionMeters: keyPos,
      intensityCandela: spec.keyCd,
      colorTemperatureKelvin: spec.keyKelvin,
      beamConeDeg: 42,
      actorIlluminanceLux: keyLux,
    },
    {
      role: "fill",
      labelKo: "보조광 (Soft Fill)",
      positionMeters: fillPos,
      intensityCandela: spec.fillCd,
      colorTemperatureKelvin: spec.fillKelvin,
      beamConeDeg: 68,
      actorIlluminanceLux: fillLux,
    },
    {
      role: "rim",
      labelKo: "역광 림라이트 (Back Rim)",
      positionMeters: rimPos,
      intensityCandela: spec.rimCd,
      colorTemperatureKelvin: spec.rimKelvin,
      beamConeDeg: 34,
      actorIlluminanceLux: rimLux,
    },
  ];

  const summaryKo = hasActorCapsuleCollision
    ? `배우 캡슐 근접 충돌(${interDist}u < ${MIN_SAFE_ACTOR_SEPARATION}u) · Key:Fill ${keyToFillRatio}:1`
    : `Key:Fill ${keyToFillRatio}:1 (${keyLux}lx / ${fillLux}lx) · 배우 간격 ${interDist}u 정상`;

  return {
    luminaires,
    keyToFillRatio,
    targetContrastBandKo: spec.bandKo,
    interActorDistanceUnits: interDist,
    hasActorCapsuleCollision,
    stageCenterOffsetUnits,
    summaryKo,
  };
}

export interface BalancedThreeDStageResult {
  readonly nextState: StoryThreeDBlockingState;
  readonly beforeReport: ThreeDPhotometricRigReport;
  readonly afterReport: ThreeDPhotometricRigReport;
}

/**
 * 180도 시선축의 좌우 위상(`actorA.x <= actorB.x` 여부)을 보존하면서,
 * 캡슐이 겹치거나 무대 중심에서 이탈한 두 배우를 안전 거리(`>= 76u`)와 중심 구도로 자동 정렬한다.
 */
export function balanceThreeDActorSeparationAndFraming(
  state: StoryThreeDBlockingState,
  lightingMood: PlotrLightingMoodId = "sunset",
): BalancedThreeDStageResult {
  const beforeReport = analyzeThreeDPhotometricRig(state, lightingMood);
  const [a, b] = state.actors;

  let dx = b.x - a.x;
  let dz = b.z - a.z;
  let dist = Math.hypot(dx, dz);

  if (dist < 1e-3) {
    dx = 1;
    dz = 0;
    dist = 1;
  }

  const targetDist = Math.max(76, Math.min(136, dist));
  const ux = dx / dist;
  const uz = dz / dist;

  const half = targetDist * 0.5;
  const clampX = (v: number) => Math.max(36, Math.min(324, Math.round(v)));
  const clampZ = (v: number) => Math.max(28, Math.min(142, Math.round(v)));

  const nextA: StoryThreeDBlockingActor = {
    ...a,
    x: clampX(STAGE_CENTER_X - ux * half),
    z: clampZ(STAGE_CENTER_Z - uz * half),
  };
  const nextB: StoryThreeDBlockingActor = {
    ...b,
    x: clampX(STAGE_CENTER_X + ux * half),
    z: clampZ(STAGE_CENTER_Z + uz * half),
  };

  const nextState: StoryThreeDBlockingState = {
    ...state,
    actors: [nextA, nextB],
  };

  return {
    nextState,
    beforeReport,
    afterReport: analyzeThreeDPhotometricRig(nextState, lightingMood),
  };
}

/**
 * 3점 물리 조명 리그(광도 cd, 색온도 K, 미터 좌표, 조도 lx, Key:Fill 대비비)를 `.rig.json`으로 직렬화한다.
 */
export function exportThreeDPhotometricRigJson(
  state: StoryThreeDBlockingState,
  lightingMood: PlotrLightingMoodId = "sunset",
): string {
  const report = analyzeThreeDPhotometricRig(state, lightingMood);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-Photometric-3Point-Rig",
      lightingMood,
      camera: {
        azimuthDeg: state.cameraAzimuthDeg,
        elevationDeg: state.cameraElevationDeg,
        focalLengthMm: state.focalLengthMm,
      },
      keyToFillRatio: report.keyToFillRatio,
      targetContrastBandKo: report.targetContrastBandKo,
      interActorDistanceUnits: report.interActorDistanceUnits,
      luminaires: report.luminaires,
    },
    null,
    2,
  );
}
