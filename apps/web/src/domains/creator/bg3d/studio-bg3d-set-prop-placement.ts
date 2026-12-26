import type { StudioAsset3dWebtoonPropEntry } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } from "../contracts/studio-bg3d-scene-document-constants";
import { STUDIO_BG3D_ROOM_GLASS_OVERRIDE } from "./studio-bg3d-room-openings";
import { detailStudioInteriorProp } from "./studio-bg3d-interior-props";
import { detailStudioStreetProp } from "./studio-bg3d-street-props";
import { detailStudioVehicleProp } from "./studio-bg3d-vehicle-props";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { measureBg3dPrimitivesWorldBounds } from "./studio-bg3d-background-object-cluster";
import { buildAsset3dPropDetailedPrimitives, toBgPrimitives } from "./studio-bg3d-rea-webtoon-background-engine";

type Footprint = ReturnType<typeof measureBg3dPrimitivesWorldBounds>;
type Spot = readonly [number, number];

function free(bounds: Footprint, x: number, z: number, filled: Footprint[]) {
  return !filled.some(({ min, max }) => min[1] < bounds.max[1] + 0.05 && max[1] > 0.055 &&
    max[0] + 0.06 > bounds.min[0] + x && min[0] - 0.06 < bounds.max[0] + x &&
    max[2] + 0.06 > bounds.min[2] + z && min[2] - 0.06 < bounds.max[2] + z);
}

/** 가구 묶음의 다리·등받이까지 포함해 빈 곳을 찾는다. 두 배우가 서는 가운데 통로는 남긴다. */
function findPlace(bounds: Footprint, area: {
  readonly anchorX: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}, filled: Footprint[], preferredSide: number): Spot | null {
  const { width, depth, height, anchorX } = area;
  if (bounds.max[1] > height - 0.08) return null;
  const half = bounds.size[0] / 2;
  const xAdjust = (bounds.min[0] + bounds.max[0]) / 2;
  const outer = width / 2 - 0.16 - half;
  const inner = 0.94 + half;
  const far = -depth / 2 - bounds.min[2] + 0.16;
  const near = depth / 2 - bounds.max[2] - 0.16;
  if (far > near || outer < 0) return null;

  // 중앙에서 살짝 뒤쪽부터 양옆을 번갈아 찾고, 좁은 공간에서는 뒷벽을 먼저 본다.
  const zs = [0.2, -0.36, 0.68, -0.94, 1.18, far, near];
  const xs = [Math.min(outer, Math.max(inner, width * 0.262)), outer, inner, (outer + inner) / 2];
  for (const z of zs) {
    if (z < far || z > near) continue;
    for (const side of [preferredSide, -preferredSide]) {
      for (const offset of xs) {
        if (offset < inner || offset > outer) continue;
        const x = anchorX + side * offset - xAdjust;
        if (free(bounds, x, z, filled)) return [x, z];
      }
    }
  }
  for (let z = far; z <= near + 0.0001; z += 0.22) {
    for (let dx = -outer; dx <= outer + 0.0001; dx += 0.22) {
      if (Math.abs(dx) < inner && z + bounds.max[2] > -0.85 && z + bounds.min[2] < 1.1) continue;
      const x = anchorX + dx - xAdjust;
      if (free(bounds, x, z, filled)) return [x, z];
    }
  }
  return null;
}

interface SetFloor {
  readonly anchorX: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly primitives: BgPrimitive[];
}

export function furnishStudioBg3dSet(
  area: SetFloor,
  props: readonly StudioAsset3dWebtoonPropEntry[],
  existingCount: number,
  locationId: string,
  freeNodes: number,
) {
  const { anchorX, primitives } = area;
  const corridor = locationId === "diorama_school_hallway";
  const filled = primitives.map(part => measureBg3dPrimitivesWorldBounds([part]));
  let nextFreeX = Math.max(anchorX + area.width / 2, ...filled.map(item => item.max[0])) + 0.4;
  let beside = 0;
  const origin = [0, 0] as const;
  const groups = props.map((prop, i) => {
    const prefix = `varco3d_prop_${existingCount}_${i}`;
    return { prop, prefix, compact: buildAsset3dPropDetailedPrimitives(prop, origin, prefix) };
  });
  // 사용자가 고른 모든 소품의 자리를 먼저 확보한다. 세부 장식으로 마지막 소품이 밀려나면 안 된다.
  let spare = freeNodes - primitives.length - groups.reduce((sum, item) => sum + item.compact.length, 0);
  for (const [index, { prop, prefix, compact }] of groups.entries()) {
    let detailed: Readonly<typeof compact> = compact;
    if (spare > 0) {
      const interior = detailStudioInteriorProp(prop, compact, origin, prefix);
      const street = detailStudioStreetProp(prop, interior, origin, prefix);
      detailed = detailStudioVehicleProp(prop, street, origin, prefix);
    }
    const extra = detailed.length - compact.length;
    const parts = toBgPrimitives(extra <= spare ? detailed : compact);
    if (extra <= spare) spare -= extra;
    const bounds = measureBg3dPrimitivesWorldBounds(parts);
    // 복도 양쪽 교실 출입문까지의 거리는 도형 배치 템플릿이 고정한다.
    let spot: Spot | null;
    if (corridor && prop.id === "prop_school_desk_chair") spot = [anchorX - 6.5, -0.69];
    else if (corridor && prop.id === "prop_school_steel_lockers") spot = [anchorX + 6.45, -0.84];
    else if (locationId === "diorama_school_gymnasium" && prop.id === "prop_school_steel_lockers") {
      const z = -area.depth / 2 + 0.16 - bounds.min[2];
      spot = free(bounds, anchorX, z, filled) ? [anchorX, z] : null;
    } else spot = findPlace(bounds, area, filled, index % 2 ? 1 : -1);
    if (!spot) {
      // 객차에 버스를 넣는 등의 조합은 사람 기준 크기를 보존한 채 바닥 옆에 놓는다.
      spot = [nextFreeX - bounds.min[0], 0];
      nextFreeX += bounds.size[0] + 0.35;
      beside++;
    }
    const [x, z] = spot;
    const placed = parts.map((part): BgPrimitive => ({
      ...part,
      position: [part.position[0] + x, part.position[1], part.position[2] + z],
      componentRef: { id: prop.id, name: prop.labelKo },
      ...(/-back-glass(?:-[lr])?$/u.test(part.id) ? {
        materialOverride: { ...STUDIO_BG3D_ROOM_GLASS_OVERRIDE, opacityMultiplier: 0.28 },
      } : /-lantern-(?:globe|l|r)$/u.test(part.id) ? {
        materialOverride: { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, emissiveColor: part.color, emissiveIntensity: 0.42 },
      } : {}),
    }));
    filled.push(measureBg3dPrimitivesWorldBounds(placed));
    primitives.push(...placed);
  }
  return beside;
}
