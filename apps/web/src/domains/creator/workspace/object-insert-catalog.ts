/**
 * Canva-style "Elements → 3D objects" discovery catalog for Studio.
 *
 * Unifies already-shipped BG3D primitives, VRM props, and BG scene templates into one
 * searchable insert surface. Does **not** pull Three.js or spawn meshes — pure metadata
 * for panels/rails that route into existing BG3D / VRM tools.
 *
 * Product stance (vs Canva 3D Content Generator):
 * - Canva optimizes one-shot ornamental 3D for social layouts.
 * - ToonStudio optimizes re-editable production objects (pose, grip, LT capture, CRDT).
 * - This catalog is the discoverability layer; generation stays fail-closed until rights/quality land.
 */

import {
  PRIMITIVE_DEFS,
  type BgPrimitiveKind,
} from "./background-3d-metadata";
import {
  listStudioBg3dEssentialAssetsByCategory,
  resolveStudioBg3dRefinedV8PropCounterpart,
  type StudioBg3dEssentialAssetEntry,
} from "../bg3d/studio-bg3d-essential-pose-prop-catalog";
import { isStudioSceneOnlyProp } from "../vrm/studio-vrm-scene-objects";
import { isCurrentStudioVrmPropSelectable, isStudioPropModelSelectable } from "../vrm/studio-vrm-prop-quality-policy";
import { getStudioVrmHairClip } from "../vrm/studio-vrm-hair-clips";
import { isAiGeneratedVrmPropId } from "../vrm/studio-vrm-prop-assets";
import {
  PROP_CATEGORY_LABELS,
  VRM_PROPS,
  type PropCategory,
} from "../vrm/studio-vrm-props";

export const STUDIO_OBJECT_INSERT_CATALOG_VERSION =
  "object-insert-catalog-v1" as const;

export type StudioObjectInsertKind =
  | "bg3d-primitive"
  | "bg3d-scene-prop"
  | "vrm-prop"
  | "bg3d-scene-template";

export type StudioObjectInsertOpenTarget =
  | "bg3d-editor"
  | "vrm-poser"
  | "bg3d-templates";

export type StudioObjectInsertFamily =
  | "primitive"
  | "scene-furniture"
  | "scene-free-prop"
  | "prop-hand"
  | "prop-head"
  | "prop-body"
  | "scene-interior"
  | "scene-urban"
  | "scene-nature";

export interface StudioObjectInsertItem {
  readonly id: string;
  readonly kind: StudioObjectInsertKind;
  /** Stable source id inside the owning subsystem (primitive kind / prop id / template id). */
  readonly sourceId: string;
  readonly label: string;
  readonly family: StudioObjectInsertFamily;
  readonly familyLabel: string;
  readonly keywords: readonly string[];
  readonly hint: string | null;
  readonly openTarget: StudioObjectInsertOpenTarget;
  /** Suggested document footprint when flattening to a 2D plate (canvas units). */
  readonly defaultWidth: number;
  readonly defaultHeight: number;
  /** Optional first-party GLB asset URL backing this 3D item. */
  readonly assetUrl?: string;
  readonly assetLicense?: "CC0-1.0";
  /** 장면 소품은 BG3D의 동일한 파일명·사용권·바이너리 검증을 사용한다. */
  readonly sceneProp?: StudioBg3dEssentialAssetEntry;
  /** 생성 AI로 만든 에셋이면 true. 권리·출처를 요약하는 화면(참 선택기 등)이 "AI 생성"으로 알리는 근거다. */
  readonly aiGenerated?: true;
  readonly bundledEnvironmentId?: string;
  readonly blockout?: boolean;
  /** 천장에 거는 소재의 기본 설치 높이(m). */
  readonly ceilingHeightMetres?: number;
  /** Optional rendered preview/thumbnail PNG URL for catalog cards. */
  readonly thumbnailUrl?: string;
}

export interface StudioObjectInsertPlacementPlan {
  readonly itemId: string;
  readonly openTarget: StudioObjectInsertOpenTarget;
  readonly sourceId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Deterministic spawn index hint for BG3D createPrimitive-style jitter. */
  readonly existingCountHint: number;
}

/** Refined-v8 scene furniture GLBs with rendered thumbnails for 3D scene/room layout. */
const REFINED_V8_SCENE_FURNITURE_INDEX = Object.freeze([
  { id: "blackboard", label: "교실 칠판 · 개선형", keywords: ["blackboard", "칠판", "학교", "교실", "보드"], hint: "Blender PBR 개선형 교실 칠판 GLB." },
  { id: "desk", label: "학생·사무 책상 · 개선형", keywords: ["desk", "책상", "학교", "오피스", "가구"], hint: "Blender PBR 개선형 학생·오피스 책상 GLB." },
  { id: "chair", label: "학생·카페 의자 · 개선형", keywords: ["chair", "의자", "학교", "카페", "가구"], hint: "Blender PBR 개선형 학생·카페 의자 GLB." },
  { id: "sofa", label: "라운지 소파 · 개선형", keywords: ["sofa", "소파", "거실", "라운지", "가구"], hint: "Blender PBR 개선형 라운지 소파 GLB." },
] as const);

/** Creator Essentials modular 3D scene/architecture props (8 GLBs + rendered PNG previews). */
const CREATOR_ESSENTIALS_SCENE_PROP_INDEX = Object.freeze([
  { id: "bench", label: "모듈형 벤치 · Creator", keywords: ["bench", "벤치", "공원", "의자", "creator"], hint: "Creator Essentials 모듈형 3D 벤치 GLB." },
  { id: "bookshelf", label: "모듈형 서재 책장 · Creator", keywords: ["bookshelf", "책장", "서재", "선반", "creator"], hint: "Creator Essentials 모듈형 3D 서재 책장 GLB." },
  { id: "chair", label: "모듈형 의자 · Creator", keywords: ["chair", "의자", "모듈", "가구", "creator"], hint: "Creator Essentials 모듈형 3D 의자 GLB." },
  { id: "desk", label: "모듈형 책상 · Creator", keywords: ["desk", "책상", "서재", "모듈", "creator"], hint: "Creator Essentials 모듈형 3D 책상 GLB." },
  { id: "doorway", label: "모듈형 출입문 프레임 · Creator", keywords: ["doorway", "door", "문", "출입문", "건축", "creator"], hint: "Creator Essentials 모듈형 3D 출입문 프레임 GLB." },
  { id: "stairs", label: "모듈형 실내 계단 · Creator", keywords: ["stairs", "계단", "실내", "건축", "creator"], hint: "Creator Essentials 모듈형 3D 계단 GLB." },
  { id: "streetlamp", label: "모듈형 거리 가로등 · Creator", keywords: ["streetlamp", "가로등", "거리", "조명", "creator"], hint: "Creator Essentials 모듈형 3D 가로등 GLB." },
  { id: "window-wall", label: "모듈형 창문 벽체 · Creator", keywords: ["window", "wall", "창문", "벽체", "건축", "creator"], hint: "Creator Essentials 모듈형 3D 창문 벽체 GLB." },
] as const);

/** Curated Poly Haven 2K PBR CC0 3D scene props (12 GLBs + rendered PNG previews). */
const POLYHAVEN_SCENE_PROP_INDEX = Object.freeze([
  { id: "coffee_table_round_01", slug: "polyhaven-coffee-table-round-01", file: "coffee_table_round_01.glb", label: "원형 커피 테이블 · Poly Haven", keywords: ["table", "커피", "테이블", "거실", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 원형 커피 테이블 GLB." },
  { id: "rockingchair_01", slug: "polyhaven-rockingchair-01", file: "Rockingchair_01.glb", label: "원목 흔들의자 · Poly Haven", keywords: ["rocking", "chair", "흔들의자", "의자", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 원목 흔들의자 GLB." },
  { id: "gothicbed_01", slug: "polyhaven-gothicbed-01", file: "GothicBed_01.glb", label: "고딕 장식 침대 · Poly Haven", keywords: ["bed", "gothic", "침대", "고딕", "침실", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 고딕 침대 GLB." },
  { id: "chandelier_03", ceilingHeightMetres: 2.4, slug: "polyhaven-chandelier-03", file: "Chandelier_03.glb", label: "실내 장식 샹들리에 · Poly Haven", keywords: ["chandelier", "샹들리에", "조명", "천장등", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 실내 샹들리에 GLB." },
  { id: "chinese_sofa", slug: "polyhaven-chinese-sofa", file: "chinese_sofa.glb", label: "중국풍 목제 소파 · Poly Haven", keywords: ["sofa", "소파", "동양", "응접실", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 중국풍 목제 소파 GLB." },
  { id: "vintage_grandfather_clock_01", slug: "polyhaven-vintage-grandfather-clock-01", file: "vintage_grandfather_clock_01-alpha-restored-v1.glb", label: "빈티지 대형 괘종시계 · Poly Haven", keywords: ["clock", "괘종시계", "시계", "빈티지", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 빈티지 괘종시계 GLB." },
  { id: "vintage_cabinet_01", slug: "polyhaven-vintage-cabinet-01", file: "vintage_cabinet_01.glb", label: "클래식 장식 수납장 · Poly Haven", keywords: ["cabinet", "수납장", "장식장", "서재", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 클래식 수납장 GLB." },
  { id: "tea_set_01", slug: "polyhaven-tea-set-01", file: "tea_set_01.glb", label: "클래식 다기 세트 · Poly Haven", keywords: ["tea", "다기", "찻잔", "카페", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 클래식 다기 세트 GLB." },
  { id: "treasure_chest", slug: "polyhaven-treasure-chest", file: "treasure_chest.glb", label: "금속 장식 보물상자 · Poly Haven", keywords: ["chest", "treasure", "보물상자", "판타지", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 보물상자 GLB." },
  { id: "street_lamp_01", slug: "polyhaven-street-lamp-01", file: "street_lamp_01.glb", label: "클래식 가로등 · Poly Haven", keywords: ["street", "lamp", "가로등", "거리", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 클래식 가로등 GLB." },
  { id: "potted_plant_02", slug: "polyhaven-potted-plant-02", file: "potted_plant_02.glb", label: "대형 실내 관엽 화분 · Poly Haven", keywords: ["plant", "화분", "식물", "인테리어", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 대형 관엽 화분 GLB." },
  { id: "rock_moss_set_01", slug: "polyhaven-rock-moss-set-01", file: "rock_moss_set_01.glb", label: "황갈색 이끼 바위 세트 · Poly Haven", keywords: ["rock", "moss", "바위", "이끼", "자연", "polyhaven", "pbr"], hint: "Poly Haven CC0 2K PBR 이끼 바위 세트 GLB." },
] as const);

/** Curated Kenney CC0 blockout architecture, vehicles, and props (12 GLBs + rendered PNG previews). */
const KENNEY_BLOCKOUT_SCENE_PROP_INDEX = Object.freeze([
  { id: "city_building_a", assetId: "kenney-city-commercial-building-a", path: "assets/kenney-city-commercial/building-a.glb", label: "도심 상업 빌딩 A · Kenney", keywords: ["building", "city", "빌딩", "상가", "건축", "kenney", "blockout"], hint: "Kenney CC0 도심 상업 빌딩 블록아웃 GLB." },
  { id: "suburban_house_a", assetId: "kenney-suburban-building-type-a", path: "assets/kenney-suburban/building-type-a.glb", label: "교외 단독주택 A · Kenney", keywords: ["house", "suburban", "주택", "교외", "건축", "kenney", "blockout"], hint: "Kenney CC0 교외 단독주택 블록아웃 GLB." },
  { id: "roads_traffic_light", assetId: "kenney-roads-traffic-light", path: "assets/kenney-roads/traffic-light.glb", label: "교차로 신호등 · Kenney", keywords: ["traffic", "light", "신호등", "도로", "거리", "kenney", "blockout"], hint: "Kenney CC0 교차로 신호등 블록아웃 GLB." },
  { id: "roads_dumpster", assetId: "kenney-roads-dumpster", path: "assets/kenney-roads/dumpster.glb", label: "대형 쓰레기 수거함 · Kenney", keywords: ["dumpster", "수거함", "골목", "거리", "kenney", "blockout"], hint: "Kenney CC0 대형 쓰레기 수거함 블록아웃 GLB." },
  { id: "building_stairs_open", assetId: "kenney-building-stairs-open", path: "assets/kenney-building/stairs-open.glb", label: "오픈형 모듈 계단 · Kenney", keywords: ["stairs", "계단", "모듈", "건축", "kenney", "blockout"], hint: "Kenney CC0 오픈형 모듈 계단 블록아웃 GLB." },
  { id: "furniture_bed_bunk", assetId: "kenney-furniture-bed-bunk", path: "assets/kenney-furniture/bed-bunk.glb", label: "기숙사 2층 침대 · Kenney", keywords: ["bunk", "bed", "침대", "기숙사", "가구", "kenney", "blockout"], hint: "Kenney CC0 2층 침대 블록아웃 GLB." },
  { id: "furniture_fridge_large", assetId: "kenney-furniture-kitchen-fridge-large", path: "assets/kenney-furniture/kitchen-fridge-large.glb", label: "양문형 대형 냉장고 · Kenney", keywords: ["fridge", "냉장고", "주방", "가구", "kenney", "blockout"], hint: "Kenney CC0 대형 냉장고 블록아웃 GLB." },
  { id: "food_cake_birthday", assetId: "kenney-food-cake-birthday", path: "assets/kenney-food/cake-birthday.glb", label: "생일 축하 케이크 · Kenney", keywords: ["cake", "birthday", "케이크", "디저트", "kenney", "blockout"], hint: "Kenney CC0 생일 케이크 블록아웃 GLB." },
  { id: "nature_bridge_stone", assetId: "kenney-nature-bridge-stone", path: "assets/kenney-nature/bridge-stone.glb", label: "아치형 개울 돌다리 · Kenney", keywords: ["bridge", "stone", "돌다리", "다리", "자연", "kenney", "blockout"], hint: "Kenney CC0 아치형 돌다리 블록아웃 GLB." },
  { id: "survival_tent_canvas", assetId: "kenney-survival-tent-canvas", path: "assets/kenney-survival/tent-canvas.glb", label: "야영 캔버스 텐트 · Kenney", keywords: ["tent", "camp", "텐트", "야영", "캠핑", "kenney", "blockout"], hint: "Kenney CC0 야영 캔버스 텐트 블록아웃 GLB." },
  { id: "watercraft_boat_house_a", assetId: "kenney-watercraft-boat-house-a", path: "assets/kenney-watercraft/boat-house-a.glb", label: "수상 하우스보트 A · Kenney", keywords: ["boat", "houseboat", "보트", "선박", "항구", "kenney", "blockout"], hint: "Kenney CC0 수상 하우스보트 블록아웃 GLB." },
  { id: "watercraft_boat_sail_a", assetId: "kenney-watercraft-boat-sail-a", path: "assets/kenney-watercraft/boat-sail-a.glb", label: "항구 돛단배 범선 A · Kenney", keywords: ["sail", "ship", "범선", "돛단배", "항구", "kenney", "blockout"], hint: "Kenney CC0 항구 범선 블록아웃 GLB." },
] as const);

// BG3D 런타임을 불러오기 전에 요소 패널에서 보여 줄 웹툰 배경 세트.
const WEBTOON_ENVIRONMENT_INDEX = [
  { version: "v1", slug: "kr_highschool_classroom_corridor", label: "고등학교 교실과 복도", family: "scene-interior", keywords: ["학교", "학원물", "칠판"] },
  { version: "v1", slug: "kr_atelier_cafe_interior", label: "아틀리에 카페", family: "scene-interior", keywords: ["카페", "커피", "로맨스"] },
  { version: "v1", slug: "kr_seoul_alley_street_hero", label: "서울 도심 골목", family: "scene-urban", keywords: ["길", "거리", "상가"] },
  { version: "v2", slug: "kr_modern_office_suite", label: "현대 오피스와 회의실", family: "scene-interior", keywords: ["회사", "사무실", "오피스물"] },
  { version: "v2", slug: "kr_hospital_ward_corridor", label: "병동 복도와 간호사실", family: "scene-interior", keywords: ["병원", "병실", "메디컬"] },
  { version: "v2", slug: "kr_seoul_subway_train_platform", label: "서울 지하철과 승강장", family: "scene-urban", keywords: ["역", "출퇴근", "전철"] },
] as const;

/** Lightweight scene-template index (mirrors BG_SCENE_TEMPLATES labels; Three-free). */
const SCENE_TEMPLATE_INDEX = Object.freeze([
  { id: "classroom", category: "interior", label: "교실", keywords: ["school", "학교", "칠판"] },
  { id: "cafe", category: "interior", label: "카페", keywords: ["coffee", "카페", "테이블"] },
  { id: "office", category: "interior", label: "오피스", keywords: ["office", "회사", "책상"] },
  { id: "bedroom", category: "interior", label: "침실", keywords: ["bed", "방", "침대"] },
  { id: "hospital_room", category: "interior", label: "병실", keywords: ["hospital", "병원"] },
  { id: "convenience_store", category: "interior", label: "편의점", keywords: ["store", "편의점"] },
  { id: "magical_academy_classroom", category: "interior", label: "마법 아카데미 강당 교실", keywords: ["fantasy", "마법", "학원"] },
  { id: "modern_hospital_room", category: "interior", label: "모던 병원 진료실", keywords: ["clinic", "진료"] },
  { id: "street_avenue", category: "urban", label: "거리", keywords: ["street", "길", "도시"] },
  { id: "residential_alley", category: "urban", label: "골목길", keywords: ["alley", "골목"] },
  { id: "crosswalk", category: "urban", label: "횡단보도", keywords: ["crosswalk", "신호"] },
  { id: "station_plaza", category: "urban", label: "역 앞 광장", keywords: ["station", "역"] },
  { id: "construction_site", category: "urban", label: "공사장", keywords: ["construction", "공사"] },
  { id: "rooftop", category: "urban", label: "옥상", keywords: ["rooftop", "옥상"] },
  { id: "post_apocalyptic_ruins", category: "urban", label: "폐허 아포칼립스 거점", keywords: ["ruins", "폐허"] },
  { id: "space_station_bridge", category: "urban", label: "SF 우주선 함교", keywords: ["space", "우주", "sf"] },
  { id: "park_plaza", category: "nature", label: "공원", keywords: ["park", "공원"] },
  { id: "backyard_garden", category: "nature", label: "정원", keywords: ["garden", "정원"] },
  { id: "beach", category: "nature", label: "해변", keywords: ["beach", "바다"] },
  { id: "forest_path", category: "nature", label: "숲길", keywords: ["forest", "숲"] },
  { id: "shrine_yard", category: "nature", label: "사당 마당", keywords: ["shrine", "사당"] },
  { id: "ancient_palace", category: "nature", label: "고풍 전통 궁궐 사당", keywords: ["palace", "궁"] },
  { id: "fantasy_dungeon_hall", category: "nature", label: "판타지 던전 알현실", keywords: ["dungeon", "던전"] },
  { id: "fantasy_tavern", category: "interior", label: "판타지 여관", keywords: ["fantasy", "tavern", "여관", "주점"] },
] as const);

const SCENE_FAMILY: Record<string, StudioObjectInsertFamily> = {
  interior: "scene-interior",
  urban: "scene-urban",
  nature: "scene-nature",
};

const SCENE_FAMILY_LABEL: Record<StudioObjectInsertFamily, string> = {
  primitive: "기본 입체",
  "scene-furniture": "배경 가구·소품",
  "scene-free-prop": "자유 배치 소품",
  "prop-hand": "손 소품",
  "prop-head": "머리 소품",
  "prop-body": "몸 소품",
  "scene-interior": "실내 씬",
  "scene-urban": "거리·도시 씬",
  "scene-nature": "자연·판타지 씬",
};

const PROP_FAMILY: Record<PropCategory, StudioObjectInsertFamily> = {
  hand: "prop-hand",
  head: "prop-head",
  body: "prop-body",
};

function normalizeQuery(query: string): string {
  return query.trim().toLocaleLowerCase("ko-KR");
}

function matchesQuery(
  item: StudioObjectInsertItem,
  normalized: string,
): boolean {
  if (!normalized) return true;
  if (item.label.toLocaleLowerCase("ko-KR").includes(normalized)) return true;
  if (item.sourceId.toLocaleLowerCase("ko-KR").includes(normalized)) return true;
  if (item.familyLabel.toLocaleLowerCase("ko-KR").includes(normalized)) return true;
  if (item.hint?.toLocaleLowerCase("ko-KR").includes(normalized)) return true;
  return item.keywords.some((keyword) =>
    keyword.toLocaleLowerCase("ko-KR").includes(normalized),
  );
}

/** 요소 ID와 개정판을 보존하면서, 등록된 장면 모델과 파일이 일치하는 항목만 독립 배치로 연결한다. */
function routeSceneProps(
  props: readonly StudioObjectInsertItem[],
  furniture: readonly StudioObjectInsertItem[],
): readonly StudioObjectInsertItem[] {
  const sources = new Map<string, {
    asset: StudioBg3dEssentialAssetEntry;
    family: "scene-furniture" | "scene-free-prop";
  }>();
  for (const original of listStudioBg3dEssentialAssetsByCategory("original-scene-prop-3d")) {
    const asset = resolveStudioBg3dRefinedV8PropCounterpart(original) ?? original;
    if (!isStudioPropModelSelectable(asset.glbUrl)) continue;
    sources.set(asset.glbUrl, { asset, family: original.mount === "floor" ? "scene-furniture" : "scene-free-prop" });
  }
  // 기존 배경 가구를 우선하고 동일한 GLB에는 추가 진입점을 만들지 않는다.
  const registered = furniture.map((item) => {
    if (!item.assetUrl) return item;
    const source = sources.get(item.assetUrl);
    sources.delete(item.assetUrl);
    return source && source.family === item.family && source.asset.license === item.assetLicense
      ? Object.freeze({ ...item, sceneProp: source.asset })
      : item;
  });
  const independent = props.map((item) => {
    if (!item.assetUrl || !isStudioSceneOnlyProp(item.sourceId)) return item;
    const source = sources.get(item.assetUrl);
    if (!source) return item;
    sources.delete(item.assetUrl);
    const { asset, family } = source;
    return Object.freeze({
      ...item,
      kind: "bg3d-scene-prop" as const,
      openTarget: "bg3d-editor" as const,
      family,
      familyLabel: SCENE_FAMILY_LABEL[family],
      keywords: Object.freeze([item.sourceId, item.label, ...asset.tags, "소품", "배경", "3d"]),
      hint: family === "scene-furniture"
        ? "3D 배경의 바닥에 놓고 인물과 따로 움직일 수 있어요."
        : "3D 배경에서 높이와 위치를 자유롭게 바꿀 수 있어요.",
      sceneProp: asset,
      assetLicense: asset.license,
    });
  });
  return [...registered, ...independent];
}

function buildCatalog(): readonly StudioObjectInsertItem[] {
  const primitives = (Object.keys(PRIMITIVE_DEFS) as BgPrimitiveKind[]).map(
    (kind) => {
      const def = PRIMITIVE_DEFS[kind];
      return Object.freeze({
        id: `obj-prim-${kind}`,
        kind: "bg3d-primitive" as const,
        sourceId: kind,
        label: def.label,
        family: "primitive" as const,
        familyLabel: SCENE_FAMILY_LABEL.primitive,
        keywords: Object.freeze([kind, def.label, "3d", "입체", "primitive"]),
        hint: "BG3D 장면에 블록아웃 도형을 놓아요.",
        openTarget: "bg3d-editor" as const,
        defaultWidth: 320,
        defaultHeight: 320,
      });
    },
  );

  const props = VRM_PROPS.map((prop) => {
    const family = PROP_FAMILY[prop.category];
    const assetUrl = prop.geometrySource.kind === "gltf" ? prop.geometrySource.url : undefined;
    const clip = getStudioVrmHairClip(prop.id);
    const thumbnailUrl = clip?.thumbnailUrl ?? (assetUrl?.startsWith("/assets/3d/refined-v8/")
      ? `/assets/3d/refined-v8/thumbnails/${assetUrl.slice("/assets/3d/refined-v8/".length, -".glb".length)}.png`
      : undefined);
    return Object.freeze({
      id: `obj-prop-${prop.id}`,
      kind: "vrm-prop" as const,
      sourceId: prop.id,
      label: prop.label,
      family,
      familyLabel: PROP_CATEGORY_LABELS[prop.category],
      keywords: Object.freeze([
        prop.id,
        prop.label,
        ...(clip ? [clip.labelEn, ...clip.keywords] : []),
        prop.category,
        PROP_CATEGORY_LABELS[prop.category],
        "소품",
        "prop",
        "3d",
      ]),
      hint: prop.hint,
      openTarget: "vrm-poser" as const,
      defaultWidth: 280,
      defaultHeight: 280,
      ...(assetUrl ? { assetUrl } : {}),
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
      ...(isAiGeneratedVrmPropId(prop.id) ? { aiGenerated: true as const } : {}),
    });
  });

  const environments = WEBTOON_ENVIRONMENT_INDEX.map(({ version, slug, label, family, keywords }) => {
    const base = `/assets/3d/environments/hero-${version}`;
    const modelId = `ts-bg3d-hero-${version}-${slug}-desktop${version === "v1" ? "-material-restored" : ""}`;
    return Object.freeze({
      id: `obj-environment-${slug}`, sourceId: modelId, bundledEnvironmentId: modelId,
      kind: "bg3d-scene-prop" as const, openTarget: "bg3d-editor" as const,
      label, family, familyLabel: SCENE_FAMILY_LABEL[family],
      keywords: Object.freeze([slug, ...keywords, "웹툰", "배경", "3d"]),
      hint: null, defaultWidth: 720, defaultHeight: 480, assetLicense: "CC0-1.0" as const,
      assetUrl: version === "v1" ? `${base}/material-restored/${slug}.glb` : `${base}/${slug}/desktop.glb`,
      thumbnailUrl: version === "v1" ? `${base}/thumbnails/${slug}.png` : `${base}/${slug}/thumbnail.png`,
    });
  });

  const scenes = SCENE_TEMPLATE_INDEX.map((template) => {
    const family = SCENE_FAMILY[template.category] ?? "scene-interior";
    return Object.freeze({
      id: `obj-scene-${template.id}`,
      kind: "bg3d-scene-template" as const,
      sourceId: template.id,
      label: template.label,
      family,
      familyLabel: SCENE_FAMILY_LABEL[family],
      keywords: Object.freeze([
        template.id,
        template.label,
        template.category,
        ...template.keywords,
        "씬",
        "배경",
        "3d",
        "template",
      ]),
      hint: "BG3D 씬 템플릿을 한 번에 배치해요.",
      openTarget: "bg3d-templates" as const,
      defaultWidth: 720,
      defaultHeight: 480,
      thumbnailUrl: `/assets/studio/scene-template-previews/${template.id}.webp`,
    });
  });

  const sceneFurniture = [
    ...REFINED_V8_SCENE_FURNITURE_INDEX.map((item) =>
      Object.freeze({
        id: `obj-furniture-${item.id}_v8`,
        kind: "bg3d-scene-prop" as const,
        sourceId: `${item.id}_v8`,
        label: item.label,
        family: "scene-furniture" as const,
        familyLabel: SCENE_FAMILY_LABEL["scene-furniture"],
        keywords: Object.freeze([
          item.id,
          `${item.id}_v8`,
          item.label,
          ...item.keywords,
          "가구",
          "소품",
          "배경",
          "3d",
        ]),
        hint: item.hint,
        openTarget: "bg3d-editor" as const,
        defaultWidth: 360,
        defaultHeight: 360,
        assetLicense: "CC0-1.0" as const,
        assetUrl: `/assets/3d/refined-v8/${item.id}.glb`,
        thumbnailUrl: `/assets/3d/refined-v8/thumbnails/${item.id}.png`,
      }),
    ),
    ...CREATOR_ESSENTIALS_SCENE_PROP_INDEX.map((item) =>
      Object.freeze({
        id: `obj-furniture-ce_${item.id}`,
        kind: "bg3d-scene-prop" as const,
        sourceId: `ce_${item.id}`,
        label: item.label,
        family: "scene-furniture" as const,
        familyLabel: SCENE_FAMILY_LABEL["scene-furniture"],
        keywords: Object.freeze([
          item.id,
          `ce_${item.id}`,
          item.label,
          ...item.keywords,
          "가구",
          "소품",
          "배경",
          "3d",
        ]),
        hint: item.hint,
        openTarget: "bg3d-editor" as const,
        defaultWidth: 360,
        defaultHeight: 360,
        assetLicense: "CC0-1.0" as const,
        assetUrl: `/creator-essentials/prop-${item.id}.glb`,
        thumbnailUrl: `/creator-essentials/prop-${item.id}.preview.png`,
      }),
    ),
    ...POLYHAVEN_SCENE_PROP_INDEX.map((item) =>
      Object.freeze({
        id: `obj-furniture-ph_${item.id}`,
        kind: "bg3d-scene-prop" as const,
        sourceId: `ph_${item.id}`,
        ...("ceilingHeightMetres" in item ? { ceilingHeightMetres: item.ceilingHeightMetres } : {}),
        label: item.label,
        family: "scene-furniture" as const,
        familyLabel: SCENE_FAMILY_LABEL["scene-furniture"],
        keywords: Object.freeze([
          item.id,
          `ph_${item.id}`,
          item.slug,
          item.label,
          ...item.keywords,
          "가구",
          "소품",
          "배경",
          "3d",
        ]),
        hint: item.hint,
        openTarget: "bg3d-editor" as const,
        defaultWidth: 360,
        defaultHeight: 360,
        assetLicense: "CC0-1.0" as const,
        assetUrl: `/assets/studio/cc0-20260906/assets/${item.slug}/${item.file}`,
        thumbnailUrl: `/assets/studio/cc0-20260906/previews/${item.slug}.png`,
      }),
    ),
    ...KENNEY_BLOCKOUT_SCENE_PROP_INDEX.map((item) =>
      Object.freeze({
        id: `obj-furniture-kn_${item.id}`,
        blockout: true,
        kind: "bg3d-scene-prop" as const,
        sourceId: `kn_${item.id}`,
        label: item.label,
        family: "scene-furniture" as const,
        familyLabel: SCENE_FAMILY_LABEL["scene-furniture"],
        keywords: Object.freeze([
          item.id,
          `kn_${item.id}`,
          item.assetId,
          item.label,
          ...item.keywords,
          "블록아웃",
          "가구",
          "소품",
          "배경",
          "3d",
        ]),
        hint: item.hint,
        openTarget: "bg3d-editor" as const,
        defaultWidth: 360,
        defaultHeight: 360,
        assetLicense: "CC0-1.0" as const,
        assetUrl: `/assets/studio/cc0-20260906/${item.path}`,
        thumbnailUrl: `/assets/studio/cc0-20260906/previews/${item.assetId}.png`,
      }),
    ),
  ];

  return Object.freeze([...environments, ...routeSceneProps(props, sceneFurniture), ...scenes, ...primitives]);
}

let cachedCatalog: readonly StudioObjectInsertItem[] | null = null;

function registeredObjectInsertItems(): readonly StudioObjectInsertItem[] {
  if (!cachedCatalog) cachedCatalog = buildCatalog();
  return cachedCatalog;
}

function isSelectableInsertItem(item: StudioObjectInsertItem): boolean {
  return item.kind !== "vrm-prop"
    || (!isStudioSceneOnlyProp(item.sourceId) && isCurrentStudioVrmPropSelectable(item.sourceId));
}

let manuscriptCatalog: readonly StudioObjectInsertItem[] | null = null;

export function listStudioObjectInsertItems(): readonly StudioObjectInsertItem[] {
  manuscriptCatalog ??= Object.freeze(registeredObjectInsertItems().filter((item) => !item.blockout && isSelectableInsertItem(item)));
  return manuscriptCatalog;
}

export function listStudioObjectInsertFamilies(): readonly {
  readonly id: StudioObjectInsertFamily;
  readonly label: string;
  readonly count: number;
}[] {
  const items = listStudioObjectInsertItems();
  const counts = new Map<StudioObjectInsertFamily, number>();
  for (const item of items) {
    counts.set(item.family, (counts.get(item.family) ?? 0) + 1);
  }
  return Object.freeze(
    (Object.keys(SCENE_FAMILY_LABEL) as StudioObjectInsertFamily[]).map(
      (id) =>
        Object.freeze({
          id,
          label: SCENE_FAMILY_LABEL[id],
          count: counts.get(id) ?? 0,
        }),
    ),
  );
}

export function findStudioObjectInsertItem(
  id: string,
): StudioObjectInsertItem | null {
  const trimmed = typeof id === "string" ? id.trim() : "";
  if (!trimmed) return null;
  return registeredObjectInsertItems().find((item) => item.id === trimmed) ?? null;
}

/** 클릭·드롭의 ID를 등록된 원본과 대조한다. 검색에서 숨긴 기존 에셋도 다시 열 수 있다. */
export function findStudioBg3dModelInsertBySourceId(sourceId: string): StudioObjectInsertItem | null {
  // 이전 메뉴 링크도 새 삽입은 복원본을 쓴다. 원고 복원은 BG3D 원본 resolver가 담당한다.
  const insertId = sourceId.startsWith("ts-bg3d-hero-v1-") && sourceId.endsWith("-desktop")
    ? `${sourceId}-material-restored` : sourceId;
  return registeredObjectInsertItems().find((item) => item.kind === "bg3d-scene-prop"
    && item.openTarget === "bg3d-editor" && item.sourceId === insertId) ?? null;
}

export function filterStudioObjectInsertItems(input: {
  readonly query?: string;
  readonly family?: StudioObjectInsertFamily | "all" | null;
  readonly kind?: StudioObjectInsertKind | "all" | null;
  readonly limit?: number;
}): readonly StudioObjectInsertItem[] {
  const normalized = normalizeQuery(input.query ?? "");
  const family = input.family && input.family !== "all" ? input.family : null;
  const kind = input.kind && input.kind !== "all" ? input.kind : null;
  const limit = Math.max(
    1,
    Math.min(500, Math.floor(input.limit ?? 120)),
  );
  const out: StudioObjectInsertItem[] = [];
  const candidates = /kenney|blockout|블록아웃/u.test(normalized)
    ? registeredObjectInsertItems().filter(isSelectableInsertItem)
    : listStudioObjectInsertItems();
  for (const item of candidates) {
    if (family && item.family !== family) continue;
    if (kind && item.kind !== kind) continue;
    if (!matchesQuery(item, normalized)) continue;
    out.push(item);
    if (out.length >= limit) break;
  }
  return Object.freeze(out);
}

/**
 * Plan a document-space insert plate + tool open target for a catalog item.
 * Mirrors Canva "click element → drop on canvas" without inventing geometry.
 */
export function planStudioObjectInsertPlacement(input: {
  readonly itemId: string;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly existingCount?: number;
  readonly anchorX?: number;
  readonly anchorY?: number;
}): StudioObjectInsertPlacementPlan | null {
  const item = findStudioObjectInsertItem(input.itemId);
  if (!item || !isSelectableInsertItem(item)) return null;
  const canvasW = Math.max(64, input.canvasWidth);
  const canvasH = Math.max(64, input.canvasHeight);
  const existing = Math.max(0, Math.floor(input.existingCount ?? 0));
  const width = Math.min(item.defaultWidth, canvasW * 0.55);
  const height = Math.min(item.defaultHeight, canvasH * 0.55);
  const jitter = (existing % 5) * 24;
  const fallbackX = (canvasW - width) / 2 + jitter;
  const fallbackY = (canvasH - height) / 2 + (existing % 3) * 18;
  const x = Number.isFinite(input.anchorX)
    ? Math.min(canvasW - width, Math.max(0, input.anchorX! - width / 2))
    : Math.max(0, fallbackX);
  const y = Number.isFinite(input.anchorY)
    ? Math.min(canvasH - height, Math.max(0, input.anchorY! - height / 2))
    : Math.max(0, fallbackY);
  return Object.freeze({
    itemId: item.id,
    openTarget: item.openTarget,
    sourceId: item.sourceId,
    x,
    y,
    width,
    height,
    existingCountHint: existing,
  });
}
