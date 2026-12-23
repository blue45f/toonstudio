import type { AiStageCategory } from "./personal-inference-csv";

export interface AiStageAssistantCard {
  readonly id: string;
  readonly category: Exclude<AiStageCategory, "all">;
  readonly badge: { readonly ko: string; readonly en: string };
  /** 그림 아래 이름표. */
  readonly short: { readonly ko: string; readonly en: string };
  readonly title: { readonly ko: string; readonly en: string };
  readonly description: { readonly ko: string; readonly en: string };
  readonly image: string;
  readonly href: string;
  readonly cta: { readonly ko: string; readonly en: string };
}

export const AI_STAGE_CATEGORIES: readonly {
  readonly id: AiStageCategory;
  readonly label: { readonly ko: string; readonly en: string };
}[] = [
  { id: "all", label: { ko: "전체 공정 (6)", en: "All stages (6)" } },
  { id: "story", label: { ko: "기획 · 콘티", en: "Story & Storyboard" } },
  { id: "art", label: { ko: "선화 · 채색 보조", en: "Inking & Color Assist" } },
  { id: "spatial", label: { ko: "3D · 구도 변환", en: "3D & Camera Staging" } },
  { id: "review", label: { ko: "검수 · 예고편", en: "QA & Promo Reel" } },
];

export const AI_STAGE_CARDS: readonly AiStageAssistantCard[] = [
  {
    id: "story-arc",
    category: "story",
    badge: { ko: "STEP 1 · 서사 설계", en: "STEP 1 · Story Design" },
    short: { ko: "이야기 짜기", en: "Story" },
    title: { ko: "로그라인, 인물 관계도, 회차 비트 보조", en: "Logline, Character Arc & Beat Sheet Assist" },
    description: {
      ko: "회차 클리프행어와 대사 호흡을 스토리랩으로 넘겨요.",
      en: "Send episode beats and pacing straight to Story Lab.",
    },
    image: "/brand/ink-tide/jobs/story.webp",
    href: "/story-lab",
    cta: { ko: "스토리랩에서 열기", en: "Open in Story Lab" },
  },
  {
    id: "scroll-pacing",
    category: "story",
    badge: { ko: "STEP 2 · 세로 스크롤 연출", en: "STEP 2 · Scroll Pacing" },
    short: { ko: "콘티 짜기", en: "Storyboard" },
    title: { ko: "모바일 시선 유도, 컷 간격, 말풍선 배치 보조", en: "Mobile Eye-Flow, Cut Spacing & Balloon Assist" },
    description: {
      ko: "컷 간격 여백과 말풍선 읽기 순서를 제안해요.",
      en: "Suggests cut spacing and balloon reading order.",
    },
    image: "/brand/ink-tide/jobs/storyboard.webp",
    href: "/studio/new?lane=blank",
    cta: { ko: "콘티 캔버스 열기", en: "Open Storyboard Canvas" },
  },
  {
    id: "cel-color",
    category: "art",
    badge: { ko: "STEP 3 · 작화와 채색", en: "STEP 3 · Line & Cel Color" },
    short: { ko: "밑색 채우기", en: "Flats" },
    title: { ko: "선화 틈새 보정, 밑색 채우기, 조명 림라이트 보조", en: "Gap-Closed Flats, Cel Shading & Rim-Light Assist" },
    description: {
      ko: "선화 틈을 메우고 밑색·그림자 레이어를 나눠요.",
      en: "Seals line gaps and splits flat and shadow layers.",
    },
    image: "/brand/ink-tide/jobs/flat.webp",
    href: "/studio",
    cta: { ko: "작화 스튜디오 열기", en: "Open Drawing Studio" },
  },
  {
    id: "spatial-2d",
    category: "spatial",
    badge: { ko: "STEP 4 · 3D 공간을 2D로 변환", en: "STEP 4 · 3D Stage to 2D" },
    short: { ko: "3D를 그림으로", en: "3D to art" },
    title: { ko: "3D 배경 · 캐릭터 구도 캡처 및 만화풍 2D 변환", en: "3D Stage Capture & Comic 2D Style Conversion" },
    description: {
      ko: "3D 세트 화각·역광을 웹툰 선화·음영으로 바꿔요.",
      en: "Converts 3D camera angles into webtoon line and cel tones.",
    },
    image: "/brand/ink-tide/jobs/model.webp",
    href: "/studio/generate",
    cta: { ko: "생성 실험실 열기", en: "Open Generative Lab" },
  },
  {
    id: "asset-match",
    category: "spatial",
    badge: { ko: "STEP 5 · 소재 톤 매칭", en: "STEP 5 · Asset Tone Match" },
    short: { ko: "소재 맞추기", en: "Assets" },
    title: { ko: "배경, 브러시, 식자 소재를 작품 톤에 자동으로 맞추기", en: "Background, Brush & SFX Tone Matching" },
    description: {
      ko: "원고 톤에 맞는 3D 소품·효과음을 추천해요.",
      en: "Matches 3D props and SFX to your line weight and palette.",
    },
    image: "/brand/ink-tide/jobs/background.webp",
    href: "/market",
    cta: { ko: "소재 아틀리에 열기", en: "Open Asset Atelier" },
  },
  {
    id: "qa-promo",
    category: "review",
    badge: { ko: "STEP 6 · 마감 검수와 예고편", en: "STEP 6 · Preflight & Promo" },
    short: { ko: "마감 검수", en: "Final check" },
    title: { ko: "누락 채색 · 오탈자 검수 및 무빙툰 예고편 제작", en: "Preflight Diff Check & Moving-Toon Promo Reel" },
    description: {
      ko: "누락 채색·식자를 검수하고 숏폼 예고편을 묶어요.",
      en: "Runs preflight checks and builds short promo reels.",
    },
    image: "/brand/ink-tide/jobs/review.webp",
    href: "/production",
    cta: { ko: "연재 관리 열기", en: "Open series management" },
  },
];
