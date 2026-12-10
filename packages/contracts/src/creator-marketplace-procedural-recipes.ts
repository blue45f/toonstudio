import {
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
  CreatorMarketplaceResourceManifestSchema,
  CreatorMarketplaceResourceRecordSchema,
} from "./creator-marketplace-resource-contract";
import { sha256HexPortable } from "./sha256-portable";

import type { CreatorMarketplaceResourceRecord } from "./creator-marketplace-resource-contract";

export type CreatorMarketplaceProceduralCategory = "pose" | "space" | "scene";

export interface CreatorMarketplaceProceduralPlacement {
  readonly assetId: string;
  readonly origin: readonly [number, number, number];
  readonly yawRadians: number;
}

export interface CreatorMarketplaceProceduralRecipe {
  readonly key: string;
  readonly recipeId: string;
  readonly packageId: string;
  readonly releaseId: string;
  readonly category: CreatorMarketplaceProceduralCategory;
  readonly name: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly placements: readonly CreatorMarketplaceProceduralPlacement[];
}

export const CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX = "market-procedural/";
export const CREATOR_MARKETPLACE_PROCEDURAL_PACKAGE_PREFIX = "official/procedural/";
export const CREATOR_MARKETPLACE_PROCEDURAL_PUBLISHER_ID = ["00000000", "0000", "4000", "8000", "000000000001"].join("-");

const CATEGORY_LABEL = { pose: "포즈", space: "공간", scene: "씬" } as const;

function defineRecipe(
  input: Omit<CreatorMarketplaceProceduralRecipe, "recipeId" | "packageId">,
): CreatorMarketplaceProceduralRecipe {
  return Object.freeze({
    ...input,
    recipeId: `${CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX}${input.key}`,
    packageId: `${CREATOR_MARKETPLACE_PROCEDURAL_PACKAGE_PREFIX}${input.key}`,
    tags: Object.freeze([...new Set(["3D", CATEGORY_LABEL[input.category], ...input.tags])]),
    placements: Object.freeze(input.placements.map((placement) => Object.freeze({
      ...placement,
      origin: Object.freeze([...placement.origin]) as readonly [number, number, number],
    }))),
  });
}

/** 실제 BG3D primitive 자산만 참조한다. 외부 recipe·변환값은 실행하지 않는다. */
export const CREATOR_MARKETPLACE_PROCEDURAL_RECIPES: readonly CreatorMarketplaceProceduralRecipe[] =
Object.freeze([
  defineRecipe({
    key: "pose/neutral-hero", releaseId: "998bdecc-e94a-59ab-91f5-3c6a2f8660a5", category: "pose",
    name: "중립 포즈 히어로 · 고정 포즈",
    description: "정면 비례 확인과 의상 스케치에 적합한 13파츠 성인 포즈 마네킹 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","히어로","정면","포즈"],
    placements: [{ assetId: "ts3d-character-neutral-hero-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "pose/heroine-pose", releaseId: "63301ab5-7c23-5268-bcd1-7fdaefd1c348", category: "pose",
    name: "콘트라포스토 히로인 · 고정 포즈",
    description: "한 손을 허리에 두고 중심축을 비튼 자연스러운 전신 여성 포즈 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","히로인","여성","패션"],
    placements: [{ assetId: "ts3d-character-heroine-pose-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "pose/broad-hero", releaseId: "0e64179c-4215-50f6-ab77-15e8b5edbd98", category: "pose",
    name: "브로드 숄더 히어로 · 고정 포즈",
    description: "넓은 어깨와 허리에 얹은 팔로 자신감을 강조한 액션 주인공 체형 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","남성","근육","액션"],
    placements: [{ assetId: "ts3d-character-broad-hero-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "pose/seated-reader", releaseId: "e4a40df0-b0b3-5cc0-b8c0-c1d9564a9694", category: "pose",
    name: "앉아서 읽는 인물 · 고정 포즈",
    description: "책과 의자를 포함해 대화, 카페, 교실 컷에 바로 배치하는 독서 포즈 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","앉기","독서","책"],
    placements: [{ assetId: "ts3d-character-seated-reader-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "pose/running", releaseId: "38b5bfa3-fcad-52b5-8759-541bc23113a6", category: "pose",
    name: "달리는 인물 · 고정 포즈",
    description: "몸통 전경사와 교차 팔다리로 속도감 있는 달리기 실루엣을 제공 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","달리기","동작","액션"],
    placements: [{ assetId: "ts3d-character-running-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "pose/action-punch", releaseId: "34ca7292-30f6-5e8f-9d7e-a06b924c290e", category: "pose",
    name: "전방 펀치 액션 · 고정 포즈",
    description: "한 팔을 카메라 쪽으로 뻗고 반대팔을 가드한 원근 강조 전투 포즈 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","펀치","전투","원근"],
    placements: [{ assetId: "ts3d-character-action-punch-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "pose/fantasy-ranger", releaseId: "006abc79-e840-5570-bd44-a68cf34ad495", category: "pose",
    name: "판타지 레인저 · 고정 포즈",
    description: "망토와 장봉을 결합한 탐험·경계 자세의 판타지 캐릭터 실루엣 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","레인저","판타지","장봉"],
    placements: [{ assetId: "ts3d-character-fantasy-ranger-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "pose/school-child", releaseId: "4f8fd984-d406-578b-89c8-1ebec67e7991", category: "pose",
    name: "등교하는 어린이 · 고정 포즈",
    description: "큰 머리 비율과 백팩을 적용한 교실·가족 장면용 아동 캐릭터 · 고정된 도형 포즈이며 뼈대·관절 포즈팩이 아니에요.", tags: ["캐릭터","어린이","학교","백팩"],
    placements: [{ assetId: "ts3d-character-school-child-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/studio-apartment", releaseId: "47a4e9f1-8c3a-578b-8fe7-94432bdfb5a1", category: "space",
    name: "모던 스튜디오 아파트",
    description: "창가 소파, 테이블, 플로어 램프까지 한 번에 배치하는 생활 공간 세트 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","아파트","실내","거실"],
    placements: [{ assetId: "ts3d-scene-studio-apartment-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/classroom-corner", releaseId: "d123d949-c9ea-5391-a990-bd81d5431ef4", category: "space",
    name: "교실 코너 세트",
    description: "칠판, 교탁, 학생 책상 4조를 포함한 웹툰 학교 장면 기본 배경 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","교실","학교","책상"],
    placements: [{ assetId: "ts3d-scene-classroom-corner-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/cafe-counter", releaseId: "d069379e-c0a9-5c3d-b78e-27618f1a5d63", category: "space",
    name: "카페 카운터 세트",
    description: "진열장, 메뉴보드, 바 스툴·천장 조명을 갖춘 상업 공간 배경 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","카페","카운터","매장"],
    placements: [{ assetId: "ts3d-scene-cafe-counter-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/subway-platform", releaseId: "c36fb302-f92a-5e81-9c91-df46a6d60a22", category: "space",
    name: "지하철 승강장 베이",
    description: "선로, 안전선, 벤치, 안내판, 자판기를 묶은 도시 교통 배경 모듈 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","지하철","승강장","도시"],
    placements: [{ assetId: "ts3d-scene-subway-platform-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/urban-rooftop", releaseId: "bdf245ae-6f99-59c7-95bc-b9ec4bb189f7", category: "space",
    name: "도심 옥상 세트",
    description: "난간, 옥탑문, 실외기, 물탱크, 안테나가 있는 드라마용 옥상 배경 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","옥상","도시","드라마"],
    placements: [{ assetId: "ts3d-scene-urban-rooftop-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/forest-path", releaseId: "836ee9dd-2c46-557f-b564-ae2427d6e58d", category: "space",
    name: "숲길 클러스터",
    description: "레이어 나무, 바위, 표지판을 배치한 판타지와 일상 공용 자연 배경 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","숲","산책로","자연"],
    placements: [{ assetId: "ts3d-scene-forest-path-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/fantasy-ruins", releaseId: "bd9123c7-243c-51e4-a860-d256913f8225", category: "space",
    name: "판타지 유적 관문",
    description: "계단, 석주, 부서진 문틀·룬 코어로 구성한 모험 장면용 고대 유적 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","판타지","유적","관문"],
    placements: [{ assetId: "ts3d-scene-fantasy-ruins-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "space/scifi-corridor", releaseId: "e4c09ee7-8795-5e74-9a7c-a8987b56fe05", category: "space",
    name: "SF 코리도어 베이",
    description: "반복 리브·분할 도어·천장 라이트로 깊이감 있는 우주선 복도 모듈 · 도형으로 구성된 편집 가능한 공간 세트예요.", tags: ["배경","SF","복도","우주선"],
    placements: [{ assetId: "ts3d-scene-scifi-corridor-v1", origin: [0, 0, 0], yawRadians: 0 }],
  }),
  defineRecipe({
    key: "scene/apartment-reading", releaseId: "a0371683-3f95-55b8-b56f-ec352a0f17cd", category: "scene",
    name: "아파트 독서 장면",
    description: "아파트 공간과 책·의자가 있는 독서 포즈를 함께 준비해요. 인물은 고정된 도형 포즈예요.",
    tags: ["아파트", "독서", "인물", "배경"],
    placements: [
      { assetId: "ts3d-scene-studio-apartment-v1", origin: [0, 0, 0], yawRadians: 0 },
      { assetId: "ts3d-character-seated-reader-v1", origin: [-1.2, 0, 0.65], yawRadians: 0 },
    ],
  }),
]);

export function findCreatorMarketplaceProceduralRecipe(
  recipeId: string,
): CreatorMarketplaceProceduralRecipe | null {
  return CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.find((recipe) => recipe.recipeId === recipeId) ?? null;
}

function hashJson(value: unknown): string {
  return sha256HexPortable(new TextEncoder().encode(canonicalizeCreatorMarketplaceJson(value)));
}

/** 신규 패키지의 고정 릴리스. 기존 공식·CC0 레코드의 내용과 해시는 건드리지 않는다. */
export function buildCreatorMarketplaceProceduralRecord(
  recipe: CreatorMarketplaceProceduralRecipe,
): CreatorMarketplaceResourceRecord {
  const payload = {
    schemaVersion: 1,
    resourceKind: "3d-preset",
    runtime: "studio-bg3d-preset-v1",
    definition: { recipeId: recipe.recipeId },
  };
  const manifest = CreatorMarketplaceResourceManifestSchema.parse({
    schemaVersion: 1,
    packageId: recipe.packageId,
    name: recipe.name,
    description: recipe.description,
    kind: "3d-preset",
    resourceVersion: "1.0.0",
    minimumStudioVersion: "0.1.0",
    tags: [...recipe.tags],
    license: "cc0-1.0",
    attributionText: "",
    containsAi: false,
    rightsConfirmed: true,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["webgl2", "webgpu", "three"] },
    entries: [{
      id: `${recipe.key}/main`,
      kind: "3d-preset",
      name: recipe.name,
      delivery: {
        mode: "procedural-recipe",
        mediaType: "application/vnd.toonstudio.3d-preset+json",
        payload,
        byteSize: creatorMarketplaceJsonByteSize(payload),
        sha256: hashJson(payload),
      },
    }],
  });
  const { rightsConfirmed: _rightsConfirmed, ...publicManifest } = manifest;
  return CreatorMarketplaceResourceRecordSchema.parse({
    ...publicManifest,
    id: recipe.releaseId,
    manifestHash: hashJson(manifest),
    manifestByteSize: creatorMarketplaceJsonByteSize(manifest),
    publisher: { id: CREATOR_MARKETPLACE_PROCEDURAL_PUBLISHER_ID, name: "ToonStudio 공식", avatar: "#b4532a" },
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    isOwner: false,
    access: "free",
  });
}

