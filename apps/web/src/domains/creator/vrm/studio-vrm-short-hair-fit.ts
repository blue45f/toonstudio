import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import type { StudioVrmHeadFit, StudioVrmHeadVec3 } from "./studio-vrm-head-fit";
import { lowBunEarArc } from "./studio-vrm-low-bun";
import type { ShortHairLock, ShortHairStyle } from "./studio-vrm-short-hair";
import { tuckPixieNape } from "./studio-vrm-pixie-nape";

export function shortHairCapStyle(id: string): ShortHairStyle | undefined {
  if (id === "cap-comma") return "comma";
  if (id === "cap-crop") return "crop";
  if (id === "cap-quiff") return "quiff";
  return undefined;
}

const BRIM = {
  comma: { forehead: 1.165, temple: 1.69, nape: 2.316 },
  crop: { forehead: 1.07, temple: 1.495, nape: 2.03 },
  quiff: { forehead: 1.165, temple: 1.55, nape: 2.16 },
};

/** 관자놀이부터 목덜미까지 끊기지 않는 밑머리. 앞머리를 바꿔도 이마 쪽 뿌리가 잠긴다. */
export function shortHairCapAngle(style: ShortHairStyle, facing: number): number {
  const { forehead, temple, nape } = BRIM[style];
  const contour = temple + ((facing > 0 ? forehead : nape) - temple) * Math.abs(facing) ** 1.28;
  // 귀 바로 위는 드러내고, 앞뒤에 남긴 잔머리가 귀를 둥글게 감싼다.
  const sideburn = 0.115 * Math.exp(-(((facing - 0.32) / 0.21) ** 2));
  const ear = 0.06 * Math.exp(-(((facing + 0.145) / 0.21) ** 2));
  const behind = 0.055 * Math.exp(-(((facing + 0.52) / 0.18) ** 2));
  return contour + sideburn - ear + behind;
}

/** 두피를 파내지 않고, 쉼표 양쪽의 볼륨과 뒤로 쓸어 올린 전두부의 높이만 더한다. */
export function shortHairCrown(style: ShortHairStyle, x: number, y: number, z: number): number {
  const top = Math.max(0, y);
  if (style === "quiff") return top ** 2 * Math.max(0, 0.15 + 0.18 * z + 0.05 * x);
  if (style === "comma") return top * (0.088 - 0.075 * Math.exp(-(((x + 0.18) / 0.115) ** 2))) * Math.max(0, 0.8 + z);
  return 0.026 * top * (1 + Math.sin(17 * x - 2 * z)) * Math.max(0, z);
}

type ShortHairHead = Pick<StudioVrmHeadFit, "center" | "radiusX" | "radiusY" | "radiusZ">
  & Partial<Pick<StudioVrmHeadFit, "frontSign" | "eyeCenter" | "faceFront">>;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/** 편집기와 생성 VRM의 공통 경로. 가닥 폭과 길이가 달라도 뿌리는 두상 안쪽의 같은 점에 둔다. */
export function shortHairSampler(
  part: AvatarForgeHairPart, path: ShortHairLock, fit: ShortHairHead,
) {
  const { center: [cx, cy, cz], radiusX: rx, radiusY: ry, radiusZ: rz, frontSign: sign = 1 } = fit;
  const airy = part.sectionCut === "airy-fringe";
  const swept = part.sectionCut === "swept-fringe";
  const tied = part.sectionCut === "low-bun" && part.id.startsWith("temple-bridge-");
  const eye = fit.eyeCenter ? (fit.eyeCenter[1] - cy) / ry : -0.14;
  const end = path.eyeClearance === undefined ? path.end
    : Math.acos(clamp(eye + path.eyeClearance, -0.46, 0.58));
  const direction = Math.sign(path.sweep || 1);
  const wave = part.wave ?? 0;
  const thickness = part.scale[2] * rz / 0.54;
  const point = (t: number): StudioVrmHeadVec3 => {
    const arc = Math.sin(Math.PI * t);
    const progress = clamp(t * 4, 0, 1);
    const ease = progress * progress * (3 - 2 * progress);
    const angle = path.start + (end - path.start) * t;
    const azimuth = path.azimuth + (path.sweep - path.azimuth) * t
      + arc * (path.bend * (airy ? 1 + t ** 4 * 1.55 : 1) + 0.095 * part.curl * direction)
      + 0.08 * wave * Math.sin(Math.PI * 2.5 * t) * t;
    // 옆가르마에서 여러 겹이 만나는 뿌리만 안으로 들여 헤어라인의 돌기를 줄인다.
    const rootInset = swept ? 0.014 * (1 - t) ** 3 : 0;
    // 시스루는 빈틈 사이로 뿌리가 보인다. 두피와 외피 사이에서 시작해 얇게 들렸다가 이마에 닿도록 한다.
    const r = airy
      ? 1.012 + ease * (0.026 + arc * path.lift * 0.55 + 0.012 * wave * arc * Math.sin(4 * Math.PI * t))
      : 0.986 + ease * (0.061 + arc * path.lift + 0.032 * wave * arc * Math.sin(4 * Math.PI * t)) - rootInset;
    const x = Math.sin(angle) * Math.sin(azimuth) * r;
    let z = Math.sin(angle) * Math.cos(azimuth) * r;
    const y = Math.cos(angle) * r + (tied ? lowBunEarArc(z) : 0);
    if (path.eyeClearance !== undefined && fit.faceFront !== undefined) {
      // 일부 아바타는 이마가 두상 타원보다 납작하다. 끝만 이마에 가깝게 하고 뿌리 높이는 유지한다.
      const skin = (fit.faceFront - sign * cz) / rz * Math.sqrt(Math.max(0.14, 1 - x * x * 0.86));
      const settle = clamp((0.43 - y) * 2.5, 0, 1);
      z -= Math.max(0, z - skin - 0.075) * settle * settle;
      // 눈 아래까지 길게 내리면 타원 경로가 코 쪽으로 파고든다. 이마 앞면과 가닥 안쪽 사이에 여유를 둔다.
      if (path.eyeClearance < 0) {
        const overEyes = clamp((eye + 0.12 - y) / 0.12, 0, 1);
        z += Math.max(0, skin + 0.14 * thickness / rz + 0.012 - z) * overEyes ** 2;
      }
    }
    const rim = part.sectionCut === "tapered-nape" ? tuckPixieNape(y, rx, ry) : 1;
    return [cx + sign * x * rx * (0.3 + 0.7 * rim), cy + y * ry, cz + sign * z * rz * rim];
  };
  const normal = ([x, y, z]: StudioVrmHeadVec3): StudioVrmHeadVec3 =>
    [(x - cx) / (rx * rx), (y - cy) / (ry * ry), (z - cz) / (rz * rz)];
  return { point, normal, halfWidth: part.scale[0] * rx / 0.56, thickness };
}
