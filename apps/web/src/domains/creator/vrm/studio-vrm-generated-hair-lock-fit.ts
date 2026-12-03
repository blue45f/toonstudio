import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import { FLOWING_BACK_SHELL_IDS, UNIT_CAP_RADIUS } from "./studio-vrm-avatar-forge-hair-layers";
import { studioVrmHairStrandSpine, type StudioVrmHairPartTransform } from "./studio-vrm-hair-rig";
import { createStudioVrmScalpLockSampler, sampleStudioVrmHairDrape } from "./studio-vrm-hair-surface-fit";
import {
  applyTrs, meshClamp, meshLerp, type MeshSkinBinding, type MeshUvRect, type MeshVec3, type SurfaceBuilder,
} from "./studio-vrm-humanoid-mesh-geometry";
import type { StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

type HairSkin = (t: number) => MeshSkinBinding;
type HairPoint = (u: number, inner: boolean) => MeshVec3;
type HairRow = { readonly center: MeshVec3; readonly at: HairPoint };

export interface StudioVrmGeneratedHairFit {
  readonly spineAt: (t: number) => MeshVec3;
  readonly write: (builder: SurfaceBuilder, skin: HairSkin, uv: MeshUvRect) => void;
}

/** 바깥면과 안쪽 면을 양옆 및 양끝에서 연결해 한 장의 닫힌 가닥을 만든다. */
function closedHairSurface(rowAt: (t: number) => HairRow, columns: number): StudioVrmGeneratedHairFit {
  const rows = 20;
  return {
    spineAt: (t) => rowAt(t).center,
    write(builder, skin, [u0, v0, u1, v1]) {
      const grid: number[][][] = [[], []];
      for (let row = 0; row <= rows; row++) {
        const t = row / rows;
        const section = rowAt(t);
        const weights = skin(t);
        for (let layer = 0; layer < 2; layer++) {
          grid[layer].push(Array.from({ length: columns + 1 }, (_, column) => {
            const u = column / columns;
            return builder.vertex(section.at(u, layer === 1), [meshLerp(u0, u1, u), meshLerp(v0, v1, 1 - t)], weights);
          }));
        }
      }
      const [outer, inner] = grid;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < columns; c++) {
          builder.quad(outer[r][c], outer[r + 1][c], outer[r + 1][c + 1], outer[r][c + 1]);
          builder.quad(inner[r][c], inner[r][c + 1], inner[r + 1][c + 1], inner[r + 1][c]);
        }
        builder.quad(outer[r][0], inner[r][0], inner[r + 1][0], outer[r + 1][0]);
        builder.quad(outer[r][columns], outer[r + 1][columns], inner[r + 1][columns], inner[r][columns]);
      }
      for (let c = 0; c < columns; c++) {
        builder.quad(outer[0][c], outer[0][c + 1], inner[0][c + 1], inner[0][c]);
        builder.quad(outer[rows][c], inner[rows][c], inner[rows][c + 1], outer[rows][c + 1]);
      }
    },
  };
}

function drapeFit(part: AvatarForgeHairPart, head: StudioVrmRigHeadFit): StudioVrmGeneratedHairFit {
  const length = (0.18 - part.position[1] + Math.abs(part.scale[1])) / UNIT_CAP_RADIUS[1];
  // 저작한 볼륨은 귀 아래 길이에만 더한다. 정수리의 두피 접점은 고정한다.
  const fullness = meshClamp(Math.abs(part.scale[0]) / 0.48 - 1, -0.35, 0.65);
  const longDrape = meshClamp((length - 2.08) / 0.48, 0, 1);
  return closedHairSurface((t) => {
    const at: HairPoint = (u, inner) => {
      const [x, y, z] = sampleStudioVrmHairDrape(length, part.wave ?? 0, t, u, inner);
      const swell = 1 + fullness * 0.32 * t;
      // 귀 높이에서는 납작하게 퍼지고, 목 아래에서는 옷깃 뒤쪽으로 휘어 내려간다.
      const shoulderT = meshClamp((-y - 0.34) / 1.0, 0, 1);
      const shoulder = shoulderT * shoulderT * (3 - 2 * shoulderT);
      const edge = Math.abs(2 * u - 1);
      const earHeight = (y + 0.12) / 0.78;
      const ear = Math.exp(-(earHeight ** 4)) * Math.min(1, x * x);
      const angle = Math.atan2(Math.abs(x), z) + edge * (0.78 * shoulder - 0.24 * ear);
      const radius = Math.hypot(x, z);
      const side = Math.sign(x) * Math.sin(angle) * radius * (1 + 0.20 * ear);
      // 등판이 볼록해지는 견갑골 높이에서만 가닥 중앙을 옷 바깥으로 흐르게 한다.
      const backHeight = meshClamp((-y - 1.27) / 0.39, 0, 1);
      const hem = meshClamp((3.05 + y) / 0.58, 0, 1);
      // 보브의 끝은 옷깃에서 바로 접혀 같은 높이의 긴머리보다 깊이를 더 준다.
      const clearance = meshLerp(0.24, 0.118, longDrape) * backHeight * backHeight * (3 - 2 * backHeight)
        * hem * hem * (3 - 2 * hem) * (1 - 0.44 * edge * edge);
      const depth = Math.cos(angle) * radius - shoulder * (0.34 + 0.48 * edge) - clearance;
      return [head.center[0] + side * head.radiusX * swell, head.center[1] + y * head.radiusY, head.center[2] + depth * head.radiusZ * swell];
    };
    const a = at(0.5, false), b = at(0.5, true);
    return { at, center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] };
  }, 32);
}

function normalize(x: number, y: number, z: number): MeshVec3 {
  const magnitude = Math.hypot(x, y, z);
  return [x / magnitude, y / magnitude, z / magnitude];
}

function cross(a: MeshVec3, b: MeshVec3): MeshVec3 {
  return normalize(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
}

function strandFit(
  part: AvatarForgeHairPart, transform: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit,
): StudioVrmGeneratedHairFit {
  const { translation, rotation, scale } = transform;
  const tip = applyTrs([0, -1, 0], translation, rotation, scale);
  const sample = createStudioVrmScalpLockSampler(part, { ...head, frontSign: 1 }, translation, tip[1]);
  return closedHairSurface((t) => {
    const { point, normal } = sample(t);
    const a = sample(Math.max(0, t - 0.025)).point;
    const b = sample(Math.min(1, t + 0.025)).point;
    const tangent = normalize(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const across = cross(normal, tangent);
    const outward = cross(tangent, across);
    const offset = (x: number, z: number): MeshVec3 => [
      point[0] + x * across[0] + z * outward[0],
      point[1] + x * across[1] + z * outward[1],
      point[2] + x * across[2] + z * outward[2],
    ];
    const [curlX, , curlZ] = studioVrmHairStrandSpine(part, t);
    const halfWidth = Math.abs(scale[0]);
    const thickness = Math.abs(scale[2]);
    const root = Math.min(t / 0.2, 1);
    const emergence = meshLerp(0.035, 1, root * root * (3 - 2 * root));
    // 히메컷의 단단한 끝과 웨이브의 좁아지는 끝을 모두 보존한다.
    const taper = part.taper <= 0.1
      ? 1 - 0.4 * t ** 8
      : Math.max(0.02, (1 - t ** 1.85) ** (0.64 + part.taper * 0.68));
    const width = emergence * taper;
    return {
      center: offset(curlX * halfWidth, curlZ * thickness),
      at(u, inner) {
        const side = u * 2 - 1;
        const ridge = 0.045 + 0.955 * Math.max(0, 1 - side * side) ** 0.72;
        const depth = width * (0.24 + 0.08 * (1 - t)) * ridge;
        return offset((curlX + side * width) * halfWidth, (curlZ + (inner ? -0.42 : 1) * depth) * thickness);
      },
    };
  }, 8);
}

export function fitStudioVrmGeneratedHairLock(
  part: AvatarForgeHairPart, transform: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit,
): StudioVrmGeneratedHairFit | undefined {
  if (part.role === "back" && part.primitive === "ellipsoid" && FLOWING_BACK_SHELL_IDS.has(part.id)) {
    return drapeFit(part, head);
  }
  if (part.primitive === "tapered-capsule" && /^(side-|wavy-(side|inner)-|halfup-side-|hime-(lock|back)-)/.test(part.id)) {
    return strandFit(part, transform, head);
  }
  return undefined;
}
