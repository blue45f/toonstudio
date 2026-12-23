/**
 * 가상 공간 배경 테마 시스템 (트랙 H · 비주얼 웨이브)
 *
 * 아트 스타일(이미지 팩 교체)과 별개의 축이다. 테마는 공간 자체의 스타일만 바꾼다:
 * 구역 바닥 패턴·색, 벽 틴트, 월드 밖 배경 그라데이션, 섬 절벽·광장 석재색, 장식 변형.
 *
 * - 전면 틴트·오버레이·워시는 넣지 않는다 (2026-10-02 사용자 확정: 화면 전체에 깔리는
 *   앰비언트 효과는 제거 대상이며 재도입 금지). 주야 사이클 틴트 상한 0.22 규칙과도 무관하게,
 *   이 모듈은 전역 오버레이 알파를 만들지 않는다.
 * - 날씨·파티클 렌더에는 관여하지 않는다. 테마가 어두워도(네온 나이트) 색 자체가 어두울 뿐
 *   블러·헤이즈·반투명 막을 씌우지 않아 선명도가 유지된다.
 * - 적용 지점: 캠퍼스 런타임(벽·바닥·절벽·광장·장식)이 테마를 읽고, 캔버스가 카메라 배경색과
 *   호스트 배경 그라데이션을 테마에서 가져간다. 방 단위 공유가 아니라 이 브라우저의 로컬
 *   적용이며 선택은 localStorage에 저장돼 재입장 시 유지된다.
 */
import { STUDIO_OFFICE_ENVIRONMENT_KEYS, studioOfficeEnvironmentThemes } from "./studio-virtual-space-office-environments";
import type { StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import type { StudioCampusZoneTone } from "./studio-virtual-space-campus-blueprint";

export const STUDIO_SPACE_THEME_KEYS = [
  "modern-office",
  "webtoon-atelier",
  "celestial-observatory",
  "cinema-screening",
  "cozy-wood",
  "neon-night",
  "garden-terrace",
  "library",
  "sakura-campus",
  "sunset-harbor",
  ...STUDIO_OFFICE_ENVIRONMENT_KEYS,
] as const;
export type StudioSpaceThemeKey = (typeof STUDIO_SPACE_THEME_KEYS)[number];

export const DEFAULT_STUDIO_SPACE_THEME: StudioSpaceThemeKey = "modern-office";
export const STUDIO_SPACE_THEME_STORAGE_KEY = "toonspectrum:virtual-space-theme:v1";

/** 프로시저럴 바닥 텍스처 패턴. 캠퍼스 텍스처 모듈이 패턴별로 타일을 그린다. */
export const STUDIO_SPACE_THEME_FLOOR_PATTERNS = [
  "planks",
  "marble",
  "carpet",
  "deck",
  "lawn",
  "slate",
  "stone",
  "sand",
  "checker",
] as const;
export type StudioSpaceThemeFloorPattern = (typeof STUDIO_SPACE_THEME_FLOOR_PATTERNS)[number];

export interface StudioSpaceThemeFloorSpec {
  readonly pattern: StudioSpaceThemeFloorPattern;
  /** 바닥 기본색. */
  readonly base: number;
  /** 패턴 선·점·결에 쓰는 보조색. */
  readonly accent: number;
}

/** 구역 톤 전체를 키로 가지는 맵. 톤이 빠지면 그 구역만 기본 스타일로 남아 테마가 반쪽이 되므로 전 톤 명시를 강제한다. */
export type StudioSpaceThemeToneMap<T> = Readonly<Record<StudioCampusZoneTone, T>>;

export type StudioSpaceThemeStructureKind =
  | "modern-plaza"
  | "atelier-gallery"
  | "astral-orrery"
  | "cinema-stage"
  | "lodge-hearth"
  | "cyber-grid"
  | "botanical-pergola"
  | "archive-rotunda"
  | "sakura-courtyard"
  | "harbor-beacon";

export interface StudioSpaceThemeCharacterHarmony {
  readonly accessory: "none" | "headset" | "beret" | "star" | "glasses";
  readonly aura: "none" | "sparkle" | "focus" | "neon";
  readonly trail: "none" | "petal" | "star" | "pixel";
  readonly nameplate: "violet" | "rose" | "sky" | "amber";
}

export interface StudioSpaceTheme {
  readonly key: StudioSpaceThemeKey;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly recommendedArtStyle: StudioVirtualArtStyleKey;
  /** 테마 분위기에 자연스럽게 녹아드는 대표 캐릭터 스킨 키 목록. */
  readonly recommendedCharacterKeys: readonly string[];
  /** 캐릭터와 배경의 색온도를 하나로 묶는 은은한 하모니 틴트. */
  readonly characterHarmonyTint: number;
  /** 테마별 광장·작업실의 물리적/시각적 중심 건축 구조. */
  readonly structureKind: StudioSpaceThemeStructureKind;
  /** 원클릭 사무실 꾸미기에 연결되는 테마 맞춤 데코 프리셋. */
  readonly recommendedDecorPreset: "minimal" | "creator-garden" | "festival" | "night-market";
  /** 테마 무드에 어울리는 캐릭터 치장(액세서리·오라·발자국·명찰) 추천 조합. */
  readonly recommendedCharacterCustomization: StudioSpaceThemeCharacterHarmony;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  /** 월드 밖 배경 그라데이션 (위→아래 CSS hex 3단). */
  readonly backgroundGradient: readonly [string, string, string];
  /** Phaser 카메라 배경색 (맵 밖 영역). */
  readonly backgroundColor: number;
  /** 구역 톤별 벽 틴트. */
  readonly wallTints: StudioSpaceThemeToneMap<number>;
  /** 구역 톤별 바닥 스펙. */
  readonly floors: StudioSpaceThemeToneMap<StudioSpaceThemeFloorSpec>;
  /** 섬 절벽 바위색. */
  readonly cliff: number;
  /** 광장 바닥 석재색. */
  readonly plazaStone: number;
  /** 장식 변형 식별자 (간판·매트·난간 등 장식 텍스처 변형의 기준값). */
  readonly decorVariant: string;
  /** 장식 포인트색 (문턱 매트·난간·썸네일 표시에 쓴다). */
  readonly decorAccent: number;
}

const floor = (pattern: StudioSpaceThemeFloorPattern, base: number, accent: number): StudioSpaceThemeFloorSpec =>
  Object.freeze({ pattern, base, accent });

const STANDARD_STUDIO_SPACE_THEMES: readonly StudioSpaceTheme[] = Object.freeze([
  {
    key: "modern-office",
    labelKo: "모던 오피스",
    labelEn: "Modern Office",
    badgeKo: "스탠다드",
    badgeEn: "Standard",
    recommendedArtStyle: "webtoon",
    recommendedCharacterKeys: ["pink", "silver", "theme-avatar-webtoon", "lpc-player-minjae"],
    characterHarmonyTint: 0xfefcf8,
    structureKind: "modern-plaza",
    recommendedDecorPreset: "minimal",
    recommendedCharacterCustomization: { accessory: "glasses", aura: "focus", trail: "none", nameplate: "sky" },
    descriptionKo: "밝은 대리석과 밝은 우드, 차분한 카펫으로 정리한 지금의 스튜디오 기본 모습이에요.",
    descriptionEn: "The studio's default look: bright marble, pale wood and calm carpet.",
    backgroundGradient: ["#bfe0f7", "#e8f3fb", "#f7fafc"],
    backgroundColor: 0xdceefb,
    wallTints: {
      marble: 0xd9cdb8, wood: 0x8f6f58, oak: 0x7d8796, cafe: 0xa0704f, carpet: 0x9a6a5c,
      stone: 0x8c93a1, stage: 0x3c3f6e, mosaic: 0xc9c0b0, sand: 0xb58a5a, lavender: 0x5b4b8a, grass: 0x8a9a72,
    },
    floors: {
      marble: floor("marble", 0xe9e2d2, 0xcabfa8),
      wood: floor("planks", 0xd9b98f, 0xb28c5c),
      oak: floor("planks", 0xb9906a, 0x8f6c48),
      cafe: floor("planks", 0xa5714a, 0x7d5233),
      carpet: floor("carpet", 0x8d7f92, 0x6f6178),
      stone: floor("stone", 0xb9b2a4, 0x948c7c),
      stage: floor("planks", 0x3a3e63, 0x2b2e4a),
      mosaic: floor("checker", 0xe6ddca, 0x9a8f78),
      sand: floor("sand", 0xe6cf9e, 0xcbb27e),
      lavender: floor("carpet", 0xa493c4, 0x8474ab),
      grass: floor("lawn", 0x8fc97a, 0x6cab52),
    },
    cliff: 0x6c5a4c,
    plazaStone: 0xd9d2c3,
    decorVariant: "brushed-metal",
    decorAccent: 0x8d93a6,
  },
  {
    key: "webtoon-atelier",
    labelKo: "웹툰 원고 아틀리에",
    labelEn: "Webtoon Manuscript Atelier",
    badgeKo: "작화·펜선 특화",
    badgeEn: "Line Art & Inking",
    recommendedArtStyle: "webtoon",
    recommendedCharacterKeys: ["theme-avatar-webtoon", "pink", "lpc-player-seoha", "lpc-player-doyun"],
    characterHarmonyTint: 0xfffaf0,
    structureKind: "atelier-gallery",
    recommendedDecorPreset: "creator-garden",
    recommendedCharacterCustomization: { accessory: "beret", aura: "focus", trail: "star", nameplate: "violet" },
    descriptionKo: "캔손 원고지 톤의 크림 대리석과 애쉬 우드 데스크, 인디고 잉크 포인트로 눈의 피로를 줄인 웹툰 전용 제작실이에요.",
    descriptionEn: "Cream Canson-paper marble, ash-wood desks and indigo ink accents tailored for long webtoon drawing sessions.",
    backgroundGradient: ["#e7dfcf", "#f4efe4", "#fcfaf5"],
    backgroundColor: 0xf1eadb,
    wallTints: {
      marble: 0xcfd9ea, wood: 0x8e9bb3, oak: 0x7685a0, cafe: 0x9c8274, carpet: 0x6b709c,
      stone: 0x96a4ba, stage: 0x353b6c, mosaic: 0xc8d4e6, sand: 0xb5a694, lavender: 0x64629c, grass: 0x7ba396,
    },
    floors: {
      marble: floor("marble", 0xe1e9f6, 0xb5c5df),
      wood: floor("planks", 0xc8d2e0, 0x9aa9bf),
      oak: floor("planks", 0xb8c4d6, 0x8b9cb5),
      cafe: floor("deck", 0xb49684, 0x8c705f),
      carpet: floor("carpet", 0x767ca8, 0x565c87),
      stone: floor("slate", 0xcfdbe9, 0xa3b4ca),
      stage: floor("slate", 0x2f365f, 0x4f63b8),
      mosaic: floor("checker", 0xdbe5f3, 0xaec0dc),
      sand: floor("sand", 0xdfdad0, 0xbdb7ab),
      lavender: floor("carpet", 0x8d8bc2, 0x6b68a1),
      grass: floor("lawn", 0x88bfab, 0x649d88),
    },
    cliff: 0x63584e,
    plazaStone: 0xe4ddd0,
    decorVariant: "atelier-indigo",
    decorAccent: 0x5b6ee1,
  },
  {
    key: "celestial-observatory",
    labelKo: "셀레스티얼 천문 공방",
    labelEn: "Celestial Story Observatory",
    badgeKo: "세계관·콘티 기획",
    badgeEn: "Worldbuilding & Lore",
    recommendedArtStyle: "sky-island",
    recommendedCharacterKeys: ["theme-avatar-sky-island", "purple", "lpc-player-hana", "lpc-player-teo"],
    characterHarmonyTint: 0xdce6ff,
    structureKind: "astral-orrery",
    recommendedDecorPreset: "festival",
    recommendedCharacterCustomization: { accessory: "star", aura: "sparkle", trail: "star", nameplate: "amber" },
    descriptionKo: "성운 빛 네이비 슬레이트와 황동 아스트롤라베 포인트, 문스톤 회랑으로 장편 판타지·세계관 기획에 몰입감을 더해요.",
    descriptionEn: "Nebula-navy slate, astral brass accents and moonstone corridors crafted for fantasy worldbuilding and storyboarding.",
    backgroundGradient: ["#111936", "#1e2c59", "#334780"],
    backgroundColor: 0x182347,
    wallTints: {
      marble: 0x4b5b8c, wood: 0x434d75, oak: 0x394266, cafe: 0x52446e, carpet: 0x483b78,
      stone: 0x414f78, stage: 0x2a2f5e, mosaic: 0x566699, sand: 0x5c5375, lavender: 0x59478c, grass: 0x2d4f5c,
    },
    floors: {
      marble: floor("marble", 0x35436e, 0xd8b45c),
      wood: floor("deck", 0x2e395c, 0x4c5d8f),
      oak: floor("planks", 0x293352, 0x45537d),
      cafe: floor("slate", 0x382f59, 0xe0b960),
      carpet: floor("carpet", 0x3a2e66, 0x6552a3),
      stone: floor("stone", 0x313e63, 0x526494),
      stage: floor("checker", 0x22284d, 0xe8c36b),
      mosaic: floor("checker", 0x3b4a78, 0x1d2542),
      sand: floor("slate", 0x364266, 0x7488bd),
      lavender: floor("carpet", 0x47387a, 0x9b82e0),
      grass: floor("lawn", 0x264a54, 0x48858f),
    },
    cliff: 0x283152,
    plazaStone: 0x475685,
    decorVariant: "astral-brass",
    decorAccent: 0xe6be5a,
  },
  {
    key: "cinema-screening",
    labelKo: "시네마 컬러 스위트",
    labelEn: "Cinema Color Suite",
    badgeKo: "채색·최종 검수",
    badgeEn: "Color Grading & QC",
    recommendedArtStyle: "neon",
    recommendedCharacterKeys: ["theme-avatar-neon", "dark", "lpc-player-luka", "lpc-player-kai"],
    characterHarmonyTint: 0xffe5d4,
    structureKind: "cinema-stage",
    recommendedDecorPreset: "night-market",
    recommendedCharacterCustomization: { accessory: "headset", aura: "neon", trail: "star", nameplate: "amber" },
    descriptionKo: "색 왜곡을 막는 캘리브레이션 차콜 슬레이트와 벨벳 크림슨 카펫, 앰버 조명으로 채색·하이라이트 시사회에 최적화했어요.",
    descriptionEn: "Color-calibrated charcoal slate, velvet crimson carpet and warm amber accents for coloring and screening reviews.",
    backgroundGradient: ["#121016", "#211c27", "#32293a"],
    backgroundColor: 0x19151f,
    wallTints: {
      marble: 0x453e4f, wood: 0x4a383b, oak: 0x3d333b, cafe: 0x57383b, carpet: 0x632938,
      stone: 0x3f3a47, stage: 0x4f1f30, mosaic: 0x4d4357, sand: 0x54423d, lavender: 0x4f3554, grass: 0x2f3d38,
    },
    floors: {
      marble: floor("slate", 0x2b2633, 0xf29f4b),
      wood: floor("planks", 0x362a2e, 0x543f45),
      oak: floor("planks", 0x2e2429, 0x473840),
      cafe: floor("deck", 0x3d282e, 0xd97b38),
      carpet: floor("carpet", 0x592231, 0x853247),
      stone: floor("slate", 0x292530, 0x453e52),
      stage: floor("carpet", 0x421725, 0xf5a64c),
      mosaic: floor("checker", 0x332c3d, 0x1c1822),
      sand: floor("slate", 0x382f33, 0x665459),
      lavender: floor("carpet", 0x45284a, 0x73437a),
      grass: floor("slate", 0x24302c, 0x3d594f),
    },
    cliff: 0x26212e,
    plazaStone: 0x3d3647,
    decorVariant: "cinema-amber",
    decorAccent: 0xf5a64c,
  },
  {
    key: "cozy-wood",
    labelKo: "코지 우드",
    labelEn: "Cozy Wood",
    badgeKo: "집필·콘티 휴식",
    badgeEn: "Writing & Lounge",
    recommendedArtStyle: "webtoon",
    recommendedCharacterKeys: ["silver", "pink", "lpc-player-jeongho", "lpc-player-amara"],
    characterHarmonyTint: 0xffefd8,
    structureKind: "lodge-hearth",
    recommendedDecorPreset: "creator-garden",
    recommendedCharacterCustomization: { accessory: "glasses", aura: "sparkle", trail: "petal", nameplate: "amber" },
    descriptionKo: "원목 벽과 따뜻한 바닥, 러그 같은 카펫으로 산장 로지처럼 포근하게 바꾼 테마예요.",
    descriptionEn: "Warm timber walls, honeyed floors and rug-like carpet for a lodge feel.",
    backgroundGradient: ["#f3d9ae", "#f7e8cf", "#fbf3e2"],
    backgroundColor: 0xf5e3c2,
    wallTints: {
      marble: 0xcfa87e, wood: 0x9a6b42, oak: 0x8a5f3a, cafe: 0xa5713d, carpet: 0x8a5a40,
      stone: 0xb08a5e, stage: 0x6e4630, mosaic: 0xc7a171, sand: 0xbd9260, lavender: 0xa97c5f, grass: 0x9a7c50,
    },
    floors: {
      marble: floor("planks", 0xd6a876, 0xaa7c4b),
      wood: floor("planks", 0xc49a66, 0x9c7443),
      oak: floor("planks", 0xa87c4e, 0x82592f),
      cafe: floor("deck", 0x9c6a3d, 0x75502c),
      carpet: floor("carpet", 0x9c5a48, 0x7c4234),
      stone: floor("planks", 0xbb9668, 0x94744a),
      stage: floor("planks", 0x5f4128, 0x453019),
      mosaic: floor("checker", 0xcfa06e, 0xa37544),
      sand: floor("deck", 0xd3ab77, 0xb28c58),
      lavender: floor("carpet", 0xa8765c, 0x86573f),
      grass: floor("lawn", 0x9cc46e, 0x7aa653),
    },
    cliff: 0x8a6a4e,
    plazaStone: 0xd8bd97,
    decorVariant: "warm-wood",
    decorAccent: 0xb98a2e,
  },
  {
    key: "neon-night",
    labelKo: "네온 나이트",
    labelEn: "Neon Night",
    badgeKo: "야간 마감·사이버",
    badgeEn: "Night Sprint & Cyber",
    recommendedArtStyle: "neon",
    recommendedCharacterKeys: ["theme-avatar-neon", "purple", "dark", "lpc-player-kai"],
    characterHarmonyTint: 0xd4f2ff,
    structureKind: "cyber-grid",
    recommendedDecorPreset: "night-market",
    recommendedCharacterCustomization: { accessory: "headset", aura: "neon", trail: "pixel", nameplate: "sky" },
    descriptionKo: "짙은 슬레이트 바닥과 어두운 벽, 시안 포인트로 빛나는 야간 크리에이터 허브예요. 어둡지만 막을 씌우지 않아 선명해요.",
    descriptionEn: "Deep slate floors, dark walls and cyan accents for a night creator hub — dark, never hazed.",
    backgroundGradient: ["#070b18", "#101a33", "#1b2840"],
    backgroundColor: 0x0d1526,
    wallTints: {
      marble: 0x39466b, wood: 0x2c3a5e, oak: 0x2a3350, cafe: 0x34284f, carpet: 0x3a2a55,
      stone: 0x2e3a58, stage: 0x3b2a6e, mosaic: 0x35477a, sand: 0x2a3350, lavender: 0x4a2a6e, grass: 0x1f3a3f,
    },
    floors: {
      marble: floor("slate", 0x27324e, 0x38dfff),
      wood: floor("slate", 0x232c46, 0x2f6f8f),
      oak: floor("slate", 0x202940, 0x35507a),
      cafe: floor("slate", 0x2a2344, 0xb35cff),
      carpet: floor("carpet", 0x33234f, 0x4a2f73),
      stone: floor("slate", 0x252f4a, 0x3d5a8a),
      stage: floor("slate", 0x1d1838, 0xff7aa8),
      mosaic: floor("checker", 0x2c3a5e, 0x141c30),
      sand: floor("slate", 0x27324e, 0x2a9db5),
      lavender: floor("carpet", 0x3c2560, 0xb35cff),
      grass: floor("slate", 0x1c3038, 0x39b98c),
    },
    cliff: 0x232a44,
    plazaStone: 0x39466b,
    decorVariant: "neon-glow",
    decorAccent: 0x38dfff,
  },
  {
    key: "garden-terrace",
    labelKo: "가든 테라스",
    labelEn: "Garden Terrace",
    badgeKo: "브레인스토밍·힐링",
    badgeEn: "Ideation & Botanical",
    recommendedArtStyle: "pastel",
    recommendedCharacterKeys: ["theme-avatar-pastel", "pink", "lpc-player-amara", "lpc-player-lea"],
    characterHarmonyTint: 0xf2fce8,
    structureKind: "botanical-pergola",
    recommendedDecorPreset: "creator-garden",
    recommendedCharacterCustomization: { accessory: "beret", aura: "sparkle", trail: "petal", nameplate: "rose" },
    descriptionKo: "잔디와 데크, 테라코타 벽으로 온실 테라스처럼 싱그럽게 바꾼 테마예요.",
    descriptionEn: "Lawns, deck boards and terracotta walls for a fresh greenhouse terrace.",
    backgroundGradient: ["#cdeec2", "#e6f6da", "#f4fbef"],
    backgroundColor: 0xdff3d2,
    wallTints: {
      marble: 0xb7d1a8, wood: 0x97ad74, oak: 0x879e65, cafe: 0xc08552, carpet: 0x95a870,
      stone: 0xa6ba94, stage: 0x7a8a4f, mosaic: 0xc5d9b2, sand: 0xc9a061, lavender: 0x98b074, grass: 0x8fae62,
    },
    floors: {
      marble: floor("stone", 0xc9e4be, 0x98bf89),
      wood: floor("deck", 0xb9906a, 0x8f6c48),
      oak: floor("deck", 0xa87c50, 0x82603a),
      cafe: floor("deck", 0xb3814f, 0x8a5f33),
      carpet: floor("lawn", 0x93cc74, 0x71ab54),
      stone: floor("stone", 0xbed8b3, 0x8fb282),
      stage: floor("deck", 0x8a6f42, 0x6b5430),
      mosaic: floor("checker", 0xd3eac6, 0xa2c891),
      sand: floor("sand", 0xecd3a0, 0xd0b57f),
      lavender: floor("lawn", 0xa4cf82, 0x7fb45f),
      grass: floor("lawn", 0x8fc97a, 0x68a84e),
    },
    cliff: 0x7a8a5a,
    plazaStone: 0xcfd8b8,
    decorVariant: "garden-ivy",
    decorAccent: 0x3d9452,
  },
  {
    key: "library",
    labelKo: "클래식 라이브러리",
    labelEn: "Classic Library",
    badgeKo: "자료 고증·아카이브",
    badgeEn: "Research & Archive",
    recommendedArtStyle: "ink",
    recommendedCharacterKeys: ["theme-avatar-ink", "silver", "lpc-player-noor", "lpc-player-jeongho"],
    characterHarmonyTint: 0xf5e9d6,
    structureKind: "archive-rotunda",
    recommendedDecorPreset: "minimal",
    recommendedCharacterCustomization: { accessory: "glasses", aura: "focus", trail: "none", nameplate: "amber" },
    descriptionKo: "짙은 원목과 버건디 카펫, 흑백 체커 대리석으로 오래된 서재처럼 묵직하게 바꾼 테마예요.",
    descriptionEn: "Dark timber, burgundy carpet and black-and-white checker marble for an old library.",
    backgroundGradient: ["#3a3f35", "#574a38", "#6e5c42"],
    backgroundColor: 0x4a4132,
    wallTints: {
      marble: 0x8a7a5c, wood: 0x5f4630, oak: 0x54402c, cafe: 0x64452c, carpet: 0x5c2e35,
      stone: 0x6e6250, stage: 0x3f3428, mosaic: 0x7d7264, sand: 0x8a6f4a, lavender: 0x54453a, grass: 0x4f5a42,
    },
    floors: {
      marble: floor("marble", 0xcfc4a8, 0x8a7c5e),
      wood: floor("planks", 0x7d5a38, 0x5c4023),
      oak: floor("planks", 0x6e4e2f, 0x4f3519),
      cafe: floor("planks", 0x75522f, 0x573b1e),
      carpet: floor("carpet", 0x74333c, 0x55242b),
      stone: floor("stone", 0x9a8d76, 0x77694f),
      stage: floor("planks", 0x4a3823, 0x332612),
      mosaic: floor("checker", 0xe8e2d2, 0x2e2a26),
      sand: floor("carpet", 0x8a6f4a, 0x6b5433),
      lavender: floor("carpet", 0x63454a, 0x483035),
      grass: floor("carpet", 0x55614a, 0x3f4a36),
    },
    cliff: 0x4c4438,
    plazaStone: 0xb8a888,
    decorVariant: "classic-brass",
    decorAccent: 0xb98a2e,
  },
  {
    key: "sakura-campus",
    labelKo: "벚꽃 캠퍼스",
    labelEn: "Sakura Campus",
    badgeKo: "로맨스·학원물",
    badgeEn: "Romance & Campus",
    recommendedArtStyle: "pastel",
    recommendedCharacterKeys: ["theme-avatar-pastel", "pink", "lpc-player-mio", "lpc-player-seoha"],
    characterHarmonyTint: 0xfff0f6,
    structureKind: "sakura-courtyard",
    recommendedDecorPreset: "festival",
    recommendedCharacterCustomization: { accessory: "star", aura: "sparkle", trail: "petal", nameplate: "rose" },
    descriptionKo: "연분홍 벽과 밝은 잔디, 흩날리는 봄기운으로 캠퍼스처럼 화사하게 바꾼 테마예요.",
    descriptionEn: "Blossom-pink walls, bright lawns and a spring breeze for a campus in bloom.",
    backgroundGradient: ["#f9c6dd", "#fde8f2", "#fff7ef"],
    backgroundColor: 0xfde3ef,
    wallTints: {
      marble: 0xf3d3de, wood: 0xd9a0ae, oak: 0xc98d9e, cafe: 0xd98a70, carpet: 0xc47e96,
      stone: 0xdfc2bb, stage: 0x8a5570, mosaic: 0xf0d9d2, sand: 0xe3b184, lavender: 0xb48ec4, grass: 0xa8bf7e,
    },
    floors: {
      marble: floor("marble", 0xf7e8e4, 0xe3bcc4),
      wood: floor("planks", 0xeccdb2, 0xd3a983),
      oak: floor("planks", 0xdfae8d, 0xbf8a66),
      cafe: floor("deck", 0xd99a70, 0xb5764c),
      carpet: floor("carpet", 0xe3a7bc, 0xc9839f),
      stone: floor("stone", 0xe8d9cf, 0xcdb3a4),
      stage: floor("planks", 0x7d4a63, 0x5f3749),
      mosaic: floor("checker", 0xfdf3ee, 0xe8a7bc),
      sand: floor("sand", 0xf3ddae, 0xdec084),
      lavender: floor("carpet", 0xc4a3d9, 0xa582bd),
      grass: floor("lawn", 0xa9dd85, 0x83bd5e),
    },
    cliff: 0xb08a8a,
    plazaStone: 0xf3ddd2,
    decorVariant: "sakura-petal",
    decorAccent: 0xf28bb4,
  },
  {
    key: "sunset-harbor",
    labelKo: "노을 하버",
    labelEn: "Sunset Harbor",
    badgeKo: "드라마·감성 씬",
    badgeEn: "Drama & Golden Hour",
    recommendedArtStyle: "retro",
    recommendedCharacterKeys: ["theme-avatar-retro", "dark", "lpc-player-doyun", "lpc-player-teo"],
    characterHarmonyTint: 0xffe8d1,
    structureKind: "harbor-beacon",
    recommendedDecorPreset: "night-market",
    recommendedCharacterCustomization: { accessory: "beret", aura: "sparkle", trail: "pixel", nameplate: "amber" },
    descriptionKo: "테라코타 벽과 짙은 데크, 청록 포인트로 노을 진 항구 산책로처럼 바꾼 테마예요.",
    descriptionEn: "Terracotta walls, deep deck boards and teal accents for a harbor at dusk.",
    backgroundGradient: ["#e2703a", "#f5a56b", "#ffd9a8"],
    backgroundColor: 0xf7b183,
    wallTints: {
      marble: 0xd9a37e, wood: 0x9c6644, oak: 0x8a5a3c, cafe: 0xa85f36, carpet: 0x8a4f3d,
      stone: 0xb08a6a, stage: 0x4a3550, mosaic: 0xd9b48e, sand: 0xc08a54, lavender: 0x77506b, grass: 0x7a7a4e,
    },
    floors: {
      marble: floor("stone", 0xe6cdb0, 0xc4a37c),
      wood: floor("deck", 0xb3814f, 0x8a5f33),
      oak: floor("deck", 0x9c6e42, 0x77522c),
      cafe: floor("deck", 0xa86438, 0x824a26),
      carpet: floor("carpet", 0x9c5f47, 0x7a4633),
      stone: floor("stone", 0xcbb08e, 0xa5875f),
      stage: floor("planks", 0x503a54, 0x3a2a3f),
      mosaic: floor("checker", 0xeed9b8, 0x9c6e42),
      sand: floor("sand", 0xf0cd94, 0xd6ab68),
      lavender: floor("carpet", 0x8a5f74, 0x6b4759),
      grass: floor("lawn", 0x9ab86a, 0x77914c),
    },
    cliff: 0x6e4a3a,
    plazaStone: 0xe0c096,
    decorVariant: "harbor-rope",
    decorAccent: 0x2e8f83,
  },
]);

export const STUDIO_SPACE_THEMES: readonly StudioSpaceTheme[] = Object.freeze([
  ...STANDARD_STUDIO_SPACE_THEMES, ...studioOfficeEnvironmentThemes(STANDARD_STUDIO_SPACE_THEMES),
]);

/** 가상 스튜디오 UI에 노출하는 핵심 작업실 테마 5종(유사 중복 테마를 통합). */
export const STUDIO_CURATED_SPACE_THEME_KEYS = [
  "modern-office",
  "webtoon-atelier",
  "cozy-wood",
  "garden-terrace",
  "celestial-observatory",
] as const satisfies readonly StudioSpaceThemeKey[];

export type StudioCuratedSpaceThemeKey = (typeof STUDIO_CURATED_SPACE_THEME_KEYS)[number];

export const STUDIO_CURATED_SPACE_THEMES: readonly StudioSpaceTheme[] = Object.freeze(
  STUDIO_CURATED_SPACE_THEME_KEYS.map((key) =>
    STUDIO_SPACE_THEMES.find((theme) => theme.key === key) ?? STUDIO_SPACE_THEMES[0]!,
  ),
);

const LEGACY_TO_CURATED_THEME: Readonly<Partial<Record<StudioSpaceThemeKey, StudioCuratedSpaceThemeKey>>> = Object.freeze({
  "neon-night": "celestial-observatory",
  "cinema-screening": "celestial-observatory",
  "orbital-observatory": "celestial-observatory",
  "forest-atelier": "garden-terrace",
  "sakura-campus": "garden-terrace",
  library: "cozy-wood",
  "sunset-harbor": "cozy-wood",
  "tidal-atelier": "cozy-wood",
});

/** 저장된 레거시 테마 키를 UI 핵심 5종 중 가장 가까운 작업실 테마로 안전하게 매핑한다. */
export function resolveCuratedStudioSpaceTheme(
  key: StudioSpaceThemeKey | null | undefined,
): StudioCuratedSpaceThemeKey {
  if (!key || !isStudioSpaceThemeKey(key)) return "modern-office";
  if ((STUDIO_CURATED_SPACE_THEME_KEYS as readonly string[]).includes(key)) {
    return key as StudioCuratedSpaceThemeKey;
  }
  return LEGACY_TO_CURATED_THEME[key] ?? "modern-office";
}

export function isStudioSpaceThemeKey(value: unknown): value is StudioSpaceThemeKey {
  return typeof value === "string" && (STUDIO_SPACE_THEME_KEYS as readonly string[]).includes(value);
}

export function studioSpaceTheme(key: StudioSpaceThemeKey): StudioSpaceTheme {
  return STUDIO_SPACE_THEMES.find((theme) => theme.key === key) ?? STUDIO_SPACE_THEMES[0]!;
}

/** 테마 키(문자열)로부터 캐릭터 환경광 하모니 틴트를 조회한다. */
export function studioSpaceThemeCharacterHarmonyTint(themeKey: string | null | undefined): number {
  if (!themeKey || !isStudioSpaceThemeKey(themeKey)) return 0xffffff;
  return studioSpaceTheme(themeKey).characterHarmonyTint;
}

/** 구역의 벽 틴트: 테마가 톤별로 정한 값을 쓰고, 해석할 수 없으면 블루프린트 기본값으로 되돌린다. */
export function studioSpaceThemeWallTint(
  theme: StudioSpaceTheme,
  zone: { readonly tone: StudioCampusZoneTone; readonly wallTint: number },
): number {
  return theme.wallTints[zone.tone] ?? zone.wallTint;
}

/** 구역 톤의 바닥 스펙. */
export function studioSpaceThemeFloorSpec(
  theme: StudioSpaceTheme,
  tone: StudioCampusZoneTone,
): StudioSpaceThemeFloorSpec {
  return theme.floors[tone];
}

const hex = (color: number): string => `#${(color & 0xff_ff_ff).toString(16).padStart(6, "0")}`;

/** 테마 선택 UI 썸네일용 색 견본 (전부 CSS로 그릴 수 있는 문자열 값). */
export interface StudioSpaceThemeSwatch {
  /** 배경 그라데이션 CSS. */
  readonly gradientCss: string;
  /** 대표 바닥색 (로비 톤 기준). */
  readonly floor: string;
  /** 대표 바닥 보조색 (로비 톤 기준). */
  readonly floorAccent: string;
  /** 대표 바닥 패턴 식별자. */
  readonly floorPattern: StudioSpaceThemeFloorPattern;
  /** 대표 벽색 (로비 톤 기준). */
  readonly wall: string;
  /** 데스크·가구 포인트색 (우드 톤 기준). */
  readonly desk: string;
  /** 장식 포인트색. */
  readonly accent: string;
}

export function studioSpaceThemeSwatch(theme: StudioSpaceTheme): StudioSpaceThemeSwatch {
  const [top, middle, bottom] = theme.backgroundGradient;
  return Object.freeze({
    gradientCss: `linear-gradient(180deg, ${top} 0%, ${middle} 55%, ${bottom} 100%)`,
    floor: hex(theme.floors.marble.base),
    floorAccent: hex(theme.floors.marble.accent),
    floorPattern: theme.floors.marble.pattern,
    wall: hex(theme.wallTints.marble),
    desk: hex(theme.floors.wood.base),
    accent: hex(theme.decorAccent),
  });
}

export function readStudioSpaceTheme(): StudioSpaceThemeKey {
  if (typeof window === "undefined") return DEFAULT_STUDIO_SPACE_THEME;
  try {
    const value = window.localStorage.getItem(STUDIO_SPACE_THEME_STORAGE_KEY);
    return isStudioSpaceThemeKey(value) ? value : DEFAULT_STUDIO_SPACE_THEME;
  } catch {
    return DEFAULT_STUDIO_SPACE_THEME;
  }
}

export function writeStudioSpaceTheme(value: StudioSpaceThemeKey): boolean {
  if (typeof window === "undefined" || !isStudioSpaceThemeKey(value)) return false;
  try {
    window.localStorage.setItem(STUDIO_SPACE_THEME_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}
