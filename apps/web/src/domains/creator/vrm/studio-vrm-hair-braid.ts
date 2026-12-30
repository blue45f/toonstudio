import { hairCapAngle } from "./studio-vrm-hair-surface-fit";

import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import type { StudioVrmHairPartTransform } from "./studio-vrm-hair-rig";
import type { MeshVec3 } from "./studio-vrm-humanoid-mesh-geometry";
import type { StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

/** 묶는 높이를 두상 표면의 호에 대응시킨다. 가장 낮은 매듭도 귀 뒤의 밑단 안에 걸린다. */
function seatTie(
  tie: AvatarForgeHairPart, head: StudioVrmRigHeadFit, shell: MeshVec3, front: 1 | -1,
): StudioVrmHairPartTransform {
  const [cx, cy, cz] = head.center;
  const [x, y, z] = tie.position;
  const dx = x / 0.56, dz = (z - 0.015) / 0.54;
  const radial = Math.hypot(dx, dz);
  const facing = dz / radial;
  const hem = hairCapAngle(facing, false) - Math.PI / 2;
  // 목덜미와 양쪽 귀 뒤의 가장 낮은 묶음 위치는 파츠 계획에서 각각 -0.44, -0.4다.
  const drop = (0.18 - y) / (0.18 + (x === 0 ? 0.44 : 0.4));
  const latitude = (hem - 0.05) * Math.min(1, Math.max(0, drop));
  const ring = Math.cos(latitude) * front;
  return {
    translation: [
      cx + shell[0] * dx / radial * ring, cy - shell[1] * Math.sin(latitude),
      cz + shell[2] * facing * ring * 1.025,
    ],
    rotation: [front, 0, 0, 0, 1, 0, 0, 0, front],
    scale: [0.93 * tie.scale[0] * head.radiusX / 0.56, 0.82 * tie.scale[1] * head.radiusY / 0.46, 0.93 * tie.scale[2] * head.radiusZ / 0.54],
  };
}

/** 양 끝을 잇는 축을 로컬 Y로 쓴다. 마디가 길어져도 앞뒤 마디가 만나는 점을 양쪽에 포함한다. */
function plaitLink(start: MeshVec3, end: MeshVec3, radius: number, front: 1 | -1): StudioVrmHairPartTransform {
  const x = start[0] - end[0], y = start[1] - end[1], z = start[2] - end[2];
  const length = Math.hypot(x, y, z);
  const plane = Math.hypot(x, y);
  const rightX = front * y / plane, rightY = -front * x / plane;
  return {
    translation: [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, (start[2] + end[2]) / 2],
    rotation: [
      rightX, x / length, rightY * z / length,
      rightY, y / length, -rightX * z / length,
      0, z / length, front * plane / length,
    ],
    scale: [radius, length * 0.7, radius * 0.88],
  };
}

/** 화면의 메시와 내보낸 VRM의 메시·스프링 모두 같은 두상 기준의 땋기 경로를 쓴다. */
export function fitStudioVrmBraidLinks(
  parts: readonly AvatarForgeHairPart[], head: StudioVrmRigHeadFit, shell: MeshVec3, front: 1 | -1,
): ReadonlyMap<string, StudioVrmHairPartTransform> {
  const transforms = new Map<string, StudioVrmHairPartTransform>();
  const ties = parts.filter(part => part.role === "bun" && /^braid(?:-left|-right)?-tie$/.test(part.id));
  for (const tie of ties) {
    const prefix = tie.id.slice(0, -3) + "seg-";
    const links = parts.filter(part => part.role === "braid" && part.id.startsWith(prefix));
    const first = links[0];
    if (!first) continue;
    const knot = seatTie(tie, head, shell, front);
    transforms.set(tie.id, knot);
    const root = knot.translation;
    const step = 2 * (tie.position[1] - first.position[1]) * head.radiusY / 0.46;
    const side = Math.sign(tie.position[0]) * front;
    if (!side) {
      // 외땋기는 목 뒤에 별도 덩어리가 생기지 않도록 밑머리를 모아 두상 안에 걸친다.
      transforms.set("braid-nape", {
        ...knot, translation: [head.center[0], head.center[1] - 0.48 * shell[1], head.center[2] - front * 0.755 * shell[2]],
        scale: [shell[0] * 0.515, shell[1] * 0.26, shell[2] * 0.146],
      });
    }
    const drape = Math.min(1, step * links.length / (1.42 * head.radiusY));
    let start = root;
    for (const [index, link] of links.entries()) {
      const t = (index + 1) / links.length;
      const width = link.scale[0] * head.radiusX / 0.56;
      const radius = width / Math.hypot(1, 0.79 * width / step);
      const fall = Math.min(1, t / 0.76);
      const end: MeshVec3 = [
        root[0] + side * drape * 0.12 * head.radiusX * Math.sin(t * Math.PI),
        root[1] - (index + 1) * step,
        root[2] - front * fall * fall * (3 - 2 * fall) * drape * head.radiusZ * (side ? 0.88 : 0.46),
      ];
      transforms.set(link.id, plaitLink(start, end, radius, front));
      start = end;
    }
  }
  return transforms;
}

/** 세 가닥이 같은 길을 120도 간격으로 지나며 위·아래로 번갈아 교차한다. */
export function braidedLinkSurface(part: AvatarForgeHairPart, compact = false) {
  const mirror = part.id.startsWith("braid-left-") ? -1 : 1;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  // Fold the two ends into adjacent links. Keep all three crossing strands on the lighter mesh.
  const rows = compact ? 6 : 10, columns = compact ? 6 : 8;
  const ends = compact ? 1 : 2;
  for (let lock = 0; lock < 3; lock++) {
    for (let row = 0; row <= rows; row++) {
      const lip = Math.min(0, row - ends) + Math.max(0, row - rows + ends);
      const t = (row - ends - lip) / (rows - 2 * ends);
      const phase = (lock + t) * Math.PI * 2 / 3;
      const x = mirror * 0.59 * Math.cos(phase);
      const z = 0.45 * Math.sin(2 * phase);
      const fold = Math.sqrt(1 - (lip / ends) ** 2);
      const girth = (1.05 - 0.1 * t) * (1 - part.taper * t ** 3);
      for (let col = 0; col <= columns; col++) {
        const u = col / columns;
        const angle = col === columns ? 0 : u * 2 * Math.PI;
        const depth = fold * (1 + 0.045 * Math.cos(4 * angle - t));
        positions.push(
          girth * (x + 0.53 * depth * Math.cos(angle)), (0.5 - t - lip * (0.2 / ends)) / 0.7,
          girth * (z + 0.58 * depth * Math.sin(angle)),
        );
        uvs.push((lock + u) / 3, row / rows);
        if (!row || !col) continue;
        const c = positions.length / 3 - 1;
        const a = c - columns - 2;
        if (row > 1) indices.push(a, a + 1, c);
        if (row < rows) indices.push(a, c, c - 1);
      }
    }
  }
  return { positions, uvs, indices };
}
