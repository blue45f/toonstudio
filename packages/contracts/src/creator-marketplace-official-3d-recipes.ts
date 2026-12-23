import type { CreatorMarketplaceProceduralPlacement } from "./creator-marketplace-procedural-recipes";

export interface CreatorMarketplaceOfficial3dRecipe {
  readonly resourceId: string;
  readonly packageId: string;
  readonly kind: "3d-asset" | "3d-preset";
  readonly runtimeRef: string;
  readonly name: string;
  readonly placements: readonly CreatorMarketplaceProceduralPlacement[];
  readonly cameraPosition: readonly [number, number, number];
}

export const CREATOR_MARKETPLACE_OFFICIAL_PUBLISHER_ID =
  "00000000-0000-4000-8000-000000000001" as const;

const OFFICIAL_3D_RECIPES_RAW: readonly CreatorMarketplaceOfficial3dRecipe[] = [
  // 공식 3D 에셋 6종 — 검증된 BG3D 블루프린트/조립 초안과 1:1 매핑
  {
    resourceId: "e0000001-0000-4000-8000-000000000001",
    packageId: "official/3d-asset/anime-humanoid-male",
    kind: "3d-asset",
    runtimeRef: "studio-3d-asset:anime-humanoid-male-v1",
    name: "애니메 표준 휴머노이드 소체 (3D 남성)",
    placements: [{ assetId: "ts3d-character-neutral-hero-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [2.8, 1.9, 4.2],
  },
  {
    resourceId: "e0000001-0000-4000-8000-000000000002",
    packageId: "official/3d-asset/anime-humanoid-female",
    kind: "3d-asset",
    runtimeRef: "studio-3d-asset:anime-humanoid-female-v1",
    name: "애니메 표준 휴머노이드 소체 (3D 여성)",
    placements: [{ assetId: "ts3d-character-heroine-pose-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [2.8, 1.85, 4.2],
  },
  {
    resourceId: "e0000001-0000-4000-8000-000000000003",
    packageId: "official/3d-asset/classroom-desk-set",
    kind: "3d-asset",
    runtimeRef: "classroom-desk-chair-duo",
    name: "교실 책상 & 의자 세트 (3D 소품)",
    placements: [{ assetId: "ts3d-joinery-writing-desk", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [2.4, 1.5, 2.8],
  },
  {
    resourceId: "e0000001-0000-4000-8000-000000000004",
    packageId: "official/3d-asset/fantasy-knight-longsword",
    kind: "3d-asset",
    runtimeRef: "knight-longsword-model",
    name: "판타지 롱소드 & 방패 (3D 무기)",
    placements: [{ assetId: "ts3d-character-fantasy-ranger-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [3.2, 2.0, 4.8],
  },
  {
    resourceId: "e0000001-0000-4000-8000-000000000005",
    packageId: "official/3d-asset/modern-smartphone-tablet",
    kind: "3d-asset",
    runtimeRef: "smart-device-bundle",
    name: "현대 스마트폰 & 태블릿 세트 (3D 소품)",
    placements: [{ assetId: "ts3d-prop-gaming-desk-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [2.8, 1.9, 3.6],
  },
  {
    resourceId: "e0000001-0000-4000-8000-000000000006",
    packageId: "official/3d-asset/rofan-tea-table-set",
    kind: "3d-asset",
    runtimeRef: "antique-tea-table-and-cup",
    name: "로판 엔틱 티테이블 & 찻잔 (3D 소품)",
    placements: [{ assetId: "ts3d-prop-kitchen-island-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [3.4, 2.1, 4.4],
  },
  // 공식 3D 프리셋 4종 — 실제 BG3D 공간 블루프린트 매핑
  {
    resourceId: "e0000002-0000-4000-8000-000000000001",
    packageId: "official/3d-preset/sunny-classroom",
    kind: "3d-preset",
    runtimeRef: "procedural-school-classroom",
    name: "햇살 비치는 오후 교실 (3D 프리셋)",
    placements: [{ assetId: "ts3d-scene-classroom-corner-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [7, 5, 9],
  },
  {
    resourceId: "e0000002-0000-4000-8000-000000000002",
    packageId: "official/3d-preset/rofan-imperial-tearoom",
    kind: "3d-preset",
    runtimeRef: "procedural-rofan-tearoom",
    name: "햇살 비치는 로판 황실 티룸 (3D 프리셋)",
    placements: [{ assetId: "ts3d-scene-cafe-counter-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [7, 5, 9],
  },
  {
    resourceId: "e0000002-0000-4000-8000-000000000003",
    packageId: "official/3d-preset/cyberpunk-rainy-alley",
    kind: "3d-preset",
    runtimeRef: "procedural-neon-alleyway",
    name: "비 내리는 사이버 네온 골목 (3D 프리셋)",
    placements: [
      { assetId: "ts3d-scene-urban-rooftop-v1", origin: [0, 0, 0], yawRadians: 0 },
      { assetId: "ts3d-prop-neon-sign-set-v1", origin: [0, 0, -1.8], yawRadians: 0 },
    ],
    cameraPosition: [7, 5, 9],
  },
  {
    resourceId: "e0000002-0000-4000-8000-000000000004",
    packageId: "official/3d-preset/joseon-hanok-room",
    kind: "3d-preset",
    runtimeRef: "procedural-joseon-hanok",
    name: "고즈넉한 조선 한옥 사랑채 (3D 프리셋)",
    placements: [{ assetId: "ts3d-scene-forest-path-v1", origin: [0, 0, 0], yawRadians: 0 }],
    cameraPosition: [7, 5, 9],
  },
];

const OFFICIAL_3D_RECIPES: readonly CreatorMarketplaceOfficial3dRecipe[] = Object.freeze(
  OFFICIAL_3D_RECIPES_RAW.map((item) => Object.freeze({
    ...item,
    placements: Object.freeze(item.placements.map((p) => Object.freeze({
      ...p,
      origin: Object.freeze([...p.origin]) as readonly [number, number, number],
    }))),
    cameraPosition: Object.freeze([...item.cameraPosition]) as readonly [number, number, number],
  })),
);

export const CREATOR_MARKETPLACE_OFFICIAL_3D_RECIPES: readonly CreatorMarketplaceOfficial3dRecipe[] =
  OFFICIAL_3D_RECIPES;

export function findCreatorMarketplaceOfficial3dRecipeByRef(
  runtimeRef: string,
): CreatorMarketplaceOfficial3dRecipe | null {
  return OFFICIAL_3D_RECIPES.find((recipe) => recipe.runtimeRef === runtimeRef) ?? null;
}

export function findCreatorMarketplaceOfficial3dRecipeByRecord(
  recordId: string,
  publisherId: string,
  packageId: string,
  kind: string,
): CreatorMarketplaceOfficial3dRecipe | null {
  if (publisherId !== CREATOR_MARKETPLACE_OFFICIAL_PUBLISHER_ID) return null;
  return OFFICIAL_3D_RECIPES.find(
    (recipe) =>
      recipe.resourceId === recordId
      && recipe.packageId === packageId
      && recipe.kind === kind,
  ) ?? null;
}
