// @vitest-environment jsdom
/**
 * 리퀴파이 효과 양 보관소 시험: 목표 비율 자르기, 결과 src 별 기억·기본 100%·한도 넘으면 오래된 것부터
 * 지우기, 바뀐 것이 없으면 알리지 않음, 훅의 % 구독, 패널 처리기가 목표를 맡기고 "adjust" 를 부르는지 본다.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_LIQUIFY_ADJUST_MEMORY_LIMIT,
  readStudioLiquifyAdjustAmount,
  readStudioLiquifyAdjustTarget,
  rememberStudioLiquifyAdjustAmount,
  setStudioLiquifyAdjustTarget,
  studioLiquifyAdjustHandler,
  subscribeStudioLiquifyAdjustAmounts,
  useStudioLiquifyAdjustPercent,
} from "./studio-liquify-adjust-store";

afterEach(() => {
  cleanup();
  setStudioLiquifyAdjustTarget(1);
});

describe("리퀴파이 효과 양 보관소", () => {
  it("목표 비율은 0..1 로 자르고 숫자가 아니면 그대로 둔다", () => {
    expect(readStudioLiquifyAdjustTarget()).toBe(1);
    setStudioLiquifyAdjustTarget(1.7);
    expect(readStudioLiquifyAdjustTarget()).toBe(1);
    setStudioLiquifyAdjustTarget(-0.2);
    expect(readStudioLiquifyAdjustTarget()).toBe(0);
    setStudioLiquifyAdjustTarget(0.35);
    setStudioLiquifyAdjustTarget(Number.NaN);
    expect(readStudioLiquifyAdjustTarget()).toBe(0.35);
  });

  it("효과 양으로 만든 결과만 그 비율을 기억하고 나머지는 100% 로 본다", () => {
    expect(readStudioLiquifyAdjustAmount(undefined)).toBe(1);
    expect(readStudioLiquifyAdjustAmount("stroke-result")).toBe(1);
    rememberStudioLiquifyAdjustAmount("adjusted-40", 0.4);
    rememberStudioLiquifyAdjustAmount("adjusted-zero", 0);
    expect(readStudioLiquifyAdjustAmount("adjusted-40")).toBe(0.4);
    expect(readStudioLiquifyAdjustAmount("adjusted-zero")).toBe(0);
    rememberStudioLiquifyAdjustAmount("adjusted-40", Number.NaN);
    expect(readStudioLiquifyAdjustAmount("adjusted-40")).toBe(0.4);
  });

  it("한도를 넘으면 가장 오래 쓰지 않은 결과부터 잊는다", () => {
    rememberStudioLiquifyAdjustAmount("keep-me", 0.2);
    for (let index = 0; index < STUDIO_LIQUIFY_ADJUST_MEMORY_LIMIT - 1; index += 1) {
      rememberStudioLiquifyAdjustAmount(`filler-${index}`, 0.5);
    }
    // 다시 기억하면 가장 최근 것이 되어 다음 하나가 들어와도 남는다.
    rememberStudioLiquifyAdjustAmount("keep-me", 0.2);
    rememberStudioLiquifyAdjustAmount("newest", 0.9);
    expect(readStudioLiquifyAdjustAmount("keep-me")).toBe(0.2);
    expect(readStudioLiquifyAdjustAmount("filler-0")).toBe(1);
    expect(readStudioLiquifyAdjustAmount("newest")).toBe(0.9);
  });

  it("비율이 바뀔 때만 구독자를 부르고 해제하면 더 부르지 않는다", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStudioLiquifyAdjustAmounts(listener);
    rememberStudioLiquifyAdjustAmount("notify", 0.3);
    rememberStudioLiquifyAdjustAmount("notify", 0.3);
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    rememberStudioLiquifyAdjustAmount("notify", 0.6);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("훅은 선택 이미지 src 의 효과 양을 % 정수로 보이고 기억이 바뀌면 다시 그린다", () => {
    const { result, rerender } = renderHook(({ src }: { src: string | undefined }) => useStudioLiquifyAdjustPercent(src), {
      initialProps: { src: "hook-target" as string | undefined },
    });
    expect(result.current).toBe(100);
    act(() => rememberStudioLiquifyAdjustAmount("hook-target", 0.374));
    expect(result.current).toBe(37);
    rerender({ src: undefined });
    expect(result.current).toBe(100);
  });

  it("패널 처리기는 % 를 목표 비율로 맡기고 보정 모드 adjust 를 부른다", () => {
    const refine = vi.fn((mode: "adjust") => {
      expect(mode).toBe("adjust");
      expect(readStudioLiquifyAdjustTarget()).toBe(0.25);
    });
    studioLiquifyAdjustHandler(refine)(25);
    expect(refine).toHaveBeenCalledOnce();
  });
});
