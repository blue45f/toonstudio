import { potteryWheel, stagePotteryWheel } from "./studio-bg3d-pottery-wheel";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { isStageHandProp } from "./studio-stage-grip-shapes";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { TABLE_PROP_MODELS } from "./studio-stage-table-props";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const props = new Map(STUDIO_STAGE_VERIFIED_PROP_PACK.map(entry => [entry.id, entry]));

export function isStageWearableProp(id: string): boolean {
  const slot = props.get(id)?.socketBinding?.slot;
  return isStageHandProp(id) || (!!slot && slot !== "deskSurface" && slot !== "floorSnap");
}

type Dimensions = readonly [width: number, height: number, depth: number];
export type TabletopObstacle = readonly [left: number, right: number, back: number, front: number];

// 원본의 앞뒤 방향을 유지한 실측 외곽(m). 노트북은 높이 22cm로 열었을 때의 크기다.
const items = {
  ...TABLE_PROP_MODELS,
  // 쟁반과 화분 밖으로 나온 주전자와 잎까지 포함한다. 높이는 검색 목록의 실측값을 쓴다.
  "original-3d-tea-set": { footprint: [0.37, 0.22] },
  "original-3d-bonsai-tree": { footprint: [0.236, 0.12001] },
  "pottery-wheel": { size: potteryWheel.bounds, ko: stagePotteryWheel.labelKo, en: stagePotteryWheel.labelEn },
  "iced-coffee-cup": { size: [0.099, 0.2, 0.099], ko: "아이스 커피", en: "Iced coffee" },
  "smartphone-tripod": { size: [0.197, 0.29, 0.157], ko: "미니 삼각대", en: "Phone tripod" },
  "fantasy-lantern": { size: [0.178, 0.36, 0.179], ko: "황동 랜턴", en: "Brass lantern" },
  "open-laptop": { size: [0.326, 0.22, 0.3], ko: "노트북", en: "Laptop" },
  "atelier-desk-lamp": { size: [0.15, 0.35, 0.451], ko: "탁상 조명", en: "Desk lamp" },
  "convenience-bento-tray": { size: [0.276, 0.119, 0.28], ko: "편의점 도시락", en: "Lunch box" },
  "fantasy-grimoire": { size: [0.306, 0.079, 0.3], ko: "붉은 마도서", en: "Spellbook" },
} as const;

export interface StageTabletop {
  readonly size: Dimensions;
  readonly top: number;
  readonly center: readonly [x: number, z: number];
  readonly outline: number | readonly [halfWidth: number, halfDepth: number];
  readonly fixed: readonly TabletopObstacle[];
  readonly choices: readonly (keyof typeof items)[];
}

// 상판 중심은 GLB 경계의 수평 중심과 다르다. 찻잔·케이크·책·의자도 같은 메시라 따로 반영한다.
const tea: StageTabletop = {
  size: [0.699, 0.79, 0.698], top: 0.706, center: [0, 0], outline: 0.33,
  fixed: [[-0.284, -0.128, -0.067, 0.084], [0.128, 0.284, -0.067, 0.084], [-0.091, 0.093, -0.09, 0.119]],
  choices: ["cafe-handled-cup", "eclipse-key", "clay-flower-vase", "iced-coffee-cup", "smartphone-tripod", "fantasy-lantern"],
};
const study: StageTabletop = {
  size: [1.125, 0.75, 0.659], top: 0.75, center: [0, 0], outline: [0.52, 0.31], fixed: [],
  choices: ["pottery-wheel", "eclipse-key", "cafe-handled-cup", "album-camera", "clay-flower-vase", "ceramic-courier", "open-laptop", "iced-coffee-cup", "atelier-desk-lamp", "fantasy-lantern", "fantasy-grimoire", "smartphone-tripod"],
};
const surfaces = new Map<string, StageTabletop>();
const deskChoices = [
  "original-3d-tea-set", "original-3d-bonsai-tree", "open-laptop", "iced-coffee-cup",
  "smartphone-tripod", "album-camera", "cafe-handled-cup", "convenience-bento-tray",
] as const;

function registerCatalogDesk(id: string, dimensions: Pick<StageTabletop, "size" | "top" | "outline" | "fixed">) {
  const desk = findStageCatalogProp(id);
  if (desk) surfaces.set("sha256:" + desk.sha256, { ...dimensions, center: [0, 0], choices: deskChoices });
}

// 수납 선반과 가방 고리는 상판 아래에 있다. 둥글게 깎은 테두리는 받침에서 뺀다.
registerCatalogDesk("original-3d-school-desk", {
  size: [1.1, 0.76, 0.65], top: 0.76, outline: [0.528, 0.303], fixed: [],
});
// 표준 책상의 최고점은 전선 홀의 테두리다. 판면 높이와 피해야 하는 테두리 위치를 따로 잰다.
registerCatalogDesk("original-3d-desk", {
  size: [1.2, 0.753608, 0.6], top: 0.748, outline: [0.582, 0.282], fixed: [[0.38, 0.46, -0.25, -0.17]],
});
registerCatalogDesk("refined-v8-desk", {
  size: [1.2, 0.753608, 0.6], top: 0.748916, outline: [0.588, 0.288], fixed: [[0.411, 0.475, -0.242, -0.181]],
});
for (const tier of ["desktop", "mobile"] as const) {
  surfaces.set("sha256:" + webtoonStageModel("linden-tea", tier).sha256, tea);
}
for (const entry of [...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE]) {
  if (entry.fileName.startsWith("study-desk-")) surfaces.set(entry.sha256, study);
}
function registerSurface(id: string, surface: StageTabletop) {
  const prop = props.get("meshy-prop-" + id);
  if (prop) surfaces.set("sha256:" + prop.sha256, surface);
}
registerSurface("korean-school-desk", {
  size: [0.997, 0.75, 0.574], top: 0.6864, center: [-0.033, 0], outline: [0.425, 0.245],
  fixed: [[-0.411, -0.109, -0.134, 0.152], [0.081, 0.282, -0.192, 0.075]],
  choices: ["iced-coffee-cup", "smartphone-tripod"],
});
registerSurface("cafe-bistro-table", {
  size: [0.76, 0.847, 0.76], top: 0.74, center: [0, 0], outline: 0.36,
  fixed: [[-0.16, 0.16, -0.16, 0.16]],
  choices: ["cafe-handled-cup", "album-camera", "iced-coffee-cup", "smartphone-tripod"],
});
registerSurface("korean-pocha-table", {
  size: [1.107, 0.72, 0.972], top: 0.72, center: [0.001, 0.053], outline: 0.33, fixed: [],
  choices: ["convenience-bento-tray", "iced-coffee-cup", "open-laptop", "fantasy-lantern", "cafe-handled-cup"],
});

registerSurface("convenience-counter", {
  size: [1.906, 1.32, 0.847], top: 0.8112, center: [0, 0.015], outline: [0.75, 0.195], fixed: [],
  choices: ["convenience-bento-tray", "iced-coffee-cup", "open-laptop", "smartphone-tripod", "eclipse-key", "album-camera"],
});

/** 이름을 바꾼 파일도 원본 해시가 맞을 때만 실측값을 사용한다. */
export function stageTabletop(hash: string) {
  return surfaces.get(hash);
}

type TabletopChoice = { entry: StudioStageActorCatalogEntry; size: Dimensions; ko: string; en: string };

export function tabletopChoices(surface: StageTabletop) {
  return surface.choices.flatMap<TabletopChoice>(id => {
    const item = items[id];
    if ("footprint" in item) {
      const entry = findStageCatalogProp(id);
      if (!entry?.besideCast || entry.mount !== "free" || !canSelectStudioStageCatalogEntry(entry)) return [];
      const [width, depth] = item.footprint;
      return [{ entry, size: [width, entry.besideCast.heightMeters, depth], ko: entry.labelKo, en: entry.labelEn }];
    }
    const entry = "asset" in item ? item.entry : id === stagePotteryWheel.id ? stagePotteryWheel : props.get("meshy-prop-" + id);
    if (!entry || !canSelectStudioStageCatalogEntry(entry)) return [];
    const dimensions = "asset" in item ? { size: item.asset.bounds, ko: entry.labelKo, en: entry.labelEn } : item;
    return [{ entry, ...dimensions }];
  });
}

/** 상판 가운데와 장애물 모서리 옆을 후보로 삼고, 소품 네 귀가 모두 올라가는 가장 가까운 빈칸을 찾는다. */
export function findTabletopSpot(surface: StageTabletop, width: number, depth: number, occupied: readonly TabletopObstacle[],
  separation?: (x: number, z: number) => number) {
  const { center: [cx, cz], outline } = surface;
  const halfWidth = width / 2 + 0.005;
  const halfDepth = depth / 2 + 0.005;
  const xRange = (typeof outline === "number" ? outline : outline[0]) - halfWidth;
  const zRange = (typeof outline === "number" ? outline : outline[1]) - halfDepth;
  const fits = (dx: number, dz: number) => dx <= xRange && dz <= zRange
    && (typeof outline !== "number" || Math.hypot(dx + halfWidth, dz + halfDepth) <= outline);
  const blocks = [...surface.fixed, ...occupied]
    .map(([x0, x1, z0, z1]) => [x0 - halfWidth, x1 + halfWidth, z0 - halfDepth, z1 + halfDepth] as const)
    .filter(([x0, x1, z0, z1]) => x1 > cx - xRange && x0 < cx + xRange && z1 > cz - zRange && z0 < cz + zRange)
    .sort((a, b) => a[2] - b[2]);
  let best: { x: number; z: number; distance: number } | null = null;
  const xs = new Set([cx, ...blocks.flatMap(([left, right]) => [left, right])]);
  for (const x of xs) {
    const dx = Math.abs(x - cx);
    if (dx > xRange || best && dx * dx >= best.distance) continue;
    // 같은 열에 겹쳐 있는 장애물이 많아도 앞·뒤에서 한 번씩만 훑는다.
    let front = cz, back = cz;
    for (const [x0, x1, z0, z1] of blocks) {
      if (x > x0 && x < x1 && front > z0 && front < z1) front = z1;
    }
    for (let i = blocks.length - 1; i >= 0; i--) {
      const [x0, x1, z0, z1] = blocks[i];
      if (x > x0 && x < x1 && back > z0 && back < z1) back = z0;
    }
    const z = front - cz <= cz - back ? front : back;
    const dz = Math.abs(z - cz);
    const distance = dx * dx + dz * dz;
    if (!fits(dx, dz) || best && distance >= best.distance) continue;
    best = { x, z, distance };
  }
  if (!best || !separation || !occupied.length) return best;
  let score = separation(best.x, best.z);
  if (score >= 1) return best;
  // 가장 가까운 칸이 앞뒤로 겹칠 때만 상판 안쪽을 더 살핀다. 후보를 고정해 카메라의 미세한 흔들림을 배치에 전파하지 않는다.
  const offsets = [0, -0.3, 0.3, -0.6, 0.6, -0.9, 0.9];
  for (const u of offsets) for (const v of offsets) {
    const dx = u * xRange, dz = v * zRange;
    if (!fits(Math.abs(dx), Math.abs(dz))) continue;
    const x = cx + dx, z = cz + dz;
    if (blocks.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1)) continue;
    const next = separation(x, z);
    const distance = dx * dx + dz * dz;
    if (next > score || next === score && distance < best.distance) {
      best = { x, z, distance };
      score = next;
    }
  }
  return best;
}
