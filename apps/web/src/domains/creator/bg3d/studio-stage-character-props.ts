import type { StudioStageVerifiedMcpAssetEntry } from "./studio-stage-mcp-prop-catalog";

const base = {
  kind: "stage-prop",
  defaultHeightMeters: null,
  providerId: "meshy-3d",
  glbforgeScore: 100,
  rightsLicenseTier: "paid-api-commercial",
} as const;

export const STAGE_GELATO = Object.freeze({
  ...base,
  id: "webtoon-strawberry-gelato",
  meshyTaskId: "01a2b005-ae2b-72a0-a06a-71e377943b64",
  labelKo: "토끼 젤라토",
  labelEn: "Bunny gelato",
  badgeKo: "한 손 · 27cm",
  badgeEn: "Handheld · 27 cm",
  assetUrl: "/models/meshy-mcp/strawberry-gelato.glb",
  thumbnailUrl: "/assets/3d/webtoon-scenes/catalog/webtoon-strawberry-gelato.webp",
  summaryKo: "토끼 귀와 생딸기를 올린 아이스크림이에요. 한 손으로 와플 콘을 잡아요.",
  summaryEn: "Strawberry ice cream with bunny ears. Place the waffle cone in either hand.",
  furnitureHeightMeters: 0.27,
  relativeDiskPath: "apps/web/public/models/meshy-mcp/strawberry-gelato.glb",
  byteLength: 830924,
  sha256: "f3a5e9b77b6583ad510cf27ef28252db562c8d670b06b5ee4c796084f6467e6a",
  triangles: 23900,
  socketBinding: Object.freeze({
    slot: "rightHand",
    labelKo: "와플 콘 가운데",
    labelEn: "Waffle cone grip",
    localOffsetMeters: [0, -0.082, 0] as const,
    gripPitchDeg: 0,
  }),
} satisfies StudioStageVerifiedMcpAssetEntry);

const companion = {
  ...base,
  badgeKo: "반려동물",
  badgeEn: "Pet",
  socketBinding: Object.freeze({
    slot: "floorSnap",
    labelKo: "발바닥 기준",
    labelEn: "Paws on the floor",
    localOffsetMeters: [0, 0, 0] as const,
    gripPitchDeg: 0,
  }),
} as const;

/** 몸통과 꼬리를 포함한 바닥 투영 반경에 1cm 이상의 여유를 둔다. */
export const STAGE_COMPANIONS_BY_MODEL = Object.freeze({
  "ribbon-cat": Object.freeze({
    ...companion,
    id: "webtoon-ribbon-cat",
    meshyTaskId: "01a2b00d-3ffc-75d3-85e0-435eaa180b49",
    labelKo: "별 리본 고양이",
    labelEn: "Star ribbon cat",
    assetUrl: "/models/meshy-mcp/ribbon-cat.glb",
    thumbnailUrl: "/assets/3d/webtoon-scenes/catalog/webtoon-ribbon-cat.webp",
    summaryKo: "청록색 리본을 매고 꼬리를 감아 앉은 파란 눈의 고양이예요.",
    summaryEn: "A blue-eyed cat wearing a teal bow, with its tail curled around its paws.",
    furnitureHeightMeters: 0.375,
    radiusMeters: 0.18,
    relativeDiskPath: "apps/web/public/models/meshy-mcp/ribbon-cat.glb",
    byteLength: 724228,
    sha256: "f84a3fab5a53da94e2cbe1ec24cb04d331c15913b50c3f4b721fd3ba1faed47c",
    triangles: 24100,
  }),
  "scarf-corgi": Object.freeze({
    ...companion,
    id: "webtoon-scarf-corgi",
    meshyTaskId: "01a2b00f-fcc6-7115-86dd-1dde92f0bb1c",
    labelKo: "빨간 스카프 코기",
    labelEn: "Corgi with red scarf",
    assetUrl: "/models/meshy-mcp/scarf-corgi.glb",
    thumbnailUrl: "/assets/3d/webtoon-scenes/catalog/webtoon-scarf-corgi.webp",
    summaryKo: "작은 꽃이 수놓인 스카프를 두르고 올려다보는 웰시 코기 강아지예요.",
    summaryEn: "A corgi puppy looking up, wearing a red scarf with a flower. A small dog for a walk.",
    furnitureHeightMeters: 0.44,
    radiusMeters: 0.33,
    relativeDiskPath: "apps/web/public/models/meshy-mcp/scarf-corgi.glb",
    byteLength: 837612,
    sha256: "55bd7874e0c1501159583abbcd063f1a58587ef3ef480fa57502635c9b77ffa5",
    triangles: 24100,
  }),
} satisfies Record<string, StudioStageVerifiedMcpAssetEntry & { readonly radiusMeters: number }>);

export const STAGE_COMPANIONS = Object.freeze(Object.values(STAGE_COMPANIONS_BY_MODEL));

export function findStageCompanion(id: string | undefined) {
  return STAGE_COMPANIONS.find(item => item.id === id);
}
