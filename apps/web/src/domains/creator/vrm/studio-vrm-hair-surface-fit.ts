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

/** 두상 로컬에서 귀 뒤를 돌아가는 겹모발의 표면을 구한다. */
export function sampleStudioVrmHairDrape(
  length: number, wave: number, t: number, u: number, inner: boolean,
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
  return [Math.sin(flow) * r * (1 - 0.1 * below), y, Math.cos(flow) * r - 0.17 * below];
}

/** 조형 미리보기와 생성 VRM에서 같은 두피 중심선과 바깥 법선을 쓴다. */
export function createStudioVrmScalpLockSampler(
  part: AvatarForgeHairPart,
  fit: Pick<StudioVrmHeadFit, "center" | "radiusX" | "radiusY" | "radiusZ" | "frontSign">,
  position: StudioVrmHeadVec3,
  placedTipY: number,
) {
  const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
  const dx = (position[0] - cx) / radiusX;
  const dz = (position[2] - cz) / radiusZ;
  const azimuth = Math.atan2(dx, dz);
  const rootHeight = (part.role === "back" ? 0.83 : 0.79) + 0.05 * Math.cos(4 * azimuth);
  // 긴 옆머리의 끝이 두 번이나 아래로 밀리지 않도록, 실제 두상 비례로 저작된 길이를 사용한다.
  const designedTipY = cy + (part.position[1] - 0.18 - Math.abs(part.scale[1])) * radiusY / 0.46;
  const tipHeight = Math.min(-0.32, (Math.max(placedTipY, designedTipY) - cy) / radiusY);
  const sweep = Math.sign(dx * frontSign || 1) * (part.role === "side" ? 0.43 : 0.22);
  return (t: number): { point: StudioVrmHeadVec3; normal: StudioVrmHeadVec3 } => {
    const h = lerp(rootHeight, tipHeight, t);
    // 적도 아래의 가닥은 두개골을 따라 안으로 파고들지 않고 귀·목을 타고 흘러내린다.
    const radial = Math.sqrt(1 - Math.max(h, 0) ** 2);
    const emerge = smoothstep(t, 0, Math.min(0.48, 0.62 / (rootHeight - tipHeight)));
    const lower = smoothstep(-h, 0.25, Math.max(1, -tipHeight));
    const distance = radial * (0.9 + emerge * 0.12) + lower * (part.role === "back" ? 0.015 : -0.11);
    const angle = azimuth - sweep * (1 - t) ** 2;
    const nx = Math.sin(angle);
    const nz = Math.cos(angle);
    return {
      point: [cx + radiusX * nx * distance, cy + radiusY * h, cz + radiusZ * (nz * distance - frontSign * lower * (part.role === "back" ? 0.15 : 0.06))],
      normal: [nx * radial / radiusX, Math.max(0, h) / radiusY, nz * radial / radiusZ],
    };
  };
}
