/**
 * 운세 페이지 데이터 계약 — 운세 결과·사주·타로 타입과 탭 메타, 오행 표시 상수.
 * (2026-10-03 파일 크기 래칫 해소로 FortunePage에서 추출 — 동작 변경 없음.)
 */

import type { SceneId } from "@/shared/components/scene/scene-media";
import type { TarotSpreadId } from "@toonstudio/contracts/fortune";

import type { FortunePanel } from "./fortune-types";
import type { Title } from "@/shared/lib/types";

export interface Character {
  id: string;
  name: string;
  origin: string;
  greeting: string;
  avatarUrl: string;
}

export interface SajuPillar {
  kan: string;
  ji: string;
  kanKorean: string;
  jiKorean: string;
  elementKan: string;
  elementJi: string;
}

export interface SajuData {
  birthTimeKnown?: boolean;
  calculationNotes?: string[];
  yearPillar: SajuPillar;
  monthPillar: SajuPillar;
  dayPillar: SajuPillar;
  hourPillar: SajuPillar;
  elementsRatio: {
    wood: number;
    fire: number;
    earth: number;
    metal: number;
    water: number;
  };
}

export interface TarotCardData {
  id: number;
  name: string;
  nameEn: string;
  type: "upright" | "reversed";
  keywords: string[];
  description: string;
  positionMeaningKo?: string;
}

export interface TodayFortuneData {
  score: number;
  color: string;
  direction: string;
  time: string;
  luckyNumber: number;
}

// 백엔드 명리 분석(사주/오늘 일진/궁합) — 응답에 포함, 공유 카드·표시에 사용
export interface SajuAnalysisData {
  dayMasterKan: string;
  dayMasterElement: string;
  yinYang: string;
  strength: string;
  dominantTenGod: string;
  usefulElement: string;
  usefulElementEn: string;
  personality: string;
  summary: string;
}
export interface IljinData {
  todayPillar: string;
  relationTenGod: string;
  themeName: string;
  themeFocus: string;
  score: number;
}
export interface CompatData {
  score: number;
  grade: string;
  factors: string[];
  positives?: string[];
  cautions?: string[];
  elementComplement?: number;
}
export interface ZodiacData {
  id: string;
  ko: string;
  en: string;
  glyph: string;
  element: string;
  dateRange: string;
  traits: string[];
  ruling: string;
  score: number;
  luckyColor: string;
  luckyNumber: number;
}

export interface YearLuckData {
  year: number;
  kanji: string;
  relationTenGod: string;
  themeName: string;
  themeFocus: string;
  score: number;
}

export interface FortuneResult {
  interpretation: string;
  panels?: FortunePanel[];
  saju?: SajuData;
  yearLuck?: { thisYear: YearLuckData; nextYear: YearLuckData };
  mySaju?: SajuData;
  partnerSaju?: SajuData;
  card?: TarotCardData;
  cards?: (TarotCardData & { position?: string })[];
  spread?: TarotSpreadId;
  today?: TodayFortuneData;
  analysis?: SajuAnalysisData | null;
  iljin?: IljinData | null;
  categories?: { love: number; money: number; work: number; health: number } | null;
  compat?: CompatData;
  zodiac?: ZodiacData;
  luckyElement?: string | null;
  score?: number;
  query?: string;
  recommendations: Title[];
}

export type FortuneTab = "today" | "monthly" | "yearly" | "saju" | "compatibility" | "tarot" | "prescription" | "zodiac";

// 탭 메타데이터 단일 소스 — 라벨·히어로 영문·태그라인을 한 곳에서 관리.
// (기존 TAB_LABEL_KO + 탭 배열 + 헤더 삼항 체인을 대체)
export const FORTUNE_TAB_META: Record<FortuneTab, { labelKo: string; labelEn: string; taglineKo: string }> = {
  today: { labelKo: "오늘의 운세", labelEn: "Today", taglineKo: "오늘 하루의 종합 운세 기운" },
  monthly: { labelKo: "월간 운세", labelEn: "This month", taglineKo: "이번 달의 흐름과 테마" },
  yearly: { labelKo: "연간 운세", labelEn: "This year", taglineKo: "올해의 큰 흐름과 월별 운세" },
  zodiac: { labelKo: "별자리", labelEn: "Zodiac", taglineKo: "생일로 보는 별자리 오늘의 운세" },
  saju: { labelKo: "사주팔자", labelEn: "Four pillars", taglineKo: "생년월일 오행 밸런스 결과" },
  compatibility: { labelKo: "인연 궁합", labelEn: "Compatibility", taglineKo: "두 사람의 기운 융합 및 매칭 스코어" },
  prescription: { labelKo: "독서 처방", labelEn: "Book remedy", taglineKo: "당신의 고민을 위로해 줄 맞춤 추천 책장" },
  tarot: { labelKo: "타로 리딩", labelEn: "Tarot", taglineKo: "선택한 카드의 오늘 기운" },
};
/** 운세마다 쪽 머리에 거는 장면. */
/** 운세 첫 화면이 fortune 장면을 쓰므로 여기서는 쓰지 않는다. */
export const FORTUNE_TAB_SCENE: Record<FortuneTab, SceneId> = {
  today: "onecard", monthly: "calendar", yearly: "wall", zodiac: "zodiac",
  saju: "map", compatibility: "pair", prescription: "shelf", tarot: "cards",
};
export const FORTUNE_TAB_ORDER: FortuneTab[] = ["today", "monthly", "yearly", "zodiac", "saju", "compatibility", "prescription", "tarot"];

// 보관함 표시용 짧은 요약
export function fortuneSummary(tab: FortuneTab, r: FortuneResult): string {
  if (tab === "today" && r.today) return `오늘의 운세 ${r.today.score}점`;
  if (tab === "monthly") return "월간 운세";
  if (tab === "yearly") return "연간 운세";
  if (tab === "zodiac" && r.zodiac) return `${r.zodiac.ko} ${r.zodiac.score}점`;
  if (tab === "saju" && r.saju) return `사주 ${r.saju.dayPillar.kanKorean}${r.saju.dayPillar.jiKorean}일주`;
  if (tab === "compatibility" && r.compat) return `궁합 ${r.compat.score}%`;
  if (tab === "tarot" && r.card) return `타로 ${r.card.name}`;
  if (tab === "prescription") return "독서 처방";
  return "운세 결과";
}

// FORTUNE_TAB_META.labelKo로 대체됨 (단일 소스)

// 오행 영문키 → 한글 (오늘의 운세 개인화 표시용)
export const ELEMENT_KO: Record<string, string> = {
  wood: "목(木)", fire: "화(火)", earth: "토(土)", metal: "금(金)", water: "수(水)",
};

// 오행 색상 매핑 (ToonStudio 시맨틱 디자인 토큰 세트)
export const ELEMENT_COLORS: Record<string, { bg: string; text: string; dot: string }> = {
  "목": { bg: "bg-good-soft", text: "text-good", dot: "bg-good" },
  "화": { bg: "bg-bad-soft", text: "text-bad", dot: "bg-bad" },
  "토": { bg: "bg-warning-soft", text: "text-warn", dot: "bg-warn" },
  "금": { bg: "bg-raised", text: "text-fg-2", dot: "bg-fg-3" },
  "수": { bg: "bg-info-soft", text: "text-cool", dot: "bg-cool" },
};

// KST 기준 오늘 날짜 문자열 — 이벤트 핸들러에서만 호출 (렌더 경로 아님)
export function kstDateString(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
