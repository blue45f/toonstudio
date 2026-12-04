/**
 * 단일 통합 3D 스테이지용 캐릭터(VRM)·포즈 마네킹·필수 가구 소품 카탈로그.
 *
 * 배경과 캐릭터가 분리된 모달에서 따로 놀지 않고, 동일한 Three.js 월드 좌표계(Y=0 바닥 기준)에
 * 즉시 소환·배치·변형·포즈 조정되도록 검증된 1st-party 번들 경로만 수록한다.
 */

export type StudioStageActorKind = "vrm-character" | "pose-mannequin" | "stage-prop";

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
  readonly thumbnailUrl?: string;
  /** 기본 등신대/신장 목표(미터). 가구·소품은 null. */
  readonly defaultHeightMeters: number | null;
  /** 복합 도형 프리셋 ID로 즉시 생성 가능한 소품인 경우 지정 */
  readonly compositePresetId?: string;
  /** 필수 GLB 카탈로그 ID와 매칭되는 경우 지정 */
  readonly essentialCatalogId?: string;
}

export const STUDIO_STAGE_VRM_CHARACTER_CATALOG: readonly StudioStageActorCatalogEntry[] = Object.freeze([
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
    thumbnailUrl: "/assets/3d/characters/thumbnails/refined-v2/orion.png",
    defaultHeightMeters: 1.85,
  },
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
    essentialCatalogId: "pose-running-3d",
    defaultHeightMeters: 1.62,
  },
]);

export const STUDIO_STAGE_QUICK_PROP_CATALOG: readonly StudioStageActorCatalogEntry[] = Object.freeze([
  {
    id: "stage-prop-desk-set",
    kind: "stage-prop",
    labelKo: "책상·의자 세트",
    labelEn: "Desk & Chair Set",
    badgeKo: "착석 연동",
    badgeEn: "Seating Ready",
    summaryKo: "캐릭터 착석 포즈와 바로 맞물리는 표준 책상·의자 구성",
    summaryEn: "Standard desk and chair set aligned for seated characters",
    assetUrl: "/creator-essentials/prop-desk.glb",
    thumbnailUrl: "/creator-essentials/prop-desk.preview.png",
    compositePresetId: "desk_set",
    essentialCatalogId: "prop-desk",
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
    assetUrl: "/assets/3d/round_table.glb",
    compositePresetId: "cafe_table",
    essentialCatalogId: "original-3d-round-table",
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
    compositePresetId: "sofa",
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
    assetUrl: "/creator-essentials/prop-bench.glb",
    thumbnailUrl: "/creator-essentials/prop-bench.preview.png",
    compositePresetId: "bed",
    essentialCatalogId: "prop-bench",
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
    thumbnailUrl: "/creator-essentials/prop-doorway.preview.png",
    compositePresetId: "doorway",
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
    thumbnailUrl: "/creator-essentials/prop-streetlamp.preview.png",
    compositePresetId: "street_lamp",
    essentialCatalogId: "prop-streetlamp",
    defaultHeightMeters: null,
  },
]);

export const STUDIO_STAGE_ALL_ACTOR_ENTRIES: readonly StudioStageActorCatalogEntry[] = Object.freeze([
  ...STUDIO_STAGE_VRM_CHARACTER_CATALOG,
  ...STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  ...STUDIO_STAGE_QUICK_PROP_CATALOG,
]);

export function findStudioStageActorCatalogEntry(
  id: string,
): StudioStageActorCatalogEntry | undefined {
  return STUDIO_STAGE_ALL_ACTOR_ENTRIES.find((entry) => entry.id === id);
}
