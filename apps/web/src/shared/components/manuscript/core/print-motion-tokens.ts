/**
 * "인쇄 원고가 찍히는 순서"의 시간 값. CSS 키프레임(print-motion.css)의 기본 시간과 같다.
 */

/** 그림 하나의 움직임 상한. 이보다 길면 schedulePrint 가 비율대로 줄인다. */
export const PRINT_MOTION_BUDGET_MS = 1200;

/** 자동 재생이 동시에 돌 수 있는 그림 수(셋째부터 끝 그림). */
export const PRINT_CONCURRENT_LIMIT = 2;

/** 쪽(문서 로드 + 경로)마다 허용하는 수: 판 맞춤 1 · 스스로 재생 3. */
export const PRINT_PAGE_LIMITS = { hero: 1, auto: 3 } as const;

/** 박자 종류. */
export type PrintBeatKind = "pencil" | "ink" | "plate" | "pop" | "sfx" | "set";

/**
 * 박자마다 기본 길이와 "앞 박자가 끝나기 전 얼마나 겹쳐 들어오나"(lead).
 * 진입 그림 기준 박자: 0–300 밑그림 → 120–720 먹 → 640–920 판 맞춤 → 880–1,090 말풍선 → 980–1,170 효과음.
 */
export const PRINT_BEATS: Readonly<Record<PrintBeatKind, { readonly dur: number; readonly lead: number }>> = {
  pencil: { dur: 260, lead: 0 },
  ink: { dur: 400, lead: 140 },
  plate: { dur: 280, lead: 80 },
  pop: { dur: 200, lead: 40 },
  sfx: { dur: 180, lead: 100 },
  set: { dur: 220, lead: 160 },
};

/** 움직임 동사 열넷 — 계약 시험과 견본이 이 목록을 쓴다. */
export const PRINT_MOTION_VERBS = [
  "pm-pencil", "pm-draw", "pm-register", "pm-bleed", "pm-set", "pm-pop", "pm-sfx",
  "pm-stamp", "pm-drop", "pm-fan", "pm-fall", "pm-grow-x", "pm-cell", "pm-place",
] as const;

/** 동사에 딸린 키프레임(밑그림이 먹 뒤에 지워지는 pm-erase 는 pm-pencil 의 뒷박). */
export const PRINT_MOTION_KEYFRAMES: readonly string[] = [...PRINT_MOTION_VERBS, "pm-erase"];

/** 반복이 허락된 움직임 이름(작업이 있는 동안만 도는 불러오는 중 점). 원고 부품 안에는 0개다. */
export const PRINT_INFINITE_ALLOWLIST: readonly string[] = ["loading-dots"];
