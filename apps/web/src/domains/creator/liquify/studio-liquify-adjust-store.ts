/**
 * 리퀴파이 효과 양(Procreate Adjust 의 Amount) 보관소.
 *
 * 패널 슬라이더가 고른 목표 비율을 커밋 헬퍼(`studio-host-liquify-session-helpers.ts`)에 넘기고, 효과 양으로
 * 만든 결과 src 마다 적용한 비율을 기억해 실행 취소로 돌아간 상태에서도 슬라이더가 그 비율을 보이게 한다.
 * 편집기 호스트(파일 크기 래칫 기준선)를 거치지 않도록 모듈 수준 외부 저장소로 두고, 화면은
 * `useSyncExternalStore` 로 구독한다. 비율은 0..1 이고 화면은 % 정수로 보인다. 기억은 최근
 * `STUDIO_LIQUIFY_ADJUST_MEMORY_LIMIT` 개 결과만 둔다(세션 이력 4개보다 넉넉하다).
 */
import { useSyncExternalStore } from "react";

export const STUDIO_LIQUIFY_ADJUST_MEMORY_LIMIT = 16;

let target = 1;
const remembered = new Map<string, number>();
const listeners = new Set<() => void>();

function clampRatio(value: number): number | null {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}

/** 다음 효과 양 커밋이 쓸 목표 비율(0..1). 숫자가 아니면 바꾸지 않는다. */
export function setStudioLiquifyAdjustTarget(ratio: number): void {
  const next = clampRatio(ratio);
  if (next !== null) target = next;
}

export function readStudioLiquifyAdjustTarget(): number {
  return target;
}

/** 효과 양 커밋이 만든 결과 src 와 그 비율을 기억한다. 한도를 넘으면 가장 오래된 것부터 지운다. */
export function rememberStudioLiquifyAdjustAmount(resultSrc: string, ratio: number): void {
  const next = clampRatio(ratio);
  if (next === null) return;
  const changed = remembered.get(resultSrc) !== next;
  remembered.delete(resultSrc);
  remembered.set(resultSrc, next);
  while (remembered.size > STUDIO_LIQUIFY_ADJUST_MEMORY_LIMIT) {
    const oldest = remembered.keys().next();
    if (oldest.done) break;
    remembered.delete(oldest.value);
  }
  if (changed) for (const listener of [...listeners]) listener();
}

/** 이 src 에 적용한 효과 양 비율. 효과 양으로 만든 결과가 아니면 1(100%). */
export function readStudioLiquifyAdjustAmount(src: string | undefined): number {
  return src === undefined ? 1 : remembered.get(src) ?? 1;
}

export function subscribeStudioLiquifyAdjustAmounts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 선택 이미지 src 의 효과 양을 % 정수로 구독한다. */
export function useStudioLiquifyAdjustPercent(src: string | undefined): number {
  const read = () => Math.round(readStudioLiquifyAdjustAmount(src) * 100);
  return useSyncExternalStore(subscribeStudioLiquifyAdjustAmounts, read, read);
}

/** 패널이 놓은 % 를 목표로 맡기고 보정 커밋("adjust")을 부르는 처리기. */
export function studioLiquifyAdjustHandler(refine: (mode: "adjust") => void): (percent: number) => void {
  return (percent) => {
    setStudioLiquifyAdjustTarget(percent / 100);
    refine("adjust");
  };
}
