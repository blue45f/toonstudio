import type { GarmentPart, WardrobeMetrics } from "./studio-vrm-wardrobe";

export type GarmentPanelDetail =
  | "shirt-placket" | "shirt-buttons" | "shirt-collar"
  | "knit-inset" | "knit-edge" | "knit-buttons" | "knit-pockets" | "knit-hem"
  | "zip-tape" | "zip-teeth" | "zip-pockets" | "folded-hood"
  | "rib-lines" | "waistband" | "fly" | "side-pockets" | "seat-inset";

type ColorRegion = NonNullable<GarmentPart["colorRegion"]>;

/** 장식도 몸판 전체의 단면·축·본을 갖는다. 단추 같은 작은 조각을 따로 스키닝하면 상체를 굽힐 때 떨어진다. */
function panel(
  shell: GarmentPart, detail: GarmentPanelDetail, colorRegion: ColorRegion, color?: string,
): GarmentPart {
  if (shell.shape.kind !== "lathe") throw new Error("의상 장식의 기준 단면을 찾지 못했습니다.");
  return { ...shell, shape: { ...shell.shape, detail }, colorRegion, color };
}

export function shirtPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell,
    panel(shell, "shirt-placket", "body"),
    panel(shell, "shirt-buttons", "trim", "#d8dce4"),
    panel(shell, "shirt-collar", "collar", "#f2ece4"),
  ];
}

export function cardiganPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell,
    panel(shell, "knit-inset", "trim", "#fff0d5"),
    panel(shell, "knit-edge", "hem", "#b37659"),
    panel(shell, "knit-pockets", "pocket"),
    panel(shell, "knit-buttons", "button", "#f8d58e"),
    panel(shell, "knit-hem", "hem"),
  ];
}

export function hoodedJacketPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell, panel(shell, "folded-hood", "hood"),
    panel(shell, "zip-tape", "hood"), panel(shell, "zip-teeth", "body", "#4e493e"),
    panel(shell, "zip-pockets", "sleeve"), panel(shell, "knit-hem", "sleeve"),
  ];
}

/** 어깨에서 목까지 한 번에 짜야 몸을 숙여도 깃 아랫단이 몸판에서 떨어지지 않는다. */
export function sweaterPanels(shell: GarmentPart, m: WardrobeMetrics): GarmentPart[] {
  if (shell.shape.kind !== "lathe") throw new Error("니트 몸판의 단면이 없습니다.");
  const { profile } = shell.shape;
  const bottom = profile[0], chest = profile.at(-2), top = profile.at(-1);
  if (!bottom || !chest || !top) throw new Error("니트의 어깨선을 찾지 못했습니다.");

  // 실측 단면에서 팔을 제외하면 목 아래부터 폭이 급격히 줄고 중심이 앞쪽으로 쏠린다.
  // 소매가 시작하는 어깨 관절까지 덮은 뒤 양쪽 쇄골을 따라 목 축으로 되돌린다.
  const w = m.shoulderW;
  const zScale = shell.squash?.[2] ?? 1;
  const shoulder = Math.max(top.radius + Math.abs(top.centerX ?? 0), w * 0.58);
  const radius = Math.max(chest.radius, shoulder, w * 0.6);
  const chestDepth = chest.radius * (chest.depth ?? 1) / radius;
  const depth = Math.min(w * 0.41, Math.max(w * 0.35, top.radius * (top.depth ?? 1) * zScale));
  const centerZ = Math.max(-w * 0.04, Math.min(w * 0.04, top.centerZ ?? 0));
  const centerY = shell.offset[0] * m.up[0] + shell.offset[1] * m.up[1] + shell.offset[2] * m.up[2];
  const neck = m.spineToNeck - centerY;
  const rise = m.spineToNeck * 0.09;
  const ring = (y: number, x: number, z: number, shift = 0) =>
    m.torso ? { y, radius: x, depth: z / (x * zScale), centerZ: shift } : { y, radius: x };
  const knit: GarmentPart = {
    ...shell,
    // 골반부터 가슴까지의 스킨 구간은 그대로 두고 나머지 깃은 가슴을 따라간다.
    skinJointRange: [bottom.y, top.y],
    shape: {
      ...shell.shape, bodyTopY: top.y,
      profile: [
        ...profile.slice(0, -2),
        m.torso ? { ...chest, radius, depth: chestDepth } : chest,
        ring(top.y, shoulder, depth, centerZ),
        ring((top.y + neck) / 2, shoulder * 0.97, depth * 0.92, centerZ * 0.6),
        ring(neck, shoulder * 0.89, depth * 0.82, centerZ * 0.3),
        ring(neck + rise * 0.16, w * 0.42, w * 0.28),
        ring(neck + rise * 0.29, w * 0.33, w * 0.268),
        ring(neck + rise * 0.4, w * 0.28, w * 0.262),
        ring(neck + rise * 0.56, w * 0.258, w * 0.255),
        ring(neck + rise, w * 0.24, w * 0.24),
      ],
    },
  };
  if (!m.torso) return [knit];
  return [
    knit,
    panel(knit, "rib-lines", "sleeve", "#f3e4cc"),
    panel(knit, "knit-hem", "sleeve"),
  ];
}

export function trouserPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell, panel(shell, "side-pockets", "pocket"), panel(shell, "seat-inset", "body"),
    panel(shell, "waistband", "belt"), panel(shell, "fly", "trim"),
  ];
}
