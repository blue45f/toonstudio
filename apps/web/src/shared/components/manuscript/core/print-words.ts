/**
 * 도장 낱말과 상태 이름 표(ko/en 쌍). 부품과 견본이 같은 표를 읽는다.
 */
import type { Bi, StampKind, StatusMarkKind } from "./print-types";

/** 도장 낱말 표. */
export const STAMP_WORDS: Readonly<Record<StampKind, Bi>> = {
  estimate: { ko: "추정", en: "Estimate" },
  sample: { ko: "견본", en: "Sample" },
  example: { ko: "예시", en: "Example" },
  simulation: { ko: "시뮬레이션", en: "Simulation" },
  planned: { ko: "예정", en: "Planned" },
  blank: { ko: "빈 칸", en: "Blank" },
  done: { ko: "완료", en: "Done" },
  saved: { ko: "저장됨", en: "Saved" },
};

/** 정직 표시 다섯 — 판 채움 없이 언제나 먹 한 색(주홍 도장이 오류처럼 읽히지 않게). */
export const HONEST_STAMPS: ReadonlySet<StampKind> = new Set(["estimate", "sample", "example", "simulation", "planned"]);

/** 상태 이름(이름표가 없을 때 읽히는 말). */
export const STATUS_MARK_NAMES: Readonly<Record<StatusMarkKind, Bi>> = {
  half: { ko: "진행 중", en: "In progress" },
  alert: { ko: "주의", en: "Attention" },
  blocked: { ko: "막힘", en: "Blocked" },
  draft: { ko: "초안", en: "Draft" },
  done: { ko: "완료", en: "Done" },
  filled: { ko: "채움", en: "Filled" },
  empty: { ko: "빔", en: "Empty" },
};
