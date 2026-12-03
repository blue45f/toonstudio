/**
 * 리퀴파이 복원·매끄럽게·효과 양 세션의 상태 계약 — 세션 타입과 보정 모드 목록.
 *
 * 세션 찾기·사용 가능 판정은 호스트 보관소(`studio-cuttoon-edit/studio-host-liquify-session-store.ts`),
 * 이력 갱신은 `studio-liquify-session-history.ts`, 필드 합성·보정은 `studio-liquify-session-field.ts`(Worker 전용)에 있다.
 */
import type { LiquifyDisplacementField } from "../studio-liquify";

export const STUDIO_LIQUIFY_SESSION_REFINE_MODES = ["reconstruct", "smooth", "adjust"] as const;
export type StudioLiquifySessionRefineMode = (typeof STUDIO_LIQUIFY_SESSION_REFINE_MODES)[number];

/** 효과 양(Procreate Adjust 의 Amount)으로 만든 상태가 쥐는 기준. */
export interface StudioLiquifyAdjustState {
  /** 효과 양을 처음 고른 상태의 누적 필드 — 비율의 기준(100%). */
  readonly reference: LiquifyDisplacementField;
  /** 기준에 곱한 비율(0..1). */
  readonly amount: number;
}

export interface StudioLiquifyRefinementSession {
  /** 요소 id 는 페이지마다 따로라 페이지까지 같아야 이어 쓴다. */
  readonly pageId: string;
  readonly elementId: string;
  /** 세션 첫 리퀴파이 획 직전의 원본 src — 복원의 목표. */
  readonly baseSrc: string;
  /** 이 세션 상태가 커밋한 결과 src. 요소 src 와 같을 때만 이 상태를 이어 쓴다. */
  readonly resultSrc: string;
  /** 필드가 만들어진 원본 자연 픽셀 크기. */
  readonly width: number;
  readonly height: number;
  /** 원본 기준 누적 역방향 변위: 결과(x) = 원본(x − D(x)). */
  readonly field: LiquifyDisplacementField;
  /** 0이 아닌 변위가 남아 있는지(Worker 가 계산해 돌려준 값). */
  readonly hasDisplacement: boolean;
  /**
   * 효과 양으로 만든 상태면 그 기준과 비율. 효과 양은 기준에 대한 절대 비율이라 0% 로 내렸다가 다시 올릴
   * 수 있다. 새 획·복원·매끄럽게는 이 값을 지워 그 결과를 새 100% 로 삼는다.
   */
  readonly adjust?: StudioLiquifyAdjustState | undefined;
}
