/**
 * 단일 통합 3D 스테이지용 캐릭터(VRM)·포즈 마네킹·필수 가구 소품 카탈로그.
 *
 * 배경과 캐릭터가 분리된 모달에서 따로 놀지 않고, 동일한 Three.js 월드 좌표계(Y=0 바닥 기준)에
 * 즉시 소환·배치·변형·포즈 조정되도록 검증된 1st-party 번들 경로만 수록한다.
 */

import { editions } from "../../../../public/vrm/toonstudio-hero-v1/manifest.json";
import { resolveBundledVrmDisplayName } from "../vrm/studio-vrm-display-name";
import {
  STUDIO_VRM_HERO_MANUSCRIPT_SAMPLES,
  STUDIO_VRM_HERO_V1_ENTRIES,
} from "../vrm/studio-vrm-hero-catalog-entries";
import { isStudioVrmProductionCatalogEntry } from "../vrm/studio-vrm-production-catalog";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";
import { STAGE_TABLE_PROPS } from "./studio-stage-table-props";
import { WORKSHOP_CAST, WORKSHOP_SEAT } from "./studio-stage-workshop";
import type { SampleVrm } from "../vrm/vrm-library";

export type StudioStageActorKind = "vrm-character" | "rigged-character" | "pose-mannequin" | "stage-prop";

export interface StudioStageActorCatalogEntry {
  readonly id: string;
  readonly kind: StudioStageActorKind;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly assetUrl: string;
  /** 정규화하기 전 원본 바이너리의 길이와 SHA-256(16진수). */
  readonly byteLength: number;
  readonly sha256: string;
  readonly rightsLicenseTier: "CC0-1.0" | "VRM Public License 1.0" | "paid-api-commercial" | "CC BY 4.0";
  readonly attribution?: string;
  readonly sourceUrl?: string;
  readonly licenseUrl?: string;
  readonly thumbnailUrl?: string;
  /** 기본 등신대/신장 목표(미터). 가구·소품은 null. */
  readonly defaultHeightMeters: number | null;
  /** 원본 단위 보정이 필요한 가구의 전체 높이. 인물 신장 입력란과 분리한다. */
  readonly furnitureHeightMeters?: number;
  readonly mount?: "floor" | "free";
  /** 인물 곁의 빈 공간을 확인하는 원본 치수. 바닥 경계의 대각선 길이를 반으로 나눠 cm 단위로 올림한다. 배율에는 쓰지 않는다. */
  readonly besideCast?: { readonly radiusMeters: number; readonly heightMeters: number; readonly liftMeters?: number };
  /** 파일 가져오기가 없는 호스트에서 쓸 실제 복합 도형 프리셋 ID. */
  readonly compositePresetId?: string;
  /** 필수 GLB 카탈로그 ID와 매칭되는 경우 지정 */
  readonly essentialCatalogId?: string;
}

/** 원고와 같은 ID를 사용한다. 파생 판본은 원본의 키·장르만 공유하고 파일 검증값은 따로 읽는다. */
function stageWebtoonCharacter(sample: SampleVrm): StudioStageActorCatalogEntry {
  const edition = editions.find((item) => item.modelId === sample.id);
  const source = STUDIO_VRM_HERO_V1_ENTRIES.find((item) => item.sampleVrm.id === (edition?.sourceId ?? sample.id));
  if (!source?.contentHash || source.deliveryStatus !== "verified-on-disk"
    || (edition && (edition.license !== source.rightsBom.licenseId
      || source.contentHash !== `sha256:${edition.sourceSha256}` || !sample.url.endsWith(`/${edition.file}`)))) {
    throw new Error(`웹툰 인물 원본 정보가 일치하지 않습니다. ${sample.id}`);
  }
  return Object.freeze({
    id: sample.id,
    kind: "vrm-character",
    labelKo: sample.name,
    labelEn: resolveBundledVrmDisplayName(sample.id, sample.name, "en"),
    badgeKo: source.genreKo,
    badgeEn: "VRM · CC0",
    summaryKo: source.summaryKo,
    summaryEn: `Webtoon character · ${Math.round(source.heightM * 100)} cm`,
    assetUrl: sample.url,
    byteLength: edition?.byteSize ?? source.byteSize,
    sha256: edition?.sha256 ?? source.contentHash.slice("sha256:".length),
    rightsLicenseTier: source.rightsBom.licenseId,
    ...(sample.thumbnailUrl ? { thumbnailUrl: sample.thumbnailUrl } : {}),
    defaultHeightMeters: source.heightM,
  });
}

const bundledStageCharacters: readonly StudioStageActorCatalogEntry[] = Object.freeze([
  {
    id: "stage-vrm-lumi",
    kind: "vrm-character",
    labelKo: "루미 (기본 주인공)",
    labelEn: "Lumi (Lead Heroine)",
    badgeKo: "전신 관절 · 표정",
    badgeEn: "Full Rig · Expressions",
    summaryKo: "전신 관절 포즈와 감정 표정 블렌드셰이프를 모두 지원하는 대표 주인공",
    summaryEn: "Lead character with full humanoid joints and facial expression morphs",
    assetUrl: "/vrm/sample.vrm",
    byteLength: 10_776_032,
    sha256: "12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2",
    rightsLicenseTier: "VRM Public License 1.0",
    thumbnailUrl: "/assets/3d/characters/thumbnails/refined-v2/sample-vrm.png",
    defaultHeightMeters: 1.66,
  },
  {
    id: "stage-vrm-erika",
    kind: "vrm-character",
    labelKo: "에리카 (경량 현대극)",
    labelEn: "Erika (Modern Drama)",
    badgeKo: "초고속 · 전신 관절",
    badgeEn: "Fast · Full Rig",
    summaryKo: "다인원 투샷·군중 장면에 부담 없는 1.5MB 경량 리깅 캐릭터",
    summaryEn: "Lightweight 1.5MB rigged character ideal for multi-actor scenes",
    assetUrl: "/vrm/Erika.vrm",
    byteLength: 1_548_672,
    sha256: "ac2030d23c791065e5cd596e251257269bc55b8c76b29a6ebf183bcfe8c7c1f7",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/assets/3d/characters/thumbnails/refined-v2/erika.png",
    defaultHeightMeters: 1.68,
  },
  {
    id: "stage-vrm-robert",
    kind: "vrm-character",
    labelKo: "로버트 (남성 주연)",
    labelEn: "Robert (Male Lead)",
    badgeKo: "남성 체형 · 관절",
    badgeEn: "Male Build · Rigged",
    summaryKo: "오피스·스릴러·학원물 대화 투샷의 신장차 연출에 적합한 남성 캐릭터",
    summaryEn: "Male lead proportioned for two-shot height contrast in webtoon cuts",
    assetUrl: "/vrm/Robert.vrm",
    byteLength: 1_656_464,
    sha256: "5e3edaf330577ee4c3f6440b8989af3722e7c800bb90eb037f1c05cdfe61fd7c",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/assets/3d/characters/thumbnails/refined-v2/robert.png",
    defaultHeightMeters: 1.82,
  },
  {
    id: "stage-vrm-shion",
    kind: "vrm-character",
    labelKo: "시온 (학원·청춘)",
    labelEn: "Shion (School Youth)",
    badgeKo: "교실·일상 특화",
    badgeEn: "School & Slice-of-Life",
    summaryKo: "교실·복도·옥상 배경과 자연스럽게 어울리는 학원물 캐릭터",
    summaryEn: "School-themed character suited for classroom, hallway, and rooftop sets",
    assetUrl: "/vrm/Sendagaya_Shibu.vrm",
    byteLength: 17_049_284,
    sha256: "d5f5b72236b5e3225d452c2bdb6d3b63f09263fb377400f18fa451b2091fe82d",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/assets/3d/characters/thumbnails/refined-v2/shion.png",
    defaultHeightMeters: 1.64,
  },
  {
    id: "stage-vrm-rose",
    kind: "vrm-character",
    labelKo: "로즈 (로맨스·드라마)",
    labelEn: "Rose (Romance Lead)",
    badgeKo: "전신 관절",
    badgeEn: "Full Rig",
    summaryKo: "카페·거실·거리 데이트 컷 연출에 어울리는 로맨스 캐릭터",
    summaryEn: "Romance character tailored for cafe, living room, and street cuts",
    assetUrl: "/vrm/Rose.vrm",
    byteLength: 2_400_964,
    sha256: "8e44e5638ffdf935e5d6fa990aa6cba428269f342f2db024c2961ee286a41e5f",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/assets/3d/characters/thumbnails/refined-v2/rose.png",
    defaultHeightMeters: 1.67,
  },
  {
    id: "stage-vrm-orion",
    kind: "vrm-character",
    labelKo: "오리온 (SF·액션)",
    labelEn: "Orion (Sci-Fi Action)",
    badgeKo: "액션 구도용",
    badgeEn: "Action Framing",
    summaryKo: "광각 액션·SF·판타지 전투 투시 가이드에 강한 메카닉 체형",
    summaryEn: "Action-ready silhouette for wide-angle foreshortening and sci-fi scenes",
    assetUrl: "/vrm/Avatar_Orion.vrm",
    byteLength: 2_893_304,
    sha256: "32712a4aad9e83c0b2f86840ce54f1235fb9d133c5a6e7d6c5b653badc62fbb7",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/assets/3d/characters/thumbnails/refined-v2/orion.png",
    defaultHeightMeters: 1.85,
  },
]);

const webtoonStageCharacters = STUDIO_VRM_HERO_MANUSCRIPT_SAMPLES.map(stageWebtoonCharacter);

export const STUDIO_STAGE_VRM_WEBTOON_CAST = Object.freeze(
  webtoonStageCharacters.filter(entry => isStudioVrmProductionCatalogEntry(entry.id)),
);

export const STUDIO_STAGE_VRM_CHARACTER_CATALOG: readonly StudioStageActorCatalogEntry[] = Object.freeze([
  ...STUDIO_STAGE_VRM_WEBTOON_CAST,
  ...bundledStageCharacters.filter((entry) => isStudioVrmProductionCatalogEntry(
    entry.id === "stage-vrm-lumi" ? "sample-vrm" : entry.id.slice("stage-vrm-".length),
  )),
]);

export const STUDIO_STAGE_POSE_MANNEQUIN_CATALOG: readonly StudioStageActorCatalogEntry[] = Object.freeze([
  {
    id: "stage-pose-neutral",
    kind: "pose-mannequin",
    labelKo: "기본 서기 데생 인형",
    labelEn: "Standing Neutral Mannequin",
    badgeKo: "등신대 기준",
    badgeEn: "Scale Reference",
    summaryKo: "공간 천장고·문 높이·카메라 눈높이를 즉시 가늠하는 표준 인체 마네킹",
    summaryEn: "Standard human scale reference for room proportions and eye-level camera",
    assetUrl: "/creator-essentials/pose-neutral-3d.glb",
    byteLength: 10_764,
    sha256: "70a9c43ba6952637c676648cd5a79a458965c05d9741f34650e08e0b47eb2426",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "pose-neutral-3d",
    defaultHeightMeters: 1.72,
  },
  {
    id: "stage-pose-desk-seated",
    kind: "pose-mannequin",
    labelKo: "책상 착석 포즈 (74cm)",
    labelEn: "Desk Seated Pose (74cm)",
    badgeKo: "의자·책상 맞춤",
    badgeEn: "74cm Desk Fit",
    summaryKo: "교실·오피스·카페 책상(높이 74cm)에 바로 앉혀 구도를 잡는 착석 마네킹",
    summaryEn: "Seated pose calibrated to standard 74cm desks and chairs",
    assetUrl: "/studio-assets/blender-vrm-pose-mannequin-v28/webtoon-vrm-pose-desk-seated-74cm-v28.glb",
    byteLength: 389_196,
    sha256: "9e371c8df34fa6fad81c7ca6fc53d1ef54ebad9104476384bdae6d3c21eeacba",
    rightsLicenseTier: "CC0-1.0",
    defaultHeightMeters: 1.35,
  },
  {
    id: "stage-pose-railing-lean",
    kind: "pose-mannequin",
    labelKo: "난간·창가 기대기 (110cm)",
    labelEn: "Railing Lean Pose (110cm)",
    badgeKo: "옥상·발코니 맞춤",
    badgeEn: "110cm Railing Fit",
    summaryKo: "옥상 난간·복도 창틀(110cm)에 자연스럽게 기대어 선 연출 마네킹",
    summaryEn: "Leaning pose calibrated for 110cm rooftop railings and window sills",
    assetUrl: "/studio-assets/blender-vrm-pose-mannequin-v28/webtoon-vrm-pose-railing-lean-110cm-v28.glb",
    byteLength: 384_820,
    sha256: "1986a864cbc67d428e836ade25e96a7b3d177bc7f05ed6e6151b06bb00c6e29e",
    rightsLicenseTier: "CC0-1.0",
    defaultHeightMeters: 1.68,
  },
  {
    id: "stage-pose-weight-shift",
    kind: "pose-mannequin",
    labelKo: "짝다리·대화 서기",
    labelEn: "Weight-Shift Dialogue",
    badgeKo: "일상 대화",
    badgeEn: "Natural Stance",
    summaryKo: "골반과 어깨 축이 자연스럽게 기울어진 웹툰 일상 대화 서기 포즈",
    summaryEn: "Contrapposto standing pose for natural dialogue scenes",
    assetUrl: "/creator-essentials/pose-weight-shift-3d.glb",
    byteLength: 10_920,
    sha256: "f09b48a3d6eebebebf23e88bf375f0b5fc9b358a921c935dda5efb50962965d0",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "pose-weight-shift-3d",
    defaultHeightMeters: 1.71,
  },
  {
    id: "stage-pose-walking",
    kind: "pose-mannequin",
    labelKo: "걷기·등장 포즈",
    labelEn: "Walking Stride",
    badgeKo: "거리·복도 이동",
    badgeEn: "Walking Motion",
    summaryKo: "복도·횡단보도·골목길을 걸어 나오는 동선 연출용 마네킹",
    summaryEn: "Mid-stride walking reference for hallways and street scenes",
    assetUrl: "/creator-essentials/pose-walking-3d.glb",
    byteLength: 11_028,
    sha256: "3c754db479b5b91c200b4b9262f9eddcf8366629adae1291c87da1b08fb87c4f",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "pose-walking-3d",
    defaultHeightMeters: 1.71,
  },
  {
    id: "stage-pose-running",
    kind: "pose-mannequin",
    labelKo: "전력 질주·추격 포즈",
    labelEn: "Sprint Action Pose",
    badgeKo: "역동 액션",
    badgeEn: "Dynamic Sprint",
    summaryKo: "18mm 광각 투시와 함께 쓰기 좋은 역동적인 질주 마네킹",
    summaryEn: "Dynamic running pose ideal for 18mm wide-angle foreshortening",
    assetUrl: "/creator-essentials/pose-running-3d.glb",
    byteLength: 11_004,
    sha256: "e8d79ebdacf37f9aebdb8c853918295d1d572d607bc26e2fb6a2650174751696",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "pose-running-3d",
    defaultHeightMeters: 1.62,
  },
]);

export const STUDIO_STAGE_QUICK_PROP_CATALOG: readonly StudioStageActorCatalogEntry[] = Object.freeze([
  {
    id: "stage-prop-school-desk",
    kind: "stage-prop",
    labelKo: "학교 책상",
    labelEn: "School Desk",
    badgeKo: "높이 76cm",
    badgeEn: "76 cm tall",
    summaryKo: "수납 선반과 가방 고리가 달린 교실 책상",
    summaryEn: "A classroom desk with a shelf and a bag hook",
    assetUrl: "/assets/3d/school_desk.glb",
    byteLength: 240_652,
    sha256: "cda558038b0a6517c1d4601b885e5addd9fe594cde27a5e505a620f8bdbfa103",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "original-3d-school-desk",
    besideCast: { radiusMeters: 0.64, heightMeters: 0.76 },
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-vending-machine",
    kind: "stage-prop",
    labelKo: "편의점 자판기",
    labelEn: "Vending Machine",
    badgeKo: "높이 약 189cm",
    badgeEn: "About 189 cm tall",
    summaryKo: "음료 진열창과 결제 패널이 있는 거리 자판기",
    summaryEn: "A street vending machine with a drink display and a payment panel",
    assetUrl: "/assets/3d/vending_machine.glb",
    byteLength: 597_336,
    sha256: "c260eec10e331561a48dd49163d3d3f8f6e6a3235e485009b86e76a07f178a9e",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "original-3d-vending-machine",
    besideCast: { radiusMeters: 0.61, heightMeters: 1.8925 },
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-neon-bench",
    kind: "stage-prop",
    labelKo: "네온 벤치",
    labelEn: "Neon Bench",
    badgeKo: "너비 192cm",
    badgeEn: "192 cm wide",
    summaryKo: "좌판 가장자리에 네온 조명이 들어오는 벤치",
    summaryEn: "A bench with a neon strip along the seat",
    assetUrl: "/assets/3d/neom_bench_prop.glb",
    byteLength: 338_756,
    sha256: "2d004cf2058df473b6dae11a35009cad4d904d1b736599bdcdf5ec2c711bd281",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "original-3d-neom-bench-prop",
    besideCast: { radiusMeters: 1.02, heightMeters: 1.014 },
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-rune-chest",
    kind: "stage-prop",
    labelKo: "마법 보물상자",
    labelEn: "Magic Chest",
    badgeKo: "너비 94cm",
    badgeEn: "94 cm wide",
    summaryKo: "금빛 띠와 파란 잠금장식이 달린 보물상자",
    summaryEn: "A treasure chest with gold bands and a blue clasp",
    assetUrl: "/assets/3d/fantasy_magic_chest.glb",
    byteLength: 238_000,
    sha256: "75eb0c927b105bac622be752e627fddcaf202cfc9689ff02f04746fc77b5ec26",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "original-3d-fantasy-magic-chest",
    besideCast: { radiusMeters: 0.61, heightMeters: 0.705 },
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-desk-set",
    kind: "stage-prop",
    labelKo: "책상·의자 세트",
    labelEn: "Desk & Chair Set",
    badgeKo: "착석 연동",
    badgeEn: "Seating Ready",
    summaryKo: "모니터와 펜 디스플레이, 작업 의자가 있는 웹툰 작업용 책상",
    summaryEn: "A creator desk with a monitor, pen display and ergonomic chair",
    assetUrl: "/studio-assets/blender-modeler-kit-v13/webtoon-creator-ergonomic-chair-desk-v13.glb",
    byteLength: 115_056,
    sha256: "5fac729377fca4089a01dd4d83277377b1aae16851667f2992f8a043c25c8756",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/studio-assets/blender-modeler-kit-v13/thumbnails/webtoon-creator-ergonomic-chair-desk-v13.png",
    compositePresetId: "prop_creator_workstation_desk",
    essentialCatalogId: "blender-modeler-kit-v13-webtoon-creator-ergonomic-chair-desk-v13",
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-cafe-table",
    kind: "stage-prop",
    labelKo: "카페 2인 테이블 세트",
    labelEn: "Cafe Table for Two",
    badgeKo: "마주 앉기",
    badgeEn: "Two-Shot Table",
    summaryKo: "두 인물이 마주 보고 대화하는 카페·식당 테이블 구성",
    summaryEn: "Table and chairs for face-to-face dialogue framing",
    assetUrl: "/assets/studio/cc0-20260906/assets/polyhaven-outdoor-table-chair-set-01/outdoor_table_chair_set_01.glb",
    byteLength: 3_198_912,
    sha256: "71c1ab88cd3da25dbc4b860ff25dd8ef3a6ee2023e3f726db7cce6e54da80669",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/assets/studio/cc0-20260906/previews/polyhaven-outdoor-table-chair-set-01.png",
    compositePresetId: "prop_table_set",
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-sofa",
    kind: "stage-prop",
    labelKo: "거실 소파",
    labelEn: "Living Room Sofa",
    badgeKo: "실내 휴식",
    badgeEn: "Lounge Prop",
    summaryKo: "원룸·거실·오피스 라운지 장면용 소파",
    summaryEn: "Sofa prop for apartment living rooms and lounges",
    assetUrl: "/assets/3d/sofa.glb",
    byteLength: 622_584,
    sha256: "473e24e1bcd0b0dfb41e0db3ace41b51d24863f2f9bdd4b4d1e36a8e0035e7ed",
    rightsLicenseTier: "CC0-1.0",
    essentialCatalogId: "original-3d-sofa",
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-bed",
    kind: "stage-prop",
    labelKo: "침대 프레임",
    labelEn: "Single Bed",
    badgeKo: "침실·병실",
    badgeEn: "Bedroom Prop",
    summaryKo: "방·기숙사·병실 컷 구도에 바로 놓는 침대",
    summaryEn: "Bed prop for bedroom, dorm, and hospital cuts",
    assetUrl: "/assets/studio/cc0-20260906/assets/kenney-furniture/bed-single.glb",
    byteLength: 18_636,
    sha256: "ca00c63f9a12da3138d902b2f5f18e0360fb6e8a5ac42ccb4bc3f185724b65d1",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/assets/studio/cc0-20260906/previews/kenney-furniture-bed-single.png",
    furnitureHeightMeters: 0.667, // 원본의 길이 1.125, 높이 0.375를 2m 싱글 침대에 맞춘다.
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-doorway",
    kind: "stage-prop",
    labelKo: "출입문 프레임",
    labelEn: "Doorway Frame",
    badgeKo: "등장·퇴장 컷",
    badgeEn: "Entrance Prop",
    summaryKo: "문을 열고 들어오거나 문틈으로 바라보는 서스펜스 구도용 문틀",
    summaryEn: "Doorway frame for entrance reveals and over-the-shoulder cuts",
    assetUrl: "/creator-essentials/prop-doorway.glb",
    byteLength: 3_448,
    sha256: "51b92c46e58c25505fe6bbf6b7b0b54e6f45c8525ff26c58715d46b0afb97a32",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/creator-essentials/prop-doorway.preview.png",
    essentialCatalogId: "prop-doorway",
    defaultHeightMeters: null,
  },
  {
    id: "stage-prop-street-lamp",
    kind: "stage-prop",
    labelKo: "거리 가로등",
    labelEn: "Street Lamp",
    badgeKo: "야간 거리",
    badgeEn: "Night Street",
    summaryKo: "야간 골목길·횡단보도 조명 연출과 잘 어울리는 가로등 소품",
    summaryEn: "Street lamp for night alley and crosswalk lighting scenes",
    assetUrl: "/creator-essentials/prop-streetlamp.glb",
    byteLength: 5_480,
    sha256: "052bf65b6f990f5a15a59e61da23db02280879dd2af932b14c982705ba704f3e",
    rightsLicenseTier: "CC0-1.0",
    thumbnailUrl: "/creator-essentials/prop-streetlamp.preview.png",
    compositePresetId: "prop_streetlamp",
    essentialCatalogId: "prop-streetlamp",
    defaultHeightMeters: null,
  },
]);

export const STUDIO_STAGE_ALL_ACTOR_ENTRIES: readonly StudioStageActorCatalogEntry[] = Object.freeze([
  ...webtoonStageCharacters,
  ...bundledStageCharacters,
  ...STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  ...STUDIO_STAGE_QUICK_PROP_CATALOG,
  ...WORKSHOP_CAST, WORKSHOP_SEAT.entry, ...STAGE_BACKDROPS.map(({ entry }) => entry), ...STAGE_TABLE_PROPS.map(({ entry }) => entry),
]);

export function findStudioStageActorCatalogEntry(
  id: string,
): StudioStageActorCatalogEntry | undefined {
  return STUDIO_STAGE_ALL_ACTOR_ENTRIES.find((entry) => entry.id === id);
}

const castIdentifiers = new Set(
  STUDIO_STAGE_ALL_ACTOR_ENTRIES.filter((entry) => entry.kind !== "stage-prop")
    .flatMap((entry) => [entry.id, entry.essentialCatalogId, entry.labelKo, entry.labelEn])
    .filter((id): id is string => Boolean(id)),
);

function stageIdentifier(value: string): string {
  return value.trim().replace(/\s+\d+$/u, "").replace(/\.(glb|vrm)$/iu, "");
}

/** 명시한 분류를 우선하고 분류 없는 저장본은 등록된 인물 ID·표시명만 인정한다. */
export function isStudioStageCastModel(
  model: { readonly id: string; readonly modelId?: string; readonly name?: string },
  classifications?: ReadonlyMap<string, string>,
): boolean {
  if (!model.id.trim() || !model.modelId?.trim()) return false;
  const key = stageIdentifier(model.modelId);
  const name = stageIdentifier(model.name ?? "");
  const nonActor = /^(?:stage-prop-|meshy-prop-|tripo-stage-|ts-bg3d-|prop-|original-3d-)/iu;
  if (nonActor.test(key)) return false;
  const classification = classifications?.get(model.modelId);
  if (classification !== undefined) return classification === "character" || classification === "creature";
  return !nonActor.test(name) && (castIdentifiers.has(key) || castIdentifiers.has(name));
}
