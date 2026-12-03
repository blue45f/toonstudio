/**
 * 리퀴파이 흐트러짐·관성 설정 보관소. 패널(조절)과 획 굽기(미리보기·확정)가 같은 값을 읽는다.
 *
 * 편집기 호스트(파일 크기 래칫 기준선)를 거치지 않도록 모듈 수준 외부 저장소로 두고, 화면은
 * `useSyncExternalStore` 로 구독한다. 값은 화면 %(0..100)이고 엔진 옵션으로 넘길 때 0..1 로 바꾼다.
 * 0 인 값은 옵션에서 빼서 기존 획과 바이트 단위로 같게 하고, 관성은 손을 뗀 뒤의 효과라 확정 굽기에만 넣는다.
 */
import { useSyncExternalStore } from "react";

import {
  LIQUIFY_DISTORTION_DEFAULT,
  LIQUIFY_DISTORTION_RANGE,
  LIQUIFY_MOMENTUM_DEFAULT,
  LIQUIFY_MOMENTUM_RANGE,
} from "../studio-liquify-contract";

export interface StudioLiquifyStrokeDynamicsSettings {
  /** 흐트러짐 %(LIQUIFY_DISTORTION_RANGE). */
  readonly distortion: number;
  /** 관성 %(LIQUIFY_MOMENTUM_RANGE). */
  readonly momentum: number;
}

/** 엔진에 넘기는 0..1 옵션. 0 인 항목은 없다. */
export interface StudioLiquifyStrokeDynamicsOptions {
  readonly distortion?: number;
  readonly momentum?: number;
}

let current: StudioLiquifyStrokeDynamicsSettings = Object.freeze({
  distortion: LIQUIFY_DISTORTION_DEFAULT,
  momentum: LIQUIFY_MOMENTUM_DEFAULT,
});
const listeners = new Set<() => void>();

function clampPercent(
  value: number | undefined,
  range: { readonly min: number; readonly max: number },
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, Math.round(value)));
}

export function readStudioLiquifyStrokeDynamics(): StudioLiquifyStrokeDynamicsSettings {
  return current;
}

/** 범위 밖 값은 자르고, 바뀐 것이 없으면 구독자를 부르지 않는다. */
export function updateStudioLiquifyStrokeDynamics(patch: Partial<StudioLiquifyStrokeDynamicsSettings>): void {
  const distortion = clampPercent(patch.distortion, LIQUIFY_DISTORTION_RANGE, current.distortion);
  const momentum = clampPercent(patch.momentum, LIQUIFY_MOMENTUM_RANGE, current.momentum);
  if (distortion === current.distortion && momentum === current.momentum) return;
  current = Object.freeze({ distortion, momentum });
  for (const listener of [...listeners]) listener();
}

export function subscribeStudioLiquifyStrokeDynamics(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStudioLiquifyStrokeDynamics(): StudioLiquifyStrokeDynamicsSettings {
  return useSyncExternalStore(
    subscribeStudioLiquifyStrokeDynamics,
    readStudioLiquifyStrokeDynamics,
    readStudioLiquifyStrokeDynamics,
  );
}

/** 획 굽기 옵션. 미리보기(손을 떼기 전)에는 관성을 넣지 않는다. */
export function studioLiquifyStrokeDynamicsOptions(
  phase: "preview" | "commit",
  settings: StudioLiquifyStrokeDynamicsSettings = current,
): StudioLiquifyStrokeDynamicsOptions {
  return {
    ...(settings.distortion > 0 ? { distortion: settings.distortion / 100 } : {}),
    ...(phase === "commit" && settings.momentum > 0 ? { momentum: settings.momentum / 100 } : {}),
  };
}
