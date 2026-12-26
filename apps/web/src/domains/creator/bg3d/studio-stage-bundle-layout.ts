import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { STAGE_BUNDLE_DIMENSIONS } from "./studio-stage-bundle-metrics";
import {
  stagePackFile, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
  type StudioStageVerifiedMcpAssetEntry,
} from "./studio-stage-mcp-asset-packs";

/** 최초 구도와 인물 배치가 공유하는 바닥 여유 거리(m). 신발은 가장 긴 발판의 절반까지 본다. */
export const BUNDLE_CAST_CLEARANCE = { radius: 0.32, toe: 0.29 } as const;

// 장소를 고른 경우에만 원경과 바닥을 맞춘다. 빠진 소품만 보충하면 사용자가 만든 배경을 유지한다.
const locations = new Map<string, Required<Pick<StudioStageInitialCamera, "atmosphere" | "scenery">>>([
  ["webtoon-coffeehouse", { atmosphere: "sage", scenery: "room" }],
  ["webtoon-patisserie", { atmosphere: "apricot", scenery: "street" }],
  ["webtoon-nightmart", { atmosphere: "lilac", scenery: "street" }],
  ["webtoon-rooftop", { atmosphere: "mist", scenery: "skyline" }],
  ["tripo-stage-classroom-kit", { atmosphere: "linen", scenery: "room" }],
  ["tripo-stage-rofan-courtyard", { atmosphere: "mist", scenery: "park" }],
  ["tripo-stage-detective-office", { atmosphere: "lilac", scenery: "room" }],
  ["tripo-stage-subway-turnstile", { atmosphere: "mist", scenery: "skyline" }],
  ["tripo-stage-pocha-street-tent", { atmosphere: "lilac", scenery: "street" }],
  ["tripo-stage-hanok-daecheong-pavilion", { atmosphere: "sage", scenery: "mountains" }],
  ["tripo-stage-dungeon-boss-altar", { atmosphere: "lilac", scenery: "mountains" }],
  ["tripo-stage-seoul-rooftop-oktap", { atmosphere: "lilac", scenery: "skyline" }],
  ["tripo-stage-idol-broadcast-stage", { atmosphere: "lilac", scenery: "skyline" }],
  ["tripo-stage-korean-pc-bang-booth", { atmosphere: "lilac", scenery: "room" }],
  ["tripo-stage-joseon-palace-throne", { atmosphere: "apricot", scenery: "mountains" }],
  ["tripo-stage-chaebol-penthouse-lounge", { atmosphere: "linen", scenery: "room" }],
  ["tripo-stage-police-interrogation", { atmosphere: "lilac", scenery: "room" }],
  ["tripo-stage-murim-bamboo-courtyard", { atmosphere: "sage", scenery: "mountains" }],
  ["tripo-stage-rofan-glasshouse-tea", { atmosphere: "sage", scenery: "park" }],
]);

export function isStageSetLocation(entry: StudioStageVerifiedMcpAssetEntry) {
  return locations.has(entry.id);
}

const quarter = Math.PI / 2;
const gelato = "webtoon-strawberry-gelato";

// 카메라가 열린 벽을 향하도록 배경만 돌린다. 앞쪽이 +Z인 세트는 그대로 둔다.
const facing: Readonly<Record<string, number>> = {
  "tripo-stage-classroom-kit": -0.23,
  "tripo-stage-hanok-daecheong-pavilion": -quarter,
  "tripo-stage-detective-office": -quarter,
  "tripo-stage-subway-turnstile": -0.31,
  "tripo-stage-vip-hospital-ward": -0.61,
  "tripo-stage-seoul-rooftop-oktap": -0.28,
  "tripo-stage-supreme-courtroom": -quarter,
  "tripo-stage-idol-broadcast-stage": -quarter,
  "tripo-stage-joseon-palace-throne": -quarter,
  "tripo-stage-korean-pc-bang-booth": -quarter,
  "tripo-stage-police-interrogation": -0.28,
  "tripo-stage-kpop-dance-studio": -quarter,
  "tripo-stage-murim-bamboo-courtyard": -quarter,
  "tripo-stage-rofan-glasshouse-tea": -1.37,
};

type Surface = readonly [x: number, top: number, z: number, yaw: number];
// 받침의 바닥 중앙을 기준으로 측정한 실제 상판의 빈 자리(m).
const surfaces: Readonly<Record<string, Readonly<Record<string, Surface>>>> = {
  "webtoon-coffeehouse": {
    "meshy-prop-open-laptop": [0.665, 0.9284, 0.605, 0.13],
    "meshy-prop-iced-coffee-cup": [0.996, 0.9287, 0.655, -0.16],
  },
  "meshy-prop-convenience-counter": {
    "meshy-prop-cafe-espresso-machine": [0.44, 0.8113, 0.045, 0],
  },
  "meshy-prop-korean-school-desk": {
    "meshy-prop-open-laptop": [-0.254, 0.75, 0.012, 0],
    "meshy-prop-smartphone-tripod": [0.15, 0.6864, 0.159, 0],
    "meshy-prop-cat-ear-headband": [0.17, 0.719, -0.055, 0],
  },
  "meshy-prop-korean-pocha-table": {
    "meshy-prop-fantasy-lantern": [0.001, 0.72, 0.053, 0],
  },
  "meshy-prop-rooftop-steel-bench": {
    "meshy-prop-iced-coffee-cup": [-0.38, 0.4642, 0.042, 0],
    "meshy-prop-fantasy-lantern": [0.45, 0.469, 0.012, 0],
  },
  "tripo-stage-chaebol-penthouse-lounge": {
    "meshy-prop-executive-contract-folio": [0.19, 0.441, 1.36, 0],
    "meshy-prop-open-laptop": [1.156, 0.441, 1.357, 0],
    "meshy-prop-atelier-desk-lamp": [1.55, 0.441, 1.6, 0],
  },
  "tripo-stage-supreme-courtroom": {
    "meshy-prop-open-laptop": [0.18, 1.247, 0.01, quarter],
    "meshy-prop-atelier-desk-lamp": [0.24, 1.248, 0.7245, quarter],
    "meshy-prop-handheld-smartphone": [0.31, 1.2473, -0.32, quarter],
  },
  "tripo-stage-korean-pc-bang-booth": {
    "meshy-prop-gaming-headset": [0.11, 1.047, 0.31, quarter],
    "meshy-prop-iced-coffee-cup": [0.12, 1.048, -0.38, quarter],
    "meshy-prop-handheld-smartphone": [0.289, 1.05, 0.059, quarter],
  },
  "tripo-stage-vip-hospital-ward": {
    "meshy-prop-iced-coffee-cup": [1.38, 1.571, 0.283, quarter],
    "meshy-prop-open-laptop": [1.064, 1.571, -0.114, quarter],
    "meshy-prop-handheld-smartphone": [1.193, 1.561, -0.592, quarter],
  },
  "tripo-stage-detective-office": {
    "meshy-prop-open-laptop": [0.132, 0.6629, -0.064, quarter],
    "meshy-prop-adventurer-goggles": [0.27, 0.6003, 0.72, quarter],
  },
  "tripo-stage-police-interrogation": {
    "meshy-prop-executive-contract-folio": [-0.39, 0.8702, -0.27, 0],
    "meshy-prop-medical-chart-clipboard": [-0.02, 0.8702, -0.27, 0],
    "meshy-prop-atelier-desk-lamp": [0.277, 0.8702, -0.30, 0],
  },
  "tripo-stage-classroom-kit": {
    "webtoon-peony-bouquet": [0.84, 0.820, 1.49, 0.37],
    "meshy-prop-handheld-smartphone": [1.12, 0.821, 1.27, 0.64],
    // 사물함에 가리지 않는 오른쪽 책상에서 젓가락까지 올려놓을 수 있는 자리다.
    "meshy-prop-convenience-bento-tray": [1.685, 0.8204, 0.55, 0.58],
  },
  "tripo-stage-subway-turnstile": {
    // 휴대폰 한쪽 모서리를 벤치 등받이에 대고 컵은 앞쪽 널판에 놓는다.
    "meshy-prop-handheld-smartphone": [0.779, 0.3802, 0.8342, 0.81],
    "meshy-prop-iced-coffee-cup": [1.238, 0.4145, 0.518, 0],
  },
  "tripo-stage-rofan-courtyard": {
    // 분수 앞 계단 양옆의 돌턱을 쓰고 중앙 통로는 비워 둔다.
    // 램프 받침보다 1cm 낮게 늘어진 전선은 돌턱의 낮은 쪽을 향한다.
    "meshy-prop-atelier-desk-lamp": [-0.81, 0.3225, 1.37, 2.11],
    "meshy-prop-fantasy-grimoire": [0.66, 0.3312, 1.36, -quarter],
  },
  "tripo-stage-seoul-rooftop-oktap": {
    "meshy-prop-korean-pocha-table": [-0.08, 0.576, 0.13, 1.725],
    "meshy-prop-fantasy-lantern": [1.38, 0.3543, 0.68, 0],
    "meshy-prop-electric-guitar": [-1.30, 0.316, 0.55, 0.55],
  },
  "tripo-stage-hanok-daecheong-pavilion": {
    "meshy-prop-hanok-tea-tray": [0.55, 0.679, 0.06, quarter],
    "meshy-prop-murim-jade-scroll": [0.78, 0.680, -0.46, quarter],
    "meshy-prop-katana-sheathed": [0.63, 0.680, 0.86, quarter],
    "meshy-prop-shaman-bronze-mirror": [0.52, 0.678, -0.22, quarter],
    "meshy-prop-han-river-picnic-basket": [0.81, 0.684, 0.70, quarter],
    "meshy-prop-fantasy-lantern": [0.66, 0.681, -0.76, quarter],
  },
  "tripo-stage-rofan-glasshouse-tea": {
    "meshy-prop-fantasy-grimoire": [-0.10, 0.776, 0.18, 1.08],
    "meshy-prop-joseon-royal-seal": [-0.02, 0.779, -0.44, quarter],
    "meshy-prop-hanok-tea-tray": [0.92, 0.149, -0.44, quarter],
  },
};

/** 개별 가구 위에 함께 놓은 소품은 묶음을 처음 배치할 때 측정한 높이와 자리를 그대로 쓴다. */
export function stageBundleFurnitureSpots(entry: StudioStageVerifiedMcpAssetEntry) {
  return isStageSetLocation(entry) ? undefined : surfaces[entry.id];
}

export function stageBundleSupportId(bundle: readonly StudioStageVerifiedMcpAssetEntry[], itemId: string) {
  // 옥탑에서는 랜턴이 탁자와 함께 와도 평상 옆으로 간다. 처음 놓을 때와 복원할 때 같은 받침을 고른다.
  const candidates = bundle.filter(host => surfaces[host.id]?.[itemId]);
  return (candidates.find(isStageSetLocation) ?? candidates[0])?.id;
}

function measure(entry: StudioStageVerifiedMcpAssetEntry) {
  const [w, h, d] = STAGE_BUNDLE_DIMENSIONS[entry.id];
  const height = entry.furnitureHeightMeters ?? h;
  const scale = height / h;
  // 젤라토를 세워 두는 받침의 바닥까지 비워 둔다.
  return {
    entry,
    width: entry.id === gelato ? 0.26 : w * scale, depth: entry.id === gelato ? 0.26 : d * scale,
    height, x: 0, y: 0, z: 0, yaw: facing[entry.id] ?? 0,
  };
}

type Piece = ReturnType<typeof measure>;

function extent(piece: Piece) {
  const c = Math.abs(Math.cos(piece.yaw)), s = Math.abs(Math.sin(piece.yaw));
  return { width: piece.width * c + piece.depth * s, depth: piece.depth * c + piece.width * s };
}

function arrange(items: Piece[], room: Piece | undefined) {
  const supported = new Map<Piece, { host: Piece; surface: Surface }>();
  const members = items.map(item => item.entry);
  for (const item of items) {
    const support = stageBundleSupportId(members, item.entry.id);
    const host = items.find(piece => piece.entry.id === support);
    if (host) supported.set(item, { host, surface: surfaces[host.entry.id][item.entry.id] });
  }
  // 키 큰 물건은 가장자리로 보내고, 작은 소품은 가운데에서 카메라 쪽으로 당긴다.
  const loose = items.filter(item => item !== room && !supported.has(item)).sort((a, b) => b.height - a.height);
  const row = [...loose.filter((_, i) => i % 2 === 0), ...loose.filter((_, i) => i % 2).reverse()];
  if (room && row.length) room.z = -extent(room).depth / 2 - 0.12;
  if (row.length) {
    const middle = (row.length - 1) / 2;
    row.forEach((item, i) => { item.yaw = Math.sign(middle - i) * 0.15; });
    const bounds = row.map(extent);
    const gap = Math.min(0.26, Math.max(0.14, ...bounds.map(box => box.width * 0.14)));
    const front = room ? Math.max(...bounds.map(box => box.depth)) / 2 + 0.07 : 0;
    const width = bounds.reduce((sum, box) => sum + box.width, 0) + gap * (row.length - 1);
    let left = -width / 2;
    // 카운터의 노트북과 마주 보지 않도록 테이블을 왼쪽에 둔다. 제과점은 왼쪽 출입문을 비운다.
    if (room?.entry.id === "webtoon-coffeehouse" && row[0].entry.id === "meshy-prop-cafe-bistro-table") left -= 1.05;
    if (room?.entry.id === "webtoon-patisserie") left += Math.min(1.15, Math.max(0, (room.width - width) / 2));
    if (room?.entry.id === "webtoon-nightmart" && row.length === 1
      && row[0].entry.id === "meshy-prop-street-vending-machine") left -= (room.width - width) / 2;
    row.forEach((item, i) => {
      item.x = left + bounds[i].width / 2;
      item.z = front + (middle - Math.abs(middle - i)) * (item.entry.id === gelato ? 0.32 : 0.17);
      left += bounds[i].width + gap;
    });
  }
  for (const [item, { host, surface: [x, y, z, yaw] }] of supported) {
    const c = Math.cos(host.yaw), s = Math.sin(host.yaw);
    item.x = host.x + x * c + z * s;
    item.y = host.y + y;
    item.z = host.z - x * s + z * c;
    item.yaw = host.yaw + yaw;
  }
}

// 회전한 발판과 윗면의 여덟 꼭짓점에서 원근 투영의 좌우·상하 한계를 구한다.
// 실제 화면 비율과 내보내기 프레임 보정은 fitStudioStageInitialCamera에서 한 번만 적용한다.
function frame(items: readonly Piece[], room: Piece | undefined): StudioStageInitialCamera {
  const angle = (items.some(item => item.height > 2.5) ? 15 : 23) * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle), fovDegrees = 39;
  const vertical = 0.88 * Math.tan(fovDegrees * Math.PI / 360), horizontal = vertical * 960 / 612;
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  let near = -Infinity, far = Infinity;
  const corners: [number, number, number][] = [];
  for (const item of items) {
    const cos = Math.cos(item.yaw), sin = Math.sin(item.yaw);
    for (const dx of [-item.width / 2, item.width / 2]) {
      for (const dz of [-item.depth / 2, item.depth / 2]) {
        const x = item.x + dx * cos + dz * sin, z = item.z - dx * sin + dz * cos;
        for (const y of [item.y, item.y + item.height]) {
          const v = y * c - z * s, k = y * s + z * c;
          corners.push([x, v, k]);
          near = Math.max(near, k);
          far = Math.min(far, k);
          left = Math.min(left, x - horizontal * k);
          right = Math.max(right, x + horizontal * k);
          bottom = Math.min(bottom, v - vertical * k);
          top = Math.max(top, v + vertical * k);
        }
      }
    }
  }
  // 책상처럼 높이가 낮은 장소를 먼저 골라도 그 앞에 서는 인물의 발끝을 담는다.
  if (room) {
    const front = Math.max(...items.map(item => item.z + extent(item).depth / 2));
    const toe = front + BUNDLE_CAST_CLEARANCE.radius + BUNDLE_CAST_CLEARANCE.toe;
    bottom = Math.min(bottom, -toe * (s + vertical * c));
  }
  const eye = Math.max(near + 0.32, (right - left) / (2 * horizontal), (top - bottom) / (2 * vertical));
  const x = (left + right) / 2, v = (bottom + top) / 2;
  const point = (k: number): [number, number, number] => [x, v * c + k * s, k * c - v * s];
  // 카드의 같은 시점에서 원근 투영한 폭과 높이를 저장한다. 작은 소품과 큰 배경의 깊이가 서로 다르다.
  let width = 0, height = 0;
  for (const [u, y, k] of corners) {
    const span = vertical * (eye - k);
    width = Math.max(width, Math.abs(u - x) / span);
    height = Math.max(height, Math.abs(y - v) / span);
  }
  return {
    ...(room && locations.get(room.entry.id)),
    position: point(eye), target: point((near + far) / 2), fovDegrees,
    bundleFrame: { width, height, farDepth: eye - far },
  };
}

/** 중복을 뺀 신규 항목만 한 구도로 계획한다. 원고·이미 놓은 모델·카탈로그는 수정하지 않는다. */
export function planStageBundleLayout(entries: readonly StudioStageVerifiedMcpAssetEntry[]): readonly StageSpawnSpec[] {
  if (!entries.length || new Set(entries.map(entry => entry.id)).size !== entries.length
    || !STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.some(bundle => entries.every(entry => bundle.assetIds.includes(entry.id)))) return [];
  const items: Piece[] = [];
  for (const entry of entries) {
    const source = stagePackFile(entry.sha256);
    if (!source || !STAGE_BUNDLE_DIMENSIONS[entry.id] || source.id !== entry.id || source.assetUrl !== entry.assetUrl
      || source.kind !== entry.kind || source.byteLength !== entry.byteLength || source.providerId !== entry.providerId
      || source.furnitureHeightMeters !== entry.furnitureHeightMeters || entry.defaultHeightMeters !== null) return [];
    items.push(measure(source));
  }
  const room = items.find(item => isStageSetLocation(item.entry));
  arrange(items, room);
  const initialCamera = frame(items, room);
  return items.map((item, index) => ({
    entry: item.entry,
    footprintMeters: [item.width, item.depth],
    positionOffset: [item.x, item.y, item.z],
    rotationYRadians: item.yaw,
    ...(index === 0 ? { initialCamera } : {}),
  }));
}
