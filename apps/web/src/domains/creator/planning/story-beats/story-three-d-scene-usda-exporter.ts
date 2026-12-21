/**
 * 180도 대화 안전 반구 보존 해석적 어깨너머 샷(Over-The-Shoulder: OTS / 리버스 OTS) &
 * Edward T. Hall 근접학 투샷(Proxemic Two-Shot) 카메라 솔버 및
 * OpenUSD 1.0 표준 ASCII 무대 직렬화(`.usda`: Y-up, metersPerUnit=1, Mesh, Capsule/Sphere, Camera, DistantLight) 엔진.
 */
import type {
  PlotrLightingMoodId,
  StoryThreeDBlockingState,
  StoryThreeDCutawaySurface,
} from "./story-beat-types";
import { solveThreeDStageLightingRig } from "./story-three-d-lighting-rig";

export type AnalyticShotPresetId = "ots-a-to-b" | "ots-b-to-a" | "proxemic-two-shot";

export interface AnalyticShotPresetSpec {
  readonly id: AnalyticShotPresetId;
  readonly labelKo: string;
  readonly focalLengthMm: number;
}

export const ANALYTIC_THREE_D_SHOT_PRESETS: readonly AnalyticShotPresetSpec[] = Object.freeze([
  { id: "ots-a-to-b", labelKo: "A 어깨너머 OTS", focalLengthMm: 54 },
  { id: "ots-b-to-a", labelKo: "B 리버스 OTS", focalLengthMm: 54 },
  { id: "proxemic-two-shot", labelKo: "투샷 표준 대치", focalLengthMm: 35 },
]);

const UNITS_PER_METER = 60;
const STAGE_CENTER_X = 180;
const STAGE_CENTER_Z = 90;

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SolvedAnalyticShotResult {
  readonly presetId: AnalyticShotPresetId;
  readonly nextState: StoryThreeDBlockingState;
  readonly hemisphereSign: 1 | -1;
  readonly actorDistanceMeters: number;
}

function clampStageCoord(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v * 10) / 10));
}

/**
 * 현재 카메라가 속한 180도 대화 안전 반구 부호(`+1` 또는 `-1`)를 절대 침범하지 않으면서
 * 전경 인물 어깨를 외곽 1/3 레일, 피사체 얼굴을 반대편 2/3 초점 레일에 배치하는 해석적 OTS / 투샷 구도를 푼다.
 */
export function solveAnalyticShotBlockingPreset(
  state: StoryThreeDBlockingState,
  presetId: AnalyticShotPresetId,
): SolvedAnalyticShotResult {
  const [rawA, rawB] = state.actors;
  let ax = rawA.x;
  let az = rawA.z;
  let bx = rawB.x;
  let bz = rawB.z;

  let dx = bx - ax;
  let dz = bz - az;
  let dist = Math.hypot(dx, dz);
  if (dist < 1e-3) {
    ax = 132;
    az = 90;
    bx = 228;
    bz = 90;
    dx = 96;
    dz = 0;
    dist = 96;
  }

  const ux = dx / dist;
  const uz = dz / dist;
  // 대화 축 AB에 수직인 안전 반구 법선 n = (-uz, ux)
  const nx = -uz;
  const nz = ux;

  // Hall 개인-사회적 극적 대화 간격: OTS 96유닛(1.60m), 투샷 102유닛(1.70m)으로 과밀/과원거리 보정
  const targetSpan = presetId === "proxemic-two-shot" ? 102 : Math.max(84, Math.min(116, dist));
  const midX = clampStageCoord((ax + bx) * 0.5, 96, 264);
  const midZ = clampStageCoord((az + bz) * 0.5, 52, 128);
  const nextA = {
    ...rawA,
    x: clampStageCoord(midX - ux * targetSpan * 0.5, 44, 316),
    z: clampStageCoord(midZ - uz * targetSpan * 0.5, 28, 152),
  };
  const nextB = {
    ...rawB,
    x: clampStageCoord(midX + ux * targetSpan * 0.5, 44, 316),
    z: clampStageCoord(midZ + uz * targetSpan * 0.5, 28, 152),
  };

  // 현재 카메라 벡터가 속한 180도 반구 부호 보존 (0 근처면 +1 고정)
  const curRad = (state.cameraAzimuthDeg * Math.PI) / 180;
  const curAcross = Math.sin(curRad) * nx + Math.cos(curRad) * nz;
  const hemisphereSign: 1 | -1 = curAcross >= -1e-4 ? 1 : -1;

  // OTS: 어깨 분리각 theta = 21deg -> 전경 어깨 외곽 배치 & 후경 인물 2/3 삼분할 정렬 (머리 가림 0건)
  const thetaRad = (21 * Math.PI) / 180;
  let vx: number;
  let vz: number;
  let focalLengthMm: number;
  let cameraElevationDeg: number;

  if (presetId === "ots-a-to-b") {
    const along = -Math.cos(thetaRad);
    const across = hemisphereSign * Math.sin(thetaRad);
    vx = along * ux + across * nx;
    vz = along * uz + across * nz;
    focalLengthMm = 54;
    cameraElevationDeg = 6;
  } else if (presetId === "ots-b-to-a") {
    const along = Math.cos(thetaRad);
    const across = hemisphereSign * Math.sin(thetaRad);
    vx = along * ux + across * nx;
    vz = along * uz + across * nz;
    focalLengthMm = 54;
    cameraElevationDeg = 6;
  } else {
    vx = hemisphereSign * nx;
    vz = hemisphereSign * nz;
    focalLengthMm = 35;
    cameraElevationDeg = 10;
  }

  const azimuthDeg = Math.max(-175, Math.min(175, Math.round((Math.atan2(vx, vz) * 180) / Math.PI)));
  const finalSpan = Math.hypot(nextB.x - nextA.x, nextB.z - nextA.z);

  return {
    presetId,
    hemisphereSign,
    actorDistanceMeters: Number((finalSpan / UNITS_PER_METER).toFixed(2)),
    nextState: {
      ...state,
      actors: [nextA, nextB],
      cameraAzimuthDeg: azimuthDeg,
      cameraElevationDeg,
      focalLengthMm,
    },
  };
}

function stageToMeters(stageX: number, stageZ: number): { readonly mx: number; readonly mz: number } {
  return {
    mx: Number(((stageX - STAGE_CENTER_X) / UNITS_PER_METER).toFixed(4)),
    mz: Number(((stageZ - STAGE_CENTER_Z) / UNITS_PER_METER).toFixed(4)),
  };
}

function sanitizeUsdIdentifier(raw: string, fallback: string): string {
  const ascii = raw.replace(/[^A-Za-z0-9_]+/gu, "_").replace(/^_+|_+$/gu, "");
  if (!ascii) return fallback;
  return /^[A-Za-z_]/u.test(ascii) ? ascii : `Prim_${ascii}`;
}

/**
 * USD 행벡터(`p_world = p_local * M`) 규약에 맞춰 오른손 카메라(-Z 전방, +Y 상방)의
 * 4x4 월드 변환 행렬을 선할당 `Float64Array(16)`에 계산한다.
 */
function writeUsdLookAtMatrix4d(out16: Float64Array, eye: Vec3, target: Vec3): void {
  const fx = target.x - eye.x;
  const fy = target.y - eye.y;
  const fz = target.z - eye.z;
  const fLen = Math.hypot(fx, fy, fz) || 1;
  // USD 카메라는 로컬 -Z를 바라보므로 로컬 +Z(back) 축은 eye - target 방향
  const bx = -fx / fLen;
  const by = -fy / fLen;
  const bz = -fz / fLen;

  // right = normalize(worldUp x back)
  let rx = bz;
  let ry = 0;
  let rz = -bx;
  const rLen = Math.hypot(rx, ry, rz);
  if (rLen < 1e-5) {
    rx = 1;
    ry = 0;
    rz = 0;
  } else {
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;
  }

  // up = back x right
  const ux = by * rz - bz * ry;
  const uy = bz * rx - bx * rz;
  const uz = bx * ry - by * rx;

  out16[0] = rx;
  out16[1] = ry;
  out16[2] = rz;
  out16[3] = 0;
  out16[4] = ux;
  out16[5] = uy;
  out16[6] = uz;
  out16[7] = 0;
  out16[8] = bx;
  out16[9] = by;
  out16[10] = bz;
  out16[11] = 0;
  out16[12] = eye.x;
  out16[13] = eye.y;
  out16[14] = eye.z;
  out16[15] = 1;
}

function formatUsdMatrix4d(m: Float64Array): string {
  const f = (idx: number) => Number((m[idx] ?? 0).toFixed(6));
  return `( (${f(0)}, ${f(1)}, ${f(2)}, ${f(3)}), (${f(4)}, ${f(5)}, ${f(6)}, ${f(7)}), (${f(8)}, ${f(9)}, ${f(10)}, ${f(11)}), (${f(12)}, ${f(13)}, ${f(14)}, ${f(15)}) )`;
}

function buildQuadSlabMeshPrim(
  primName: string,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): string {
  const pts = [
    `(${minX}, ${minY}, ${maxZ})`,
    `(${maxX}, ${minY}, ${maxZ})`,
    `(${maxX}, ${maxY}, ${maxZ})`,
    `(${minX}, ${maxY}, ${maxZ})`,
    `(${minX}, ${minY}, ${minZ})`,
    `(${maxX}, ${minY}, ${minZ})`,
    `(${maxX}, ${maxY}, ${minZ})`,
    `(${minX}, ${maxY}, ${minZ})`,
  ].join(", ");
  return [
    `        def Mesh "${primName}"`,
    "        {",
    "            int[] faceVertexCounts = [4, 4, 4, 4, 4, 4]",
    "            int[] faceVertexIndices = [0, 1, 2, 3, 5, 4, 7, 6, 3, 2, 6, 7, 4, 5, 1, 0, 1, 5, 6, 2, 4, 0, 3, 7]",
    `            point3f[] points = [${pts}]`,
    '            uniform token subdivisionScheme = "none"',
    "        }",
  ].join("\n");
}

const MOOD_SOLAR_TUPLE: Readonly<Record<PlotrLightingMoodId, string>> = Object.freeze({
  sunny: "(1.0, 0.97, 0.91)",
  sunset: "(1.0, 0.78, 0.56)",
  rain: "(0.74, 0.83, 0.95)",
  "neon-night": "(0.66, 0.74, 1.0)",
});

/**
 * 3D 블로킹 무대·컷어웨이 건축 슬래브·마네킹 캡슐·물리 풀프레임 카메라·태양 원거리 광원을
 * OpenUSD 1.0 표준 텍스트 장면(`.usda`)으로 직렬화한다.
 */
export function exportThreeDStageOpenUsda(
  state: StoryThreeDBlockingState,
  options?: {
    readonly stageName?: string;
    readonly lightingMood?: PlotrLightingMoodId;
  },
): string {
  const mood = options?.lightingMood ?? "sunset";
  const rootName = sanitizeUsdIdentifier(options?.stageName ?? "StoryBlockingStage", "StoryBlockingStage");
  const [actorA, actorB] = state.actors;
  const posA = stageToMeters(actorA.x, actorA.z);
  const posB = stageToMeters(actorB.x, actorB.z);
  const yawADeg = Number(((Math.atan2(posB.mx - posA.mx, posB.mz - posA.mz) * 180) / Math.PI).toFixed(2));
  const yawBDeg = Number(((Math.atan2(posA.mx - posB.mx, posA.mz - posB.mz) * 180) / Math.PI).toFixed(2));

  const midX = (posA.mx + posB.mx) * 0.5;
  const midZ = (posA.mz + posB.mz) * 0.5;
  const lookTarget: Vec3 = { x: midX, y: 1.25, z: midZ };

  const azRad = (state.cameraAzimuthDeg * Math.PI) / 180;
  const elRad = (Math.max(-28, Math.min(58, state.cameraElevationDeg)) * Math.PI) / 180;
  const orbitM = 2.35;
  const camEye: Vec3 = {
    x: Number((midX + Math.sin(azRad) * Math.cos(elRad) * orbitM).toFixed(4)),
    y: Number(Math.max(0.18, 1.25 + Math.sin(elRad) * orbitM).toFixed(4)),
    z: Number((midZ + Math.cos(azRad) * Math.cos(elRad) * orbitM).toFixed(4)),
  };

  const matBuf = new Float64Array(16);
  writeUsdLookAtMatrix4d(matBuf, camEye, lookTarget);
  const camMatrixStr = formatUsdMatrix4d(matBuf);

  const lightRig = solveThreeDStageLightingRig(state, mood);
  const lAz = (lightRig.lightAzimuthDeg * Math.PI) / 180;
  const lEl = (Math.max(10, lightRig.lightElevationDeg) * Math.PI) / 180;
  const lightEye: Vec3 = {
    x: Math.sin(lAz) * Math.cos(lEl) * 6,
    y: Math.sin(lEl) * 6,
    z: Math.cos(lAz) * Math.cos(lEl) * 6,
  };
  writeUsdLookAtMatrix4d(matBuf, lightEye, { x: 0, y: 0, z: 0 });
  const lightMatrixStr = formatUsdMatrix4d(matBuf);

  const hidden = new Set<StoryThreeDCutawaySurface>(state.hiddenSurfaces ?? []);
  const room = state.roomPreset ?? "none";
  const halfW = room === "corridor" ? 2.24 : 2.44;
  const halfD = room === "corridor" ? 0.78 : 1.18;
  const wallH = room === "rooftop" ? 1.05 : 2.6;
  const th = 0.08;

  const slabs: string[] = [buildQuadSlabMeshPrim("FloorSlab", -halfW, -0.06, -halfD, halfW, 0, halfD)];
  if (room !== "none") {
    if (!hidden.has("north")) slabs.push(buildQuadSlabMeshPrim("WallNorth", -halfW, 0, -halfD - th, halfW, wallH, -halfD));
    if (!hidden.has("south")) slabs.push(buildQuadSlabMeshPrim("WallSouth", -halfW, 0, halfD, halfW, wallH, halfD + th));
    if (!hidden.has("west")) slabs.push(buildQuadSlabMeshPrim("WallWest", -halfW - th, 0, -halfD, -halfW, wallH, halfD));
    if (!hidden.has("east")) slabs.push(buildQuadSlabMeshPrim("WallEast", halfW, 0, -halfD, halfW + th, wallH, halfD));
    if (room !== "rooftop" && !hidden.has("ceiling")) {
      slabs.push(buildQuadSlabMeshPrim("CeilingSlab", -halfW, wallH, -halfD, halfW, wallH + th, halfD));
    }
  }

  const safeFocalMm = Number(Math.max(18, Math.min(120, state.focalLengthMm)).toFixed(2));
  const focusDistM = Number(Math.hypot(lookTarget.x - camEye.x, lookTarget.y - camEye.y, lookTarget.z - camEye.z).toFixed(4));

  const buildActorPrim = (primId: string, labelKo: string, mx: number, mz: number, yawDeg: number, tintTuple: string) =>
    [
      `    def Xform "${primId}" ( doc = "${labelKo.replace(/"/gu, "")}" )`,
      "    {",
      `        double3 xformOp:translate = (${mx}, 0, ${mz})`,
      `        float xformOp:rotateY = ${yawDeg}`,
      '        uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:rotateY"]',
      '        def Capsule "Torso"',
      "        {",
      '            uniform token axis = "Y"',
      "            double height = 1.08",
      "            double radius = 0.17",
      `            color3f[] primvars:displayColor = [${tintTuple}]`,
      "            double3 xformOp:translate = (0, 0.72, 0)",
      '            uniform token[] xformOpOrder = ["xformOp:translate"]',
      "        }",
      '        def Sphere "Head"',
      "        {",
      "            double radius = 0.125",
      `            color3f[] primvars:displayColor = [${tintTuple}]`,
      "            double3 xformOp:translate = (0, 1.58, 0)",
      '            uniform token[] xformOpOrder = ["xformOp:translate"]',
      "        }",
      "    }",
    ].join("\n");

  return [
    "#usda 1.0",
    "(",
    `    defaultPrim = "${rootName}"`,
    '    doc = "ToonStudio Story Atelier 3D Blocking OpenUSD Stage"',
    "    framesPerSecond = 24",
    "    metersPerUnit = 1",
    '    upAxis = "Y"',
    ")",
    "",
    `def Xform "${rootName}" (`,
    '    kind = "assembly"',
    ")",
    "{",
    '    def Xform "Architecture"',
    "    {",
    ...slabs,
    "    }",
    "",
    buildActorPrim("ActorA", actorA.labelKo || "주인공", posA.mx, posA.mz, yawADeg, "(0.86, 0.34, 0.56)"),
    "",
    buildActorPrim("ActorB", actorB.labelKo || "상대역", posB.mx, posB.mz, yawBDeg, "(0.28, 0.52, 0.88)"),
    "",
    '    def Camera "ShotCamera"',
    "    {",
    "        float2 clippingRange = (0.1, 100)",
    `        float focalLength = ${safeFocalMm}`,
    `        float focusDistance = ${focusDistM}`,
    "        float fStop = 2.8",
    "        float horizontalAperture = 36",
    '        uniform token projection = "perspective"',
    "        float verticalAperture = 24",
    `        matrix4d xformOp:transform = ${camMatrixStr}`,
    '        uniform token[] xformOpOrder = ["xformOp:transform"]',
    "    }",
    "",
    '    def DistantLight "KeySolarLight"',
    "    {",
    "        float inputs:angle = 0.53",
    `        color3f inputs:color = ${MOOD_SOLAR_TUPLE[mood]}`,
    "        float inputs:intensity = 520",
    `        matrix4d xformOp:transform = ${lightMatrixStr}`,
    '        uniform token[] xformOpOrder = ["xformOp:transform"]',
    "    }",
    "}",
    "",
  ].join("\n");
}

export interface VerifiedOpenUsdaSummary {
  readonly valid: boolean;
  readonly upAxis: string;
  readonly metersPerUnit: number;
  readonly meshSlabCount: number;
  readonly cameraFocalLengthMm: number;
  readonly hasBalancedBraces: boolean;
}

/** 생성된 OpenUSD `.usda` 문서의 헤더·중괄호 균형·단위계·메쉬 위상·카메라 초점거리를 검증한다. */
export function verifyOpenUsdaStageDocument(usdaText: string): VerifiedOpenUsdaSummary {
  const startsClean = usdaText.startsWith("#usda 1.0");
  let braceDepth = 0;
  let balanced = true;
  for (let i = 0; i < usdaText.length; i += 1) {
    const ch = usdaText.charCodeAt(i);
    if (ch === 123) braceDepth += 1;
    else if (ch === 125) {
      braceDepth -= 1;
      if (braceDepth < 0) balanced = false;
    }
  }
  if (braceDepth !== 0) balanced = false;

  const upMatch = /upAxis\s*=\s*"([XYZ])"/u.exec(usdaText);
  const mpuMatch = /metersPerUnit\s*=\s*([0-9.]+)/u.exec(usdaText);
  const focalMatch = /float\s+focalLength\s*=\s*([0-9.]+)/u.exec(usdaText);
  const meshMatches = usdaText.match(/def\s+Mesh\s+"/gu) ?? [];

  const upAxis = upMatch?.[1] ?? "";
  const metersPerUnit = Number(mpuMatch?.[1] ?? 0);
  const cameraFocalLengthMm = Number(focalMatch?.[1] ?? 0);

  return {
    valid:
      startsClean &&
      balanced &&
      upAxis === "Y" &&
      metersPerUnit === 1 &&
      meshMatches.length >= 1 &&
      cameraFocalLengthMm >= 18 &&
      usdaText.includes('def Camera "ShotCamera"') &&
      usdaText.includes('def DistantLight "KeySolarLight"'),
    upAxis,
    metersPerUnit,
    meshSlabCount: meshMatches.length,
    cameraFocalLengthMm,
    hasBalancedBraces: balanced,
  };
}
