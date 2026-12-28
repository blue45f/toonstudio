import type { GarmentPart, WardrobeMetrics } from "./studio-vrm-wardrobe";

export type GarmentPanelDetail =
  | "crew-binding" | "v-binding" | "tank-body" | "armhole-inset" | "scoop-binding" | "shoulder-straps" | "breast-pocket"
  | "sailor-collar" | "sailor-piping" | "ribbon" | "dress-collar" | "dress-sash"
  | "shirt-placket" | "shirt-buttons" | "shirt-collar"
  | "knit-body" | "knit-piping" | "knit-inset" | "knit-edge" | "knit-buttons" | "knit-pockets" | "knit-hem"
  | "lapel-opening" | "medical-lapels" | "notched-lapels" | "welt-pockets" | "pen-clips"
  | "double-buttons" | "medical-buttons" | "waist-belt" | "belt-clasp"
  | "capelet" | "robe-braid" | "brooch" | "brooch-stone" | "robe-hem" | "breastplate" | "armor-trim"
  | "zip-tape" | "zip-teeth" | "zip-pockets" | "folded-hood"
  | "rib-lines" | "waistband" | "fly" | "side-pockets" | "seat-inset";

/** 가디건의 열린 앞판과 민소매의 진동은 몸판 자체다. 단면을 공유하는 장식은 재지 않는다. */
export function measuredTorsoPanel({ shape, bone, skinMode }: GarmentPart) {
  if (shape.kind !== "lathe") return null;
  if (shape.detail && shape.detail !== "tank-body" && shape.detail !== "knit-body") return null;
  if (bone === "spine" && shape.profile.some((ring) => ring.depth !== undefined)) return shape;
  return bone === "hips" && skinMode === "lower-body-drape" ? shape : null;
}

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

/** 반팔의 주머니와 목둘레를 몸통과 같은 곡면에 재단해 가슴이나 겉옷 밖으로 튀어나가지 않게 한다. */
export function everydayPanels(itemId: string, shell: GarmentPart): GarmentPart[] {
  switch (itemId) {
    case "tshirt":
      return [shell, panel(shell, "crew-binding", "collar"), panel(shell, "breast-pocket", "pocket"),
        panel(shell, "knit-hem", "hem")];
    case "scrubs":
      return [shell, panel(shell, "v-binding", "trim", "#a1dad3"), panel(shell, "breast-pocket", "pocket"),
        panel(shell, "knit-pockets", "pocket"), panel(shell, "knit-hem", "hem")];
    case "sailor":
      return [shell, panel(shell, "sailor-collar", "collar", "#253761"),
        panel(shell, "sailor-piping", "collar", "#f1edf0"), panel(shell, "ribbon", "bow", "#b52846")];
    case "dress":
      return [shell, panel(shell, "dress-collar", "collar", "#fff0e0"),
        panel(shell, "dress-sash", "belt", "#9a5960")];
    case "tank":
      return [panel(shell, "tank-body", "body"), panel(shell, "armhole-inset", "body", "#364660"),
        panel(shell, "scoop-binding", "collar", "#f4f1e9"), panel(shell, "shoulder-straps", "strap", "#f4f1e9"),
        panel(shell, "knit-hem", "hem")];
    default:
      return [shell];
  }
}

/** 덮인 장식은 겉감 위로 비치지 않게 재단에서 빼고 열린 곳에서는 안옷 자체를 보여 준다. */
export function coveredShirtPanels(parts: GarmentPart[], outer?: string) {
  if (!outer) return parts;
  const open = ["cardigan", "blazer", "coat", "labcoat"].includes(outer);
  return parts.filter(({ shape }) => {
    if (shape.kind !== "lathe" || !shape.detail) return true;
    if (shape.detail === "tank-body" || shape.detail === "armhole-inset") return true;
    if (!open) return false;
    return !["breast-pocket", "knit-hem", "knit-pockets", "dress-sash"].includes(shape.detail);
  });
}

type MeasuredSection = { y: number; radius: number; depth: number };

/** 몸판과 소매산이 함께 감싸는 겨드랑이에서만 옆 여유를 나눈다. */
export function joinSleeveCap(
  ring: Pick<MeasuredSection, "radius" | "depth">,
  outerWidth: number, height: number, shoulder: number, clearance: number, knit: boolean,
) {
  const inset = Math.min(1, (height - 0.44) / 0.15, Math.max(0, (0.86 - height) / 0.13));
  // 단독 니트는 진동이 가장 넓은 곳에서 옆 여유의 절반가량을 소매가 담당한다.
  // 겹옷과 재킷에는 안쪽 옷의 공간을 더 남긴다. 앞뒤 깊이는 어느 쪽도 줄이지 않는다.
  const width = Math.max(outerWidth + clearance * (knit ? 0.56 : 0.87), shoulder * 0.56 + clearance);
  const radius = ring.radius - inset * Math.max(0, ring.radius - width);
  ring.depth *= ring.radius / radius;
  ring.radius = radius;
}

/** 팔을 뺀 몸통의 진동 단면은 가슴 한 줄에서 가장 넓고 그 위아래에서 바로 꺾인다.
 * 니트의 옆선을 겨드랑이에서 소매산까지 이어 주되, 앞뒤 두께와 원래 여유분은 지킨다. */
export function drapeKnitArmhole(
  profile: MeasuredSection[], hips: number, shoulderWidth: number,
) {
  // 긴 가디건과 짧은 니트가 같은 위치에서 소매와 만나도록 옷길이 대신 엉덩이 관절을 기준으로 한다.
  const height = (profile.at(-1)?.y ?? hips) - hips;
  if (height <= 0) return;
  const chest = profile.reduce((width, ring) => ring.y > hips + height * 0.54 ? Math.max(width, ring.radius) : width, 0);
  const sleeve = Math.min(shoulderWidth * 0.92, chest);
  for (const ring of profile) {
    const t = (ring.y - hips) / height;
    if (t < 0.44) continue;
    const rise = 0.86 + (t - 0.42) * 0.74;
    // 소매가 감싸는 위팔 쪽은 겨드랑이 폭을 그대로 늘리지 않고 쇄골 쪽으로 조금씩 더 좁힌다.
    const taper = 1 - (t - 0.675) * 0.56 - 1.62 * Math.max(0, t - 0.74) ** 2;
    const radius = sleeve * Math.min(0.98, rise, taper);
    if (ring.radius >= radius) continue;
    ring.depth *= ring.radius / radius;
    ring.radius = radius;
  }
}

export function cardiganPanels(shell: GarmentPart, layered = false): GarmentPart[] {
  return [
    layered ? panel(shell, "knit-body", "body") : shell,
    layered ? panel(shell, "knit-piping", "trim", "#f9dec1") : panel(shell, "knit-inset", "trim", "#fff0d5"),
    panel(shell, "knit-edge", "hem", "#b37659"),
    panel(shell, "knit-pockets", "pocket"),
    panel(shell, "knit-buttons", "button", "#f8d58e"),
    panel(shell, "knit-hem", "hem"),
  ];
}

/** 긴 겉옷은 가슴의 여밈과 골반 아래 자락을 따로 재단해 상체를 굽혀도 단추가 떠 있지 않게 한다. */
export function tailoredOuterPanels(
  id: "coat" | "robe" | "labcoat" | "armor", shell: GarmentPart, skirt: GarmentPart | null, layered: boolean,
): GarmentPart[] {
  const brass = (detail: GarmentPanelDetail, region: ColorRegion, color = "#d9ad62") =>
    ({ ...panel(shell, detail, region, color), roughness: 0.42, metalness: 0.4 });
  if (id === "armor") return [
    shell, panel(shell, "breastplate", "body"), brass("armor-trim", "shoulder"),
    { ...panel(shell, "waist-belt", "belt", "#46382f"), roughness: 0.84, metalness: 0.12 },
    brass("belt-clasp", "belt"),
  ];
  if (!skirt) throw new Error("긴 겉옷의 아래 자락이 없습니다.");
  if (id === "robe") return [
    shell, skirt, panel(shell, "folded-hood", "hood"), panel(shell, "capelet", "hood", "#54406e"),
    panel(shell, "robe-braid", "hood", "#e4c484"), brass("brooch", "hood"),
    panel(shell, "brooch-stone", "hood", "#289585"), panel(skirt, "robe-hem", "hood", "#d9b574"),
  ];
  const body = layered ? panel(shell, "lapel-opening", "body") : shell;
  if (id === "labcoat") return [
    body, skirt, panel(shell, "medical-lapels", "collar", "#dfe8f5"),
    panel(shell, "knit-pockets", "pocket"), panel(shell, "breast-pocket", "pocket"),
    panel(shell, "pen-clips", "collar", "#37617c"), panel(shell, "medical-buttons", "collar", "#a2b3c4"),
  ];
  return [body, skirt, panel(shell, "notched-lapels", "collar", "#5b3c35"),
    panel(shell, "welt-pockets", "body"), brass("double-buttons", "collar"),
    panel(shell, "waist-belt", "collar", "#52382e"), brass("belt-clasp", "collar"),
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
export function sweaterPanels(shell: GarmentPart, m: WardrobeMetrics, layered: boolean): GarmentPart[] {
  if (shell.shape.kind !== "lathe") throw new Error("니트 몸판의 단면이 없습니다.");
  const { profile } = shell.shape;
  const bottom = profile[0], chest = profile.at(-2), top = profile.at(-1);
  if (!bottom || !chest || !top) throw new Error("니트의 어깨선을 찾지 못했습니다.");

  // 실측 단면에서 팔을 제외하면 목 아래부터 폭이 급격히 줄고 중심이 앞쪽으로 쏠린다.
  // 소매가 시작하는 어깨 관절까지 덮은 뒤 양쪽 쇄골을 따라 목 축으로 되돌린다.
  const w = m.shoulderW;
  const zScale = shell.squash?.[2] ?? 1;
  const shoulder = Math.max(top.radius + Math.abs(top.centerX ?? 0), w * 0.613);
  const rounded = !layered && m.torso?.rings.some(section => section.outerEllipse);
  const radius = Math.max(chest.radius, shoulder, w * (rounded ? 0.664 : 0.716));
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
      ...shell.shape, bodyTopY: top.y, ...(rounded ? { shoulderSpan: w } : {}),
      profile: [
        ...profile.slice(0, -2),
        m.torso ? { ...chest, radius, depth: chestDepth } : chest,
        ...(rounded && radius > shoulder ? [1 / 3, 2 / 3].map(t => {
          const width = radius + (shoulder - radius) * t * (0.42 + 0.58 * t);
          return ring(
            chest.y + (top.y - chest.y) * t, width,
            radius * chestDepth * zScale * (1 - t) + depth * t,
            (chest.centerZ ?? 0) * (1 - t) + centerZ * t,
          );
        }) : []),
        ring(top.y, shoulder, depth, centerZ),
        ...(rounded ? [
          ring(top.y * 0.75 + neck * 0.25, shoulder * 0.983, depth * 0.96, centerZ * 0.8),
          ring((top.y + neck) / 2, shoulder * 0.956, depth * 0.92, centerZ * 0.6),
          ring(top.y * 0.25 + neck * 0.75, shoulder * 0.912, depth * 0.875, centerZ * 0.45),
          ring(neck, shoulder * 0.846, depth * 0.82, centerZ * 0.3),
        ] : [
          ring((top.y + neck) / 2, shoulder * 0.97, depth * 0.92, centerZ * 0.6),
          ring(neck, shoulder * 0.946, depth * 0.82, centerZ * 0.3),
        ]),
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
