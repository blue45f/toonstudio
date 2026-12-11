/**
 * 쉬운 웹툰 제작실 카탈로그 — 포맷 4종, 커스터마이즈 캐릭터 6명,
 * 표정 10종, 포즈 10종, 샷 앵글 4종, 한국형 웹툰 배경 8종, 말풍선·효과·SFX 정본.
 */

import type { EasyComicVfxId } from "./easy-comic-vfx";

export type { EasyComicVfxId };

export type EasyComicFormatId =
  | "four-cut-grid"
  | "vertical-scroll"
  | "insta-square"
  | "two-cut-dialogue";

export type EasyComicExpressionId =
  | "bright"
  | "flutter"
  | "angry"
  | "shock"
  | "flustered"
  | "sad"
  | "playful"
  | "calm"
  | "tears"
  | "determined";

export type EasyComicPoseId =
  | "wave"
  | "run"
  | "sit"
  | "point"
  | "arms-crossed"
  | "startled"
  | "think"
  | "heart"
  | "bow"
  | "stand";

export type EasyComicShotAngleId = "closeup" | "bust" | "full" | "low-angle";

export type EasyComicBackgroundId =
  | "classroom"
  | "warm-cafe"
  | "sunset-rooftop"
  | "night-alley"
  | "atelier-desk"
  | "palace-hall"
  | "subway-car"
  | "rainy-bus-stop";

export type EasyComicHairStyleId = "bob" | "short" | "long" | "ponytail" | "wavy" | "spiky";

export type EasyComicAccessoryId = "none" | "glasses" | "ribbon" | "headphones" | "scarf" | "beret";

export type EasyComicBubbleStyleId = "speech" | "thought" | "shout" | "whisper" | "narration";

export type EasyComicSpeakerSlot = "left" | "center" | "right";

export type EasyComicEmotionId = "flutter" | "shock" | "anger" | "comic" | "tension" | "warmth";

export type EasyComicEffectId =
  | "none"
  | "speedlines"
  | "sparkles"
  | "sweat"
  | "anger-vein"
  | "gloom-lines"
  | "bloom-hearts";

export type EasyComicGenreId = "daily" | "romance" | "comedy" | "fantasy" | "thriller";

export interface EasyComicFormatSpec {
  readonly id: EasyComicFormatId;
  readonly labelKo: string;
  readonly shortKo: string;
  readonly descriptionKo: string;
  readonly aspectLabel: string;
  readonly defaultPanelCount: number;
  readonly maxPanels: number;
  readonly panelWidth: number;
  readonly panelHeight: number;
  readonly defaultPreviewMode: "grid" | "vertical";
  readonly studioPreset: string;
}

export interface EasyComicCharacter {
  readonly id: string;
  readonly name: string;
  readonly roleKo: string;
  readonly hairStyle: EasyComicHairStyleId;
  readonly hairColor: string;
  readonly outfitColor: string;
  readonly skinTone: string;
  readonly accessory: EasyComicAccessoryId;
}

export interface EasyComicCharacterSlot {
  readonly characterId: string;
  readonly slot: EasyComicSpeakerSlot;
  readonly expression: EasyComicExpressionId;
  readonly pose: EasyComicPoseId;
}

export interface EasyComicBubble {
  readonly id: string;
  readonly text: string;
  readonly style: EasyComicBubbleStyleId;
  readonly speakerSlot: EasyComicSpeakerSlot;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface EasyComicPanel {
  readonly artwork?: { readonly assetId: string; readonly sourceDocumentId: string; readonly handoffId: string };
  readonly id: string;
  readonly caption: string;
  readonly backgroundId: EasyComicBackgroundId;
  readonly shotAngle: EasyComicShotAngleId;
  readonly cast: readonly EasyComicCharacterSlot[];
  readonly bubble: EasyComicBubble;
  readonly effect: EasyComicEffectId;
  readonly vfxId?: EasyComicVfxId;
  readonly vfxIntensity?: number;
  readonly sfxText: string;
  readonly bgmMood: string;
  readonly emotion: EasyComicEmotionId;
  readonly cssFilter?: string;
  readonly filterValues?: {
    readonly blurPx: number;
    readonly brightnessPct: number;
    readonly contrastPct: number;
    readonly saturatePct: number;
    readonly hueDeg: number;
  };
}

export interface EasyComicPromptItem {
  readonly panelIndex: number;
  readonly shotSummary: string;
  readonly positivePrompt: string;
  readonly consistencyTag: string;
}

export interface EasyComicProject {
  readonly id: string;
  readonly title: string;
  readonly premise: string;
  readonly genre: EasyComicGenreId;
  readonly formatId: EasyComicFormatId;
  readonly characters: readonly EasyComicCharacter[];
  readonly panels: readonly EasyComicPanel[];
  readonly promptBundle?: readonly EasyComicPromptItem[];
}

export interface EasyComicNamedOption<T extends string> {
  readonly id: T;
  readonly labelKo: string;
  readonly hintKo: string;
}

export interface EasyComicBackgroundSpec extends EasyComicNamedOption<EasyComicBackgroundId> {
  readonly skyTop: string;
  readonly skyBottom: string;
  readonly horizon: string;
  readonly floor: string;
  readonly accent: string;
  readonly dark: boolean;
}

export interface EasyComicShotAngleSpec extends EasyComicNamedOption<EasyComicShotAngleId> {
  readonly characterScale: number;
  readonly verticalShift: number;
  readonly mouthOffsetY: number;
}

export interface EasyComicColorSwatch {
  readonly id: string;
  readonly labelKo: string;
  readonly hex: string;
}

export const EASY_COMIC_FORMATS: readonly EasyComicFormatSpec[] = Object.freeze([
  {
    id: "four-cut-grid",
    labelKo: "4컷 일상툰",
    shortKo: "4컷",
    descriptionKo: "기승전결 4컷을 2×2 격자로 한눈에 정리해요",
    aspectLabel: "4컷 4:3",
    defaultPanelCount: 4,
    maxPanels: 8,
    panelWidth: 420,
    panelHeight: 330,
    defaultPreviewMode: "grid",
    studioPreset: "instatoon-square",
  },
  {
    id: "vertical-scroll",
    labelKo: "세로 스크롤 6컷",
    shortKo: "세로 9:16",
    descriptionKo: "모바일 웹툰 호흡에 맞춘 9:16 세로 6컷 구성이에요",
    aspectLabel: "9:16 세로",
    defaultPanelCount: 6,
    maxPanels: 12,
    panelWidth: 360,
    panelHeight: 460,
    defaultPreviewMode: "vertical",
    studioPreset: "webtoon-standard",
  },
  {
    id: "insta-square",
    labelKo: "인스타툰 1:1 4장",
    shortKo: "인스타 1:1",
    descriptionKo: "SNS 피드에 바로 올리기 좋은 정사각형 4장 구성이에요",
    aspectLabel: "1:1 정방",
    defaultPanelCount: 4,
    maxPanels: 10,
    panelWidth: 380,
    panelHeight: 380,
    defaultPreviewMode: "grid",
    studioPreset: "instatoon-square",
  },
  {
    id: "two-cut-dialogue",
    labelKo: "2컷 대화 짤방",
    shortKo: "2컷 대화",
    descriptionKo: "질문과 반전 한 줄로 빠르게 완성하는 2컷 대화 구성이에요",
    aspectLabel: "2컷 5:4",
    defaultPanelCount: 2,
    maxPanels: 6,
    panelWidth: 420,
    panelHeight: 350,
    defaultPreviewMode: "grid",
    studioPreset: "instatoon-square",
  },
]);

export const EASY_COMIC_DEFAULT_CHARACTERS: readonly EasyComicCharacter[] = Object.freeze([
  {
    id: "char-haneul",
    name: "하늘",
    roleKo: "명랑한 주인공",
    hairStyle: "bob",
    hairColor: "#2F2A26",
    outfitColor: "#2C5E4A",
    skinTone: "#FBE5D4",
    accessory: "ribbon",
  },
  {
    id: "char-doyun",
    name: "도윤",
    roleKo: "차분한 파트너",
    hairStyle: "short",
    hairColor: "#263140",
    outfitColor: "#465A73",
    skinTone: "#F5DEC9",
    accessory: "glasses",
  },
  {
    id: "char-seoyeon",
    name: "서연",
    roleKo: "다정한 선배",
    hairStyle: "long",
    hairColor: "#5C3D2E",
    outfitColor: "#A65346",
    skinTone: "#FCE7D8",
    accessory: "scarf",
  },
  {
    id: "char-minjae",
    name: "민재",
    roleKo: "유쾌한 분위기메이커",
    hairStyle: "spiky",
    hairColor: "#3D312A",
    outfitColor: "#B37A32",
    skinTone: "#F2D6BE",
    accessory: "headphones",
  },
  {
    id: "char-jiwoo",
    name: "지우",
    roleKo: "섬세한 예술가",
    hairStyle: "wavy",
    hairColor: "#4F3B36",
    outfitColor: "#3A6873",
    skinTone: "#FAE4D2",
    accessory: "beret",
  },
  {
    id: "char-taeo",
    name: "태오",
    roleKo: "진지한 라이벌",
    hairStyle: "ponytail",
    hairColor: "#1F242D",
    outfitColor: "#5E3C42",
    skinTone: "#F4DBCA",
    accessory: "none",
  },
]);

export const EASY_COMIC_EXPRESSIONS: readonly EasyComicNamedOption<EasyComicExpressionId>[] = Object.freeze([
  { id: "bright", labelKo: "밝은 미소", hintKo: "환하게 웃는 기본 표정" },
  { id: "flutter", labelKo: "설렘 홍조", hintKo: "볼이 발그레해진 두근거림" },
  { id: "angry", labelKo: "화남", hintKo: "눈썹을 치켜올린 분노" },
  { id: "shock", labelKo: "깜짝 놀람", hintKo: "동공이 커진 충격 표정" },
  { id: "flustered", labelKo: "당황 식은땀", hintKo: "땀방울이 맺힌 어쩔 줄 모름" },
  { id: "sad", labelKo: "시무룩", hintKo: "눈꼬리가 내려간 쓸쓸함" },
  { id: "playful", labelKo: "장난기 윙크", hintKo: "한쪽 눈을 감은 개구쟁이" },
  { id: "calm", labelKo: "차분함", hintKo: "담담하고 여유로운 눈빛" },
  { id: "tears", labelKo: "글썽 눈물", hintKo: "눈가가 촉촉해진 감동·슬픔" },
  { id: "determined", labelKo: "단호한 결의", hintKo: "다부지게 다문 입과 직선 눈썹" },
]);

export const EASY_COMIC_POSES: readonly EasyComicNamedOption<EasyComicPoseId>[] = Object.freeze([
  { id: "wave", labelKo: "손 흔들기", hintKo: "반갑게 인사하는 자세" },
  { id: "run", labelKo: "달려가기", hintKo: "몸을 기울여 급히 이동" },
  { id: "sit", labelKo: "앉아 있기", hintKo: "카페나 의자에 편히 착석" },
  { id: "point", labelKo: "손가락 가리키기", hintKo: "핵심을 짚어 강조" },
  { id: "arms-crossed", labelKo: "팔짱 끼기", hintKo: "자신감·고민을 드러냄" },
  { id: "startled", labelKo: "깜짝 뒤로 물러남", hintKo: "양손을 들어 놀람 표현" },
  { id: "think", labelKo: "턱 괴고 고민", hintKo: "한 손으로 턱을 괸 생각" },
  { id: "heart", labelKo: "손하트", hintKo: "애정과 응원을 전하는 동작" },
  { id: "bow", labelKo: "고개 숙여 인사", hintKo: "감사·사과의 정중한 자세" },
  { id: "stand", labelKo: "기본 서 있기", hintKo: "자연스럽게 정면을 향한 자세" },
]);

export const EASY_COMIC_SHOT_ANGLES: readonly EasyComicShotAngleSpec[] = Object.freeze([
  { id: "closeup", labelKo: "얼굴 클로즈업", hintKo: "감정과 표정을 크게 강조", characterScale: 1.48, verticalShift: 52, mouthOffsetY: -6 },
  { id: "bust", labelKo: "상반신 바스트", hintKo: "대화에 가장 안정적인 구도", characterScale: 1.12, verticalShift: 18, mouthOffsetY: -22 },
  { id: "full", labelKo: "전신 풀샷", hintKo: "배경과 동작을 함께 전달", characterScale: 0.84, verticalShift: -6, mouthOffsetY: -36 },
  { id: "low-angle", labelKo: "로우 앵글", hintKo: "결의와 박력을 올려다보는 구도", characterScale: 1.24, verticalShift: 26, mouthOffsetY: -18 },
]);

export const EASY_COMIC_BACKGROUNDS: readonly EasyComicBackgroundSpec[] = Object.freeze([
  {
    id: "classroom",
    labelKo: "햇살 교실",
    hintKo: "칠판과 창가 빛이 드는 학원물 배경",
    skyTop: "#F6EFE2",
    skyBottom: "#E7DFCF",
    horizon: "#CBB898",
    floor: "#D9C3A3",
    accent: "#2E5B47",
    dark: false,
  },
  {
    id: "warm-cafe",
    labelKo: "따뜻한 카페",
    hintKo: "우드 테이블과 펜던트 조명이 감도는 공간",
    skyTop: "#F5E9D8",
    skyBottom: "#E4CEB2",
    horizon: "#B88C64",
    floor: "#9E7350",
    accent: "#8A4D2F",
    dark: false,
  },
  {
    id: "sunset-rooftop",
    labelKo: "노을 진 옥상",
    hintKo: "붉은 노을과 철망 너머 도시 스카이라인",
    skyTop: "#E88B68",
    skyBottom: "#F6C999",
    horizon: "#A86660",
    floor: "#7A6A64",
    accent: "#FFF1DC",
    dark: false,
  },
  {
    id: "night-alley",
    labelKo: "밤 골목길",
    hintKo: "가로등 불빛과 긴 그림자가 드리운 밤거리",
    skyTop: "#1B2433",
    skyBottom: "#2F3D54",
    horizon: "#243044",
    floor: "#1E2634",
    accent: "#F2C679",
    dark: true,
  },
  {
    id: "atelier-desk",
    labelKo: "작업실 책상",
    hintKo: "스탠드 조명과 창밖 풍경이 보이는 작업 공간",
    skyTop: "#EFECE4",
    skyBottom: "#DCD7CB",
    horizon: "#B8AFA0",
    floor: "#C8B8A2",
    accent: "#3A5F52",
    dark: false,
  },
  {
    id: "palace-hall",
    labelKo: "고궁 회랑",
    hintKo: "단청 기둥과 은은한 등불이 펼쳐진 사극·판타지 회랑",
    skyTop: "#F1E4D0",
    skyBottom: "#DEC5A4",
    horizon: "#9C463B",
    floor: "#B79674",
    accent: "#28584B",
    dark: false,
  },
  {
    id: "subway-car",
    labelKo: "퇴근길 지하철",
    hintKo: "손잡이와 창밖 불빛이 스치는 도시 일상 배경",
    skyTop: "#DDE4EA",
    skyBottom: "#C6D1DB",
    horizon: "#8394A4",
    floor: "#9BA7B2",
    accent: "#34597A",
    dark: false,
  },
  {
    id: "rainy-bus-stop",
    labelKo: "비 오는 정류장",
    hintKo: "빗줄기와 젖은 도로가 감성을 더하는 거리",
    skyTop: "#495B6E",
    skyBottom: "#7B8FA1",
    horizon: "#465564",
    floor: "#3A4652",
    accent: "#DCE7F0",
    dark: true,
  },
]);

export const EASY_COMIC_BUBBLE_STYLES: readonly EasyComicNamedOption<EasyComicBubbleStyleId>[] = Object.freeze([
  { id: "speech", labelKo: "일반 대사", hintKo: "깔끔한 둥근 말풍선과 꼬리" },
  { id: "thought", labelKo: "속마음", hintKo: "구름 테두리와 동그라미 꼬리" },
  { id: "shout", labelKo: "외침 강조", hintKo: "뾰족한 폭발형 말풍선" },
  { id: "whisper", labelKo: "속삭임", hintKo: "점선 테두리의 조용한 대사" },
  { id: "narration", labelKo: "내레이션 박스", hintKo: "꼬리 없는 상황 설명 상자" },
]);

export const EASY_COMIC_EFFECTS: readonly EasyComicNamedOption<EasyComicEffectId>[] = Object.freeze([
  { id: "none", labelKo: "효과 없음", hintKo: "깔끔한 기본 배경 유지" },
  { id: "speedlines", labelKo: "집중선", hintKo: "충격·결의를 모으는 방사선" },
  { id: "sparkles", labelKo: "반짝임", hintKo: "설렘과 화사한 빛 입자" },
  { id: "sweat", labelKo: "식은땀", hintKo: "당황·민망한 코믹 포인트" },
  { id: "anger-vein", labelKo: "분노 마크", hintKo: "욱하는 감정을 직관적으로 강조" },
  { id: "gloom-lines", labelKo: "우울 세로선", hintKo: "긴장·침울한 분위기 연출" },
  { id: "bloom-hearts", labelKo: "두근 하트", hintKo: "따뜻한 호감과 로맨스 효과" },
]);

export const EASY_COMIC_SFX_STAMPS: readonly string[] = Object.freeze([
  "",
  "두근",
  "콰앙!",
  "번쩍",
  "덜덜",
  "스윽",
  "탁!",
]);

export const EASY_COMIC_GENRES: readonly EasyComicNamedOption<EasyComicGenreId>[] = Object.freeze([
  { id: "daily", labelKo: "일상·공감", hintKo: "카페·지하철·직장 일상툰" },
  { id: "romance", labelKo: "로맨스", hintKo: "설레는 시선과 노을 고백" },
  { id: "comedy", labelKo: "개그·반전", hintKo: "허당 매력과 빠른 템포 반전" },
  { id: "fantasy", labelKo: "판타지·사극", hintKo: "고궁 회랑과 운명의 만남" },
  { id: "thriller", labelKo: "미스터리", hintKo: "밤 골목길과 숨 막히는 단서" },
]);

export const EASY_COMIC_HAIR_SWATCHES: readonly EasyComicColorSwatch[] = Object.freeze([
  { id: "ink", labelKo: "먹색", hex: "#2F2A26" },
  { id: "navy", labelKo: "네이비", hex: "#263140" },
  { id: "chestnut", labelKo: "밤색", hex: "#5C3D2E" },
  { id: "caramel", labelKo: "캐러멜", hex: "#9E6B43" },
  { id: "ash", labelKo: "애쉬 그레이", hex: "#6B727D" },
  { id: "burgundy", labelKo: "버건디", hex: "#6E2E3A" },
]);

export const EASY_COMIC_OUTFIT_SWATCHES: readonly EasyComicColorSwatch[] = Object.freeze([
  { id: "forest", labelKo: "포레스트 그린", hex: "#2C5E4A" },
  { id: "slate", labelKo: "슬레이트 블루", hex: "#465A73" },
  { id: "terracotta", labelKo: "테라코타", hex: "#A65346" },
  { id: "ochre", labelKo: "머스터드", hex: "#B37A32" },
  { id: "teal", labelKo: "딥 틸", hex: "#3A6873" },
  { id: "charcoal", labelKo: "차콜", hex: "#3D424A" },
]);

export const EASY_COMIC_ACCESSORIES: readonly EasyComicNamedOption<EasyComicAccessoryId>[] = Object.freeze([
  { id: "none", labelKo: "없음", hintKo: "깔끔한 기본 스타일" },
  { id: "glasses", labelKo: "안경", hintKo: "지적인 둥근 안경테" },
  { id: "ribbon", labelKo: "리본", hintKo: "머리 옆 포인트 리본" },
  { id: "headphones", labelKo: "헤드폰", hintKo: "목이나 머리에 걸친 헤드폰" },
  { id: "scarf", labelKo: "목도리", hintKo: "따뜻한 계절감 머플러" },
  { id: "beret", labelKo: "베레모", hintKo: "예술가 분위기의 모자" },
]);

export function getEasyComicFormat(id: EasyComicFormatId): EasyComicFormatSpec {
  return EASY_COMIC_FORMATS.find((item) => item.id === id) ?? EASY_COMIC_FORMATS[0]!;
}

export function getEasyComicBackground(id: EasyComicBackgroundId): EasyComicBackgroundSpec {
  return EASY_COMIC_BACKGROUNDS.find((item) => item.id === id) ?? EASY_COMIC_BACKGROUNDS[0]!;
}

export function getEasyComicShotAngle(id: EasyComicShotAngleId): EasyComicShotAngleSpec {
  return EASY_COMIC_SHOT_ANGLES.find((item) => item.id === id) ?? EASY_COMIC_SHOT_ANGLES[1]!;
}

export function getEasyComicExpression(id: EasyComicExpressionId): EasyComicNamedOption<EasyComicExpressionId> {
  return EASY_COMIC_EXPRESSIONS.find((item) => item.id === id) ?? EASY_COMIC_EXPRESSIONS[0]!;
}

export function getEasyComicPose(id: EasyComicPoseId): EasyComicNamedOption<EasyComicPoseId> {
  return EASY_COMIC_POSES.find((item) => item.id === id) ?? EASY_COMIC_POSES[0]!;
}

export function cloneDefaultEasyComicCharacters(): EasyComicCharacter[] {
  return EASY_COMIC_DEFAULT_CHARACTERS.map((character) => ({ ...character }));
}
