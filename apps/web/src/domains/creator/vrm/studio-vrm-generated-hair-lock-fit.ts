import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import { cropPixieHairPart, FLOWING_BACK_SHELL_IDS, refineBasePartForRender, UNIT_CAP_RADIUS } from "./studio-vrm-avatar-forge-hair-layers";
import { braidedLinkSurface } from "./studio-vrm-hair-braid";
import { lowBunSurface } from "./studio-vrm-low-bun";
import { shortHairSampler } from "./studio-vrm-short-hair-fit";
import { addGeneratedPonytail } from "./studio-vrm-generated-ponytail";
import { studioVrmHairStrandSpine, type StudioVrmHairPartTransform } from "./studio-vrm-hair-rig";
import { createStudioVrmScalpLockSampler, sampleStudioVrmHairDrape, taperedHairWidth, tuckedEarCurve } from "./studio-vrm-hair-surface-fit";
import {
  applyTrs, meshClamp, meshLerp, type MeshSkinBinding, type MeshUvRect, type MeshVec3, type SurfaceBuilder,
} from "./studio-vrm-humanoid-mesh-geometry";
import type { StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

type HairSkin = (t: number) => MeshSkinBinding;
type HairPoint = (u: number, inner: boolean) => MeshVec3;
type HairRow = { readonly center: MeshVec3; readonly at: HairPoint };

export interface StudioVrmGeneratedHairFit {
  readonly spineAt: (t: number) => MeshVec3;
  readonly write: (builder: SurfaceBuilder, skin: HairSkin, uv: MeshUvRect, compact?: boolean) => void;
}

/** 바깥면과 안쪽 면을 양옆 및 양끝에서 연결해 한 장의 닫힌 가닥을 만든다. */
function closedHairSurface(rowAt: (t: number) => HairRow, sections: number): StudioVrmGeneratedHairFit {
  return {
    spineAt: (t) => rowAt(t).center,
    write(builder, skin, [u0, v0, u1, v1], compact) {
      // Keep the same continuous spine and joint weights even on the lighter export.
      const rows = compact ? 11 : 20;
      const columns = compact ? Math.min(sections, 6) : sections;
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

function drapeFit(part: AvatarForgeHairPart, head: StudioVrmRigHeadFit, scalpFit: boolean): StudioVrmGeneratedHairFit {
  const length = (0.18 - part.position[1] + Math.abs(part.scale[1])) / UNIT_CAP_RADIUS[1];
  // 저작한 볼륨은 귀 아래 길이에만 더한다. 정수리의 두피 접점은 고정한다.
  const fullness = meshClamp(Math.abs(part.scale[0]) / 0.48 - 1, -0.35, 0.65);
  const longDrape = meshClamp((length - 2.08) / 0.48, 0, 1);
  return closedHairSurface((t) => {
    const at: HairPoint = (u, inner) => {
      const [x, y, z] = sampleStudioVrmHairDrape(length, part.wave ?? 0, t, u, inner, scalpFit);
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
  part: AvatarForgeHairPart, transform: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit, scalpFit: boolean,
): StudioVrmGeneratedHairFit {
  const { translation, rotation, scale } = transform;
  const tip = applyTrs([0, -1, 0], translation, rotation, scale);
  const short = part.shortLock && shortHairSampler(part, part.shortLock, head);
  const sample = short ? (t: number) => {
    const point = short.point(t);
    return { point, normal: short.normal(point) };
  } : createStudioVrmScalpLockSampler(part, { ...head, frontSign: 1 }, translation, tip[1], scalpFit);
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
    // 새 중심선은 귀 아래 웨이브를 이미 담는다. 가닥 폭에 비례하는 잔컬만 좌우로 대칭 적용한다.
    const [x, , z] = studioVrmHairStrandSpine(part, t);
    const curlX = short ? 0 : scalpFit ? -Math.sign(part.position[0]) * meshClamp(x * 0.22, -0.22, 0.22) : x;
    const curlZ = short ? 0 : scalpFit ? meshClamp(z * 0.25, -0.12, 0.12) : z;
    const halfWidth = short?.halfWidth ?? Math.abs(scale[0]);
    const thickness = short?.thickness ?? Math.abs(scale[2]);
    const root = Math.min(t / 0.2, 1);
    const emergence = meshLerp(0.035, 1, root * root * (3 - 2 * root));
    // 히메컷의 단단한 끝과 웨이브의 좁아지는 끝을 모두 보존한다.
    const taper = part.sectionCut ? taperedHairWidth(t, part.taper, true) : part.taper <= 0.1
      ? 1 - 0.4 * t ** 8
      : Math.max(0.02, (1 - t ** 1.85) ** (0.64 + part.taper * 0.68));
    const width = emergence * taper;
    const curve = tuckedEarCurve(part, t);
    return {
      center: offset(curlX * halfWidth, curlZ * thickness),
      at(u, inner) {
        const side = u * 2 - 1;
        const ridge = 0.045 + 0.955 * Math.max(0, 1 - side * side) ** 0.72;
        const depth = width * (0.24 + 0.08 * (1 - t)) * ridge;
        return offset((curlX + side * width) * halfWidth, (curlZ + (inner ? -0.42 : 1) * depth - curve * side * side) * thickness);
      },
    };
  }, 8);
}

/** 파츠와 본의 이름·개수는 유지하고 작업실의 커트별 폭과 길이를 적용한다. */
export function shapeGeneratedLock(part: AvatarForgeHairPart, wave = 0): AvatarForgeHairPart {
  if (part.sectionCut === "low-bun") return part.role === "cap" ? refineBasePartForRender(part) : part;
  if (part.id === "wavy-back") return { ...part, wave: Math.min(1, 0.45 + 0.55 * wave) };
  if (part.id.startsWith("pixie-")) return cropPixieHairPart(part, false);
  if (part.role === "side" || part.id.startsWith("wolf-nape-")) return refineBasePartForRender(part);
  return part;
}

/** 정수리 번과 높은 매듭은 늘어지는 옆머리의 천장에 눌리지 않게 두상 표면에 얹는다. */
export function seatGeneratedHairKnot(
  part: AvatarForgeHairPart, planned: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit,
): StudioVrmHairPartTransform | undefined {
  if (!["bun", "halfup-knot", "pony-root"].includes(part.id)) return undefined;
  const [cx, cy, cz] = head.center;
  const [x, y, z] = planned.translation;
  const radius = Math.hypot((x - cx) / head.radiusX, (y - cy) / head.radiusY, (z - cz) / head.radiusZ);
  if (radius < 1e-6) return undefined;
  const gain = 1 / radius;
  return { ...planned, translation: [cx + (x - cx) * gain, cy + (y - cy) * gain, cz + (z - cz) * gain] };
}

/** 정수리 안에서 위로 자라다 끝이 숙여지는 가닥. 스프링도 같은 베지에 곡선을 지난다. */
function crownCurl(
  part: AvatarForgeHairPart, transform: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit,
): StudioVrmGeneratedHairFit {
  const [cx, cy, cz] = head.center;
  const length = meshClamp(Math.abs(part.scale[1]) / UNIT_CAP_RADIUS[1], 0.2, 0.8);
  const volume = (part.position[1] - 0.18 - 0.6 * part.scale[1]) / UNIT_CAP_RADIUS[1];
  const lift = Math.max(0, volume - 1);
  const point = (t: number): MeshVec3 => {
    const u = 1 - t;
    const cubic = (a: number, b: number, c: number, d: number) =>
      a * u ** 3 + 3 * b * u * u * t + 3 * c * u * t * t + d * t ** 3;
    return [
      cx + head.radiusX * cubic(-0.12, -0.1, 0.78 * length, 0.93 * length),
      cy + head.radiusY * (lift + cubic(0.95, 1.14 + 0.66 * length, 1.12 + 0.45 * length, 1.04 + 0.13 * length)),
      cz + head.radiusZ * cubic(-0.08, -0.06, 0.03, 0.1),
    ];
  };
  return closedHairSurface((t) => {
    const center = point(t);
    const a = point(Math.max(0, t - 0.025));
    const b = point(Math.min(1, t + 0.025));
    const across = normalize(a[1] - b[1], b[0] - a[0], 0);
    const taper = Math.max(0.025, (1 - t) ** 0.82);
    return {
      center,
      at(u, inner) {
        const side = 2 * u - 1;
        const width = side * transform.scale[0] * 0.74 * taper;
        const depth = (inner ? -0.15 : 0.26) * transform.scale[2] * (1 - 0.95 * side ** 2) * taper;
        return [center[0] + width * across[0], center[1] + width * across[1], center[2] + depth];
      },
    };
  }, 6);
}

/** 귀 뒤에서 묶이고 어깨 뒤로 흐르는 양갈래를 각각 하나의 둥근 단면으로 닫는다. */
function twinTail(
  part: AvatarForgeHairPart, transform: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit,
): StudioVrmGeneratedHairFit {
  const [cx, cy, cz] = head.center;
  const side = Math.sign(part.position[0]);
  const height = (part.position[1] - 0.18) / UNIT_CAP_RADIUS[1];
  const halfLength = Math.abs(part.scale[1]) / UNIT_CAP_RADIUS[1];
  const root = meshClamp(height + halfLength, -0.54, 0.76);
  const radius = Math.sqrt(1 - root * root);
  const spineAt = (t: number): MeshVec3 => {
    const y = meshLerp(root, height - halfLength, t);
    const lift = Math.sin(t * Math.PI);
    const descent = meshClamp((root - y) / (root + 1.22), 0, 1);
    const clear = descent ** 2 * (3 - 2 * descent);
    const wave = (part.wave ?? 0) * Math.sin(t * Math.PI * (part.waveFrequency ?? 2.4));
    const spread = meshLerp(radius * 0.89, 1.08, t) + lift * (0.26 + 0.16 * part.curl + 0.12 * wave);
    const depth = meshLerp(radius * 0.38, 1.46, clear) + 0.08 * lift;
    return [cx + side * head.radiusX * spread, cy + head.radiusY * y, cz - head.radiusZ * depth];
  };
  return {
    spineAt,
    write: (builder, skin, uv, compact) => addGeneratedPonytail(builder, { part, transform }, spineAt, skin, uv, true, compact),
  };
}

/** 캡과 매듭, 땋은 가닥을 미리보기와 같은 정점·감김·면 순서로 내보낸다. */
function sculptedShellFit(surface: () => ReturnType<typeof lowBunSurface>, transform: StudioVrmHairPartTransform): StudioVrmGeneratedHairFit {
  const { translation, rotation, scale } = transform;
  return {
    spineAt: () => translation,
    write(builder, skin, [u0, v0, u1, v1]) {
      const { positions, uvs, indices } = surface();
      const offset = builder.vertexCount;
      const binding = skin(0);
      for (let i = 0; i < positions.length; i += 3) {
        const uv = i / 3 * 2;
        builder.vertex(
          applyTrs([positions[i], positions[i + 1], positions[i + 2]], translation, rotation, scale),
          [meshLerp(u0, u1, uvs[uv]), meshLerp(v0, v1, 1 - uvs[uv + 1])], binding,
        );
      }
      for (let i = 0; i < indices.length; i += 3) {
        builder.triangle(offset + indices[i], offset + indices[i + 1], offset + indices[i + 2]);
      }
    },
  };
}

/** A tapered arc over the forehead. Its centreline is also used to place spring joints. */
function portraitFringe(
  part: AvatarForgeHairPart, transform: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit,
): StudioVrmGeneratedHairFit {
  const [cx, cy, cz] = head.center;
  const { radiusX: rx, radiusY: ry, radiusZ: rz } = head;
  const span = meshClamp(Math.abs(transform.scale[0]) / rx, 0.08, 0.46);
  const drop = (transform.translation[1] - transform.scale[1] - cy) / ry;
  const offset = (transform.translation[0] - cx) / rx;
  const side = Math.sign(offset);
  const curtain = part.id.startsWith("bang-curtain");
  const split = part.id.startsWith("bang-split");
  const outer = part.id.includes("outer") || part.id.includes("wisp");
  const blunt = part.id.startsWith("bang-blunt");
  const main = part.id === "bang-sweep-main";
  const full = part.id === "bang-center" || part.id === "bang-left" || part.id === "bang-right";
  const ends = blunt ? 0.66 : full ? 0.41 : 0.045;
  const spread = curtain ? 0.37 : split ? 0.17 : full ? 0.21 : 0;
  const curl = curtain || split ? side * (outer ? 0.056 : 0.058) : main ? 0.047 : -0.045;
  const aim = meshClamp(offset + 0.63 * transform.rotation[2] + side * spread + (main ? 0.345 : 0), -0.89, 0.89);
  const length = curtain || split ? (outer ? 0.15 : -0.01) * spread / 0.32 : 0;
  const tip = meshClamp(0.19 + drop * 0.64 - 0.034 * side - length, -0.32, 0.58);
  return closedHairSurface((t) => {
    const arc = Math.sin(Math.PI * t);
    const x = meshLerp(main ? -0.25 : 0.36 * offset, aim, t) + arc * curl;
    const width = span * (0.88 + 0.26 * arc) * (1 - t ** (main || curtain ? 1.85 : 3.5) * (1 - ends));
    const at: HairPoint = (u, inner) => {
      const edge = u * 2 - 1;
      const px = x + width * edge;
      const hem = (full || blunt ? 0.017 : 0.012) * edge ** 2 + (full ? 0.044 : 0.03) * edge * side;
      const py = meshLerp(0.865, tip, t) + hem * t;
      const surface = Math.sqrt(Math.max(0.01, 1.095 - px * px - py * py));
      const lift = (main ? 0.083 : 0.071) * arc + 0.018 * (1 - edge * edge) - (inner ? 0.048 : 0);
      return [cx + px * rx, cy + py * ry, cz + (surface + lift) * rz];
    };
    return { at, center: at(0.5, false) };
  }, 6);
}

export function fitStudioVrmGeneratedHairLock(
  part: AvatarForgeHairPart, transform: StudioVrmHairPartTransform, head: StudioVrmRigHeadFit, scalpFit = false, portrait = false,
): StudioVrmGeneratedHairFit | undefined {
  if (portrait && part.role === "bang" && !part.shortLock) return portraitFringe(part, transform, head);
  if (part.sectionCut === "low-bun" && (part.role === "cap" || part.role === "bun")) {
    return sculptedShellFit(() => lowBunSurface(part.role === "cap"), transform);
  }
  if (scalpFit && part.role === "braid") return sculptedShellFit(() => braidedLinkSurface(part, portrait), transform);
  if (part.shortLock) return strandFit(part, transform, head, scalpFit);
  if (scalpFit && part.role === "ahoge") return crownCurl(part, transform, head);
  if (scalpFit && (part.id === "twin-left" || part.id === "twin-right")) return twinTail(part, transform, head);
  if (part.role === "back" && part.primitive === "ellipsoid" && FLOWING_BACK_SHELL_IDS.has(part.id)) {
    return drapeFit(part, head, scalpFit);
  }
  const hanging = scalpFit && (part.role === "back" || part.id.startsWith("wolf-nape-")
    || (part.role === "side" && part.position[1] < 0.18));
  if (part.primitive === "tapered-capsule" && (hanging || /^(side-|wavy-(side|inner)-|halfup-side-|hime-(lock|back)-)/.test(part.id))) {
    return strandFit(part, transform, head, scalpFit);
  }
  return undefined;
}
