import type { AvatarForgeHairParams, AvatarForgeHairPart } from "./studio-vrm-avatar-forge";

const TAU = Math.PI * 2;
const ramp = (v: number) => {
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
};

/** 귀 위를 내보이고 관자에서 목덜미로 이어지는 곡선. 모근 보간에도 같은 경계를 쓴다. */
export function lowBunCapAngle(facing: number): number {
  const temple = Math.exp(-(((facing - 0.36) / 0.14) ** 2));
  const ear = Math.exp(-(((facing + 0.27) / 0.23) ** 2));
  const part = Math.exp(-(((facing - 1) / 0.035) ** 2));
  return 1.82 - 0.51 * ramp((facing - 0.12) / 0.78) + 0.68 * ramp((-facing - 0.06) / 0.8)
    + 0.11 * temple - 0.34 * ear - 0.13 * part;
}

/** 귀 앞의 잔가닥 쪽으로 느슨하게 내렸다가 귓바퀴 위에서 매듭 쪽으로 감아 올린다. */
export function lowBunEarArc(z: number) {
  const temple = Math.exp(-(((z - 0.13) / 0.18) ** 2));
  const rim = Math.exp(-(((z + 0.29) / 0.18) ** 2));
  return -0.205 * temple + 0.075 * rim;
}

/** 정수리에서 목덜미로 모이는 밑머리와, 끝을 안쪽으로 말아 넣은 매듭에 공통 격자를 쓴다. */
export function lowBunSurface(cap: boolean, columns = 48, rows = 18) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const v = row / rows;
    for (let col = 0; col <= columns; col++) {
      const u = col / columns;
      const a = TAU * u;
      const facing = Math.cos(a);
      const b = v * (cap ? lowBunCapAngle(facing) : Math.PI);
      const r = Math.sin(b), h = Math.cos(b);
      if (cap) {
        const x = Math.sin(a) * r, z = facing * r;
        const gather = ramp((-z - 0.15) / 0.65) * ramp((0.46 - h) / 0.9);
        const fold = Math.cos(10 * a + 0.75 * v) * 0.012 + 0.008 * Math.sin(6 * a - 1.4 * v);
        const swell = 1 + r * fold + 0.018 * h ** 2;
        positions.push(x * (swell - 0.08 * gather), h * swell + 0.025 * gather, z * swell - 0.18 * gather);
      } else {
        // 구의 극을 뒤쪽으로 돌리고 가운데를 누른다. 세 갈래를 엇갈려 꼰 굴곡이 중앙으로 수렴한다.
        const turn = a + h * 1.7;
        const twist = Math.sin(3 * a + 0.5) * 0.043 + Math.cos(5 * a + 0.9) * 0.025;
        const radius = r * (1 + r * twist);
        const tuck = 0.29 * Math.exp(-9 * r * r);
        positions.push(Math.sin(turn) * radius, Math.cos(turn) * radius + 0.07 * Math.sin(turn) * r,
          -h * (1.06 - tuck + 1.8 * twist * r) + 0.08 * Math.cos(turn) * r - 0.10);
      }
      uvs.push(u, v);
      if (!row || !col) continue;
      const d = row * (columns + 1) + col;
      const b0 = d - columns - 2;
      if (row > 1) indices.push(b0 + 1, b0, d);
      if (cap || row < rows) indices.push(b0, d - 1, d);
    }
  }
  return { positions, uvs, indices };
}

function locks(part: AvatarForgeHairPart, hair: AvatarForgeHairParams): AvatarForgeHairPart[] {
  const side = Math.sign(part.position[0]);
  const handed = side > 0 ? "right" : "left";
  const lock = (id: string, from: number, to: number, start: number, end: number,
    bend: number, lift: number, width: number, depth: number, taper: number): AvatarForgeHairPart => ({
    ...part, id, sectionCut: "low-bun", taper,
    scale: [width * hair.strandWidth, part.scale[1], depth * hair.strandWidth],
    shortLock: { azimuth: from * side, sweep: to * side, start, end, bend: bend * side, lift },
  });
  if (part.role === "side") {
    // 정수리 쪽과 귀 쪽의 갈래를 다른 높이에서 매듭 안으로 보낸다. 짧은 한 가닥은 볼 앞에 남긴다.
    if (!part.id.startsWith("short-")) return [];
    return [
      lock(part.id, 0.81, 2.96, 0.88, 2.09, 0.064, 0.028, 0.13, 0.065, 0.23),
      lock("temple-bridge-" + handed, 1.01, 2.9, 1.22, 2.24, 0.014, 0.055, 0.101, 0.06, 0.38),
      lock("cheek-wisp-" + handed, 0.74, 1.13, 0.87, 2.22 + side * 0.05, 0.19, 0.06, 0.054, 0.035, 0.66),
    ];
  }
  const length = (hair.fringe - 0.55) * 0.52;
  if (part.id === "bang-split-" + handed) {
    return [lock(part.id, 0.025, 0.77, 0.39, 1.54 + length, -0.19, 0.055, 0.143, 0.06, 0.34)];
  }
  if (part.id === "bang-split-outer-" + handed) {
    return [
      lock(part.id, 0.32, 1.31, 0.42, 1.83 + length, -0.046, 0.068, 0.15, 0.07, 0.43),
      lock("bang-feather-outer-" + handed, 0.17, 1.04, 0.7, 1.73 + length, -0.06, 0.072, 0.04, 0.031, 0.67),
    ];
  }
  return [];
}

/** 조형용 보조 가닥과 생성 VRM에 같은 묶음과 잔가닥을 넣는다. 선택한 다른 앞·옆 커트는 보존한다. */
export function gatherLowBun(parts: AvatarForgeHairPart[], hair: AvatarForgeHairParams): AvatarForgeHairPart[] {
  return parts.flatMap((part): AvatarForgeHairPart[] => {
    if (part.role === "bun" && part.id === "bun") {
      // 매듭이 커지는 만큼 중심을 위로 옮겨, 가장 낮게 묶어도 끝이 목과 옷깃을 뚫지 않게 한다.
      const height = part.scale[1] * 0.68;
      const drop = 0.49 + (0.78 - hair.tailHeight) * 0.14 - Math.max(0, height / 0.46 - 0.4);
      return [{
        ...part, sectionCut: "low-bun",
        position: [0, 0.18 - 0.46 * drop, 0.015 - 0.54 * Math.sqrt(1 - drop * drop)],
        scale: [part.scale[0] * 1.19, height, part.scale[2] * 1.06],
      }];
    }
    // 다른 커트에 뒷머리만 조합한 경우에는 원래 두피·가르마·귀 주변을 그대로 둔다.
    if (hair.style !== "bun") return [part];
    if (part.role === "cap") return [{ ...part, sectionCut: "low-bun" }];
    if ((part.role === "side" && hair.sidePart === "side-tucked")
      || (part.role === "bang" && hair.frontPart === "front-center-part")) return locks(part, hair);
    return [part];
  });
}
