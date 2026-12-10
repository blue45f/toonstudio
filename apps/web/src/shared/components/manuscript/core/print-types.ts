/**
 * 별색 인쇄 원고 부품의 공용 타입. 뒤 묶음(그림·순서 도식·도표·상태·녹화)이 같은 이름을 쓴다.
 */
import type { SpectrumDomainId } from "@/shared/lib/spectrum-editorial-tokens";

/** 화면에 보이는 짧은 글은 언제나 한국어·영어 쌍으로 받는다. */
export interface Bi {
  readonly ko: string;
  readonly en: string;
}

/** 별색 판 다섯. 휴 36·192·74·250·150 — 보라 대역(270~320)은 없다. */
export type PlateId = "vermilion" | "teal" | "amber" | "blue" | "green";

/** 저장소 정본 구역 도메인(SPECTRUM_DOMAIN_IDS)과 같은 유니온. */
export type SpectrumDomain = SpectrumDomainId;

/** 도장 낱말. 정직 표시(추정·견본·예시·시뮬레이션·예정)는 언제나 먹 한 색이다. */
export type StampKind = "estimate" | "sample" | "example" | "simulation" | "blank" | "done" | "saved" | "planned";

/** 상태 글리프 일곱 — 색을 빼도 모양으로 갈린다. */
export type StatusMarkKind = "half" | "alert" | "blocked" | "draft" | "done" | "filled" | "empty";

/** 효과음: 쓱(그리기) · 탁(완성) · 텅(빈) · 툭(끊김) · 착(저장·붙음) · !(주의) · ?(모름) · 404. */
export type SfxId = "sseuk" | "tak" | "teong" | "tuk" | "chak" | "bang" | "q" | "404";

/** 움직임의 상태. 기본 스타일은 끝 그림이고 움직임은 playing 일 때만 붙는다. */
export type PrintRevealState = "static" | "armed" | "playing" | "done";

/** 무엇이 재생을 시작하나: 화면에 들어올 때 · 세션에 한 번 · 사용자가 누를 때. */
export type PrintRevealTrigger = "view" | "session" | "action";

/** 쪽 예산: 판 맞춤(쪽당 1) · 스스로 재생(쪽당 3) · 스스로 재생하지 않음. */
export type PrintBudget = "hero" | "auto" | "none";

/** viewBox 좌표 한 점. */
export type PrintPoint = readonly [number, number];
