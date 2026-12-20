import { shortHairCapAngle } from "./studio-vrm-short-hair-fit";
import type { ShortHairStyle } from "./studio-vrm-short-hair";
import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import type { StudioVrmHeadFit, StudioVrmHeadVec3 } from "./studio-vrm-head-fit";

function lerp(a: number, b: number, t: number): number {
  return (1 - t) * a + t * b;
}

function smoothstep(x: number, start: number, end: number): number {
  if (x <= start) return 0;
  if (x >= end) return 1;
  const t = (x - start) / (end - start);
  return t * t * (3 - 2 * t);
}

export type HairCapContour = Readonly<{ airy: boolean; openNape: boolean }>;

const CAP_THETA_FRONT = Math.acos(0.14);
const CAP_THETA_SIDE = Math.PI * 0.62;
const CAP_THETA_BACK = Math.PI * 0.72;

/** 캡 메시와 모근 색·법선 보간에서 같은 방위별 극각(정수리 0)을 쓴다. */
export function hairCapAngle(facing: number, pixie: boolean | ShortHairStyle, contour?: HairCapContour): number {
  // 픽시는 눈썹과 귀 위를, 시스루는 이마 중앙만 드러낸다.
  const crop = pixie ? 0.36 - 0.13 * Math.abs(facing) : contour?.airy ? 0.226 * Math.max(0, facing) ** 2 : 0;
  const angle = typeof pixie === "string" ? shortHairCapAngle(pixie, facing) : CAP_THETA_SIDE
    + (CAP_THETA_FRONT - CAP_THETA_SIDE) * Math.pow(Math.max(0, facing), 1.15)
    + (CAP_THETA_BACK - CAP_THETA_SIDE) * Math.pow(Math.max(0, -facing), 1.2) - crop;
  if (!contour?.openNape || !pixie || pixie === "comma") return angle;
  // 뒤통수가 열린 숏컷은 얼굴 안쪽이 보이지 않게 목덜미까지 잇는다. 귀 윗선은 건드리지 않는다.
  const hem = 2.36 - 0.28 * (1 + facing);
  return lerp(angle, Math.max(angle, hem), smoothstep(-facing, 0.18, 0.77));
}

/** 조형 머리와 내보낸 VRM에서 같은 길이 지점의 갈래 폭을 맞춘다. */
export function taperedHairWidth(t: number, taper: number, keepWidth: boolean): number {
  const rootSwell = 0.88 + 0.12 * Math.sin(Math.min(1, t * 2.6) * Math.PI * 0.5);
  // 모발 다발의 중간 폭을 남겨 옆모습에서도 여러 개의 실 같은 삼각형으로 갈라지지 않게 한다.
  // 묶은 다발은 중간까지 숱을 유지하고 아래쪽에서 둥글게 모인다.
  const tip = keepWidth
    ? Math.pow(Math.max(0, 1 - t ** 3.1), 0.46 + taper * 0.36)
    : Math.pow(Math.max(0, 1 - t ** 1.85), 0.64 + taper * 0.68);
  const featherFinish = 1 - 0.24 * taper * smoothstep(t, 0.65, 1);
  return Math.max(0.012, rootSwell * tip * featherFinish);
}

/** 귀 위는 둥글게 감싸고 양 가장자리는 밑머리에 묻는다. 중심선과 끝의 모양은 유지한다. */
export function tuckedEarCurve(part: AvatarForgeHairPart, t: number): number {
  if (part.sectionCut !== "tucked-bob" || part.position[2] >= 0) return 0;
  const arch = smoothstep(t, 0.04, 0.3) * (1 - smoothstep(t, 0.65, 0.98));
  return 0.04 * arch / Math.max(0.06, part.scale[2]);
}

/** 옆머리와 등판은 길이가 달라도 같은 높이에서 굽는다. 뿌리와 귀 주변은 고정한다. */
function flowBelowEars(x: number, y: number, z: number, wave: number): StudioVrmHeadVec3 {
  const strength = Math.min(1, Math.max(0, (wave - 0.32) / 0.68)) * smoothstep(-y, 0.27, 0.97);
  if (!strength) return [x, y, z];
  const phase = (-y - 0.6) * Math.PI;
  const width = 1 + strength * (0.19 + 0.23 * Math.sin(phase));
  return [x * width, y, z - strength * (0.13 - 0.12 * Math.cos(phase))];
}

/** 어깨에 닿기 전까지 옆 갈래는 목덜미 쪽으로, 가운데 갈래는 등 쪽으로 보낸다. */
export function drapeBehindCollar([x, y, z]: StudioVrmHeadVec3, length: number): StudioVrmHeadVec3 {
  // 단발은 귀 옆을 덮어야 한다. 어깨에 닿을 만큼 긴 안쪽 면만 뒤로 넘긴다.
  const shoulder = smoothstep(-y, 0.26, 1.36) * smoothstep(length, 1.58, 2.12);
  const edge = Math.abs(x);
  // 안쪽과 바깥쪽이 뒤집히지 않게 깊이 변화율을 1 미만으로 둔다.
  const wrap = Math.min(0.79, edge * 0.87);
  return [x * (1 - shoulder * 0.12), y, z - shoulder * (0.14 + Math.max(0, z + 1.04) * wrap)];
}

/** 두상 로컬에서 귀 뒤를 돌아가는 겹모발의 표면을 구한다. */
export function sampleStudioVrmHairDrape(
  length: number, wave: number, t: number, u: number, inner: boolean, fitShoulders = true,
): StudioVrmHeadVec3 {
  const a = lerp(1.26, 2 * Math.PI - 1.26, u);
  const temple = Math.abs(2 * u - 1) ** 3;
  const flow = a + (0.045 + 0.07 * wave) * Math.sin(t * Math.PI * 1.4 + a);
  const scallop = 0.09 * Math.cos(8 * a + 0.7) + 0.04 * Math.sin(13 * a);
  const hemY = -length * (1 - 0.32 * temple) + scallop;
  const y = lerp(0.76, hemY, t);
  const skull = Math.sqrt(1 - Math.max(0, y) ** 2);
  const below = smoothstep(-y, 0, length);
  const groove = Math.cos(12 * flow) * (0.009 + 0.023 * below);
  const lowerWave = wave * below * Math.sin(2.3 * Math.PI * t + a * 1.5) * 0.06;
  const shell = skull * (0.91 + 0.11 * smoothstep(-y, -0.7, -0.05));
  const r = shell + groove + lowerWave - (inner ? 0.085 : 0);
  const x = Math.sin(flow) * r * (1 - 0.1 * below);
  const z = Math.cos(flow) * r - 0.17 * below;
  return fitShoulders ? flowBelowEars(x, y, z, wave) : [x, y, z];
}

/** 조형 미리보기와 생성 VRM에서 같은 두피 중심선과 바깥 법선을 쓴다. */
export function createStudioVrmScalpLockSampler(
  part: AvatarForgeHairPart,
  fit: Pick<StudioVrmHeadFit, "center" | "radiusX" | "radiusY" | "radiusZ" | "frontSign" | "torsoRatio" | "chestDepth">,
  position: StudioVrmHeadVec3,
  placedTipY: number,
  fitShoulders = true,
) {
  const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
  const dx = (position[0] - cx) / radiusX;
  const dz = (position[2] - cz) / radiusZ;
  const azimuth = Math.atan2(dx, dz);
  const rootHeight = (part.role === "back" ? 0.83 : 0.79) + 0.05 * Math.cos(4 * azimuth);
  // 긴 옆머리의 끝이 두 번이나 아래로 밀리지 않도록, 실제 두상 비례로 저작된 길이를 사용한다.
  const designedTipY = cy + (part.position[1] - 0.18 - Math.abs(part.scale[1])) * radiusY / 0.46;
  const tipHeight = Math.min(-0.32, (Math.max(placedTipY, designedTipY) - cy) / radiusY);
  const shoulder = smoothstep(-tipHeight, 1.18, 1.78);
  const inFront = part.role === "side" && part.position[2] > 0;
  const tucked = part.sectionCut === "tucked-bob";
  const chest = (fit.chestDepth ?? 1.11) + 0.105;
  const shoulderDepth = Math.min(0.99, chest);
  const scale = fit.torsoRatio ?? 1;
  const sweep = Math.sign(dx * frontSign || 1) * (part.role === "side" ? 0.43 : 0.22);
  return (t: number): { point: StudioVrmHeadVec3; normal: StudioVrmHeadVec3 } => {
    const h = lerp(rootHeight, tipHeight, t);
    // 적도 아래의 가닥은 두개골을 따라 안으로 파고들지 않고 귀·목을 타고 흘러내린다.
    const radial = Math.sqrt(1 - Math.max(h, 0) ** 2);
    const emerge = smoothstep(t, 0, Math.min(0.48, 0.62 / (rootHeight - tipHeight)));
    const lower = smoothstep(-h, 0.25, Math.max(1, -tipHeight));
    // 귀를 넘기는 단발은 두피 안으로 들어가지 않게 뿌리를 얕게 두고, 귀를 감싼 뒤 턱에서 안쪽으로 휜다.
    const radius = tucked ? 1.009 + emerge * (inFront ? 0.027 : 0.036) : 0.9 + emerge * 0.12;
    const ear = tucked && !inFront ? 0.042 * Math.exp(-(((h + 0.22) / 0.32) ** 2)) : 0;
    const distance = radial * radius + ear + lower * (part.role === "back" ? 0.015 : -0.11);
    const tuck = tucked && inFront ? 0.125 * smoothstep(t, 0.78, 1) : 0;
    const angle = azimuth - sweep * (1 - t) ** 2 - Math.sign(sweep) * tuck;
    const nx = Math.sin(angle);
    const nz = Math.cos(angle);
    // 어깨 맞춤을 저장하기 전의 생성 레시피는 원래의 정점과 법선을 그대로 재현한다.
    if (!fitShoulders) {
      return {
        point: [cx + radiusX * nx * distance, cy + radiusY * h, cz + radiusZ * (nz * distance - frontSign * lower * (part.role === "back" ? 0.15 : 0.06))],
        normal: [nx * radial / radiusX, Math.max(0, h) / radiusY, nz * radial / radiusZ],
      };
    }
    const [x, , z] = flowBelowEars(nx * distance, h, nz * distance * frontSign - lower * (part.role === "back" ? 0.15 : 0.06), part.wave ?? 0);
    const along = smoothstep(-h, 0.08, 1.42) * shoulder;
    const [, , collar] = drapeBehindCollar([x, h, z], -tipHeight);
    const overChest = smoothstep(-h, 1.18 * scale, 2.14 * scale);
    const front = lerp(shoulderDepth, chest, overChest);
    const tip = inFront ? lerp(z, front + z * 0.15, along) : lerp(z, collar, shoulder);
    // 얼굴 앞으로 떨어지는 가닥의 끝은 쇄골을 따라 안쪽으로 말아준다.
    const curve = inFront ? along * smoothstep(t, 0.69, 1) * (0.16 + Math.abs(part.curl) * 0.21) : 0;
    const facing = along * (inFront ? 0.76 : -0.56);
    return {
      point: [cx + radiusX * x * (1 - along * (inFront ? 0.14 : 0.1) - curve), cy + radiusY * h, cz + radiusZ * tip * frontSign],
      normal: [nx * (1 - Math.abs(facing)) * radial / radiusX, Math.max(0, h) / radiusY, (nz + facing * frontSign) * radial / radiusZ],
    };
  };
}
