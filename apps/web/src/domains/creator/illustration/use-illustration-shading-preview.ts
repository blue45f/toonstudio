import { useCallback, useLayoutEffect, useRef } from "react";

import type { RegionRectBounds } from "../generative/layered-stage-canvas-engine";
import type { IllustrationToolOptions } from "./illustration-tool-catalog";

export interface IllustrationShadingPreviewInput {
  readonly enabled: boolean;
  readonly blocked: boolean;
  readonly options: IllustrationToolOptions;
  readonly sourceMode: "current" | "upload" | "none";
  readonly sourceDataUrl?: string;
  readonly sourceVersion: number;
  readonly documentIdentity: string;
  readonly documentRevision: number;
  readonly region: RegionRectBounds;
  readonly onRun: () => void;
}

interface PreviewRuntime {
  enabled: boolean;
  blocked: boolean;
  current: readonly unknown[] | null;
  handled: readonly unknown[] | null;
  pending: readonly unknown[] | null;
  timer: ReturnType<typeof globalThis.setTimeout> | null;
  run: () => void;
}

function sameInput(left: readonly unknown[] | null, right: readonly unknown[] | null): boolean {
  return left !== null && right !== null && left.length === right.length
    && left.every((value, index) => Object.is(value, right[index]));
}

function clearPending(runtime: PreviewRuntime): void {
  if (runtime.timer !== null) globalThis.clearTimeout(runtime.timer);
  runtime.timer = null;
  runtime.pending = null;
}

/** 입력별로 한 번 예약한다. 자신의 busy 해제는 입력 변경이 아니며 외부 잠금 중 변경은 유지한다. */
export function useIllustrationShadingPreview(input: IllustrationShadingPreviewInput): () => void {
  const runtime = useRef<PreviewRuntime>({ enabled: false, blocked: true, current: null, handled: null,
    pending: null, timer: null, run: () => undefined });
  useLayoutEffect(() => () => {
    const state = runtime.current;
    clearPending(state);
    state.enabled = false; state.current = null; state.handled = null;
  }, []);
  useLayoutEffect(() => {
    const state = runtime.current;
    const { options, region } = input;
    const values = [options.lightAzimuth, options.lightElevation, options.lightStrength, options.shadowStyle,
      options.transparentOutput, input.sourceMode, input.sourceDataUrl, input.sourceVersion,
      input.documentIdentity, input.documentRevision, region.kind, region.x, region.y, region.width, region.height];
    state.current = values; state.blocked = input.blocked; state.run = input.onRun;
    if (!input.enabled) {
      clearPending(state); state.enabled = false; state.handled = null;
      return;
    }
    if (!state.enabled) state.handled = null;
    state.enabled = true;
    if (sameInput(state.handled, values) || input.blocked) { clearPending(state); return; }
    if (state.timer !== null && sameInput(state.pending, values)) return;
    clearPending(state);
    state.pending = values;
    state.timer = globalThis.setTimeout(() => {
      state.timer = null; state.pending = null;
      if (!state.enabled || state.blocked || !sameInput(state.current, values)) return;
      // 실행으로 busy가 바뀌기 전에 기록해, 완료 직후 같은 입력이 다시 예약되지 않게 한다.
      state.handled = values;
      state.run();
    }, 180);
  });
  // 사용자 취소와 수동 실행 모두 현재 예약을 소비한다. 다음 입력 변경·재활성화는 새로 예약된다.
  return useCallback(() => {
    const state = runtime.current;
    clearPending(state);
    state.handled = state.current;
  }, []);
}
