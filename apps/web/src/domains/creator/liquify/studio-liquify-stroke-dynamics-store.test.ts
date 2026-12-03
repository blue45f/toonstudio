// @vitest-environment jsdom
/**
 * 리퀴파이 흐트러짐·관성 보관소 시험: 범위 자르기·반올림, 바뀐 것이 없으면 알리지 않음, 엔진 옵션 변환
 * (0 은 빼고 % → 0..1, 미리보기에는 관성 없음), 훅 구독, 문구 두 로케일의 키 일치를 본다.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_EN,
  STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_KO,
} from "./studio-liquify-stroke-dynamics-i18n";
import {
  readStudioLiquifyStrokeDynamics,
  studioLiquifyStrokeDynamicsOptions,
  subscribeStudioLiquifyStrokeDynamics,
  updateStudioLiquifyStrokeDynamics,
  useStudioLiquifyStrokeDynamics,
} from "./studio-liquify-stroke-dynamics-store";

afterEach(() => {
  cleanup();
  updateStudioLiquifyStrokeDynamics({ distortion: 0, momentum: 0 });
});

describe("리퀴파이 흐트러짐·관성 보관소", () => {
  it("기본값은 둘 다 0 이고 엔진 옵션은 비어 있어 기존 획과 같다", () => {
    expect(readStudioLiquifyStrokeDynamics()).toEqual({ distortion: 0, momentum: 0 });
    expect(studioLiquifyStrokeDynamicsOptions("commit")).toEqual({});
    expect(studioLiquifyStrokeDynamicsOptions("preview")).toEqual({});
  });

  it("범위 밖 값은 0..100 으로 자르고 반올림하며, 숫자가 아니면 이전 값을 둔다", () => {
    updateStudioLiquifyStrokeDynamics({ distortion: 140, momentum: -5 });
    expect(readStudioLiquifyStrokeDynamics()).toEqual({ distortion: 100, momentum: 0 });
    updateStudioLiquifyStrokeDynamics({ momentum: 42.6 });
    expect(readStudioLiquifyStrokeDynamics()).toEqual({ distortion: 100, momentum: 43 });
    updateStudioLiquifyStrokeDynamics({ distortion: Number.NaN });
    expect(readStudioLiquifyStrokeDynamics().distortion).toBe(100);
  });

  it("값이 바뀔 때만 구독자를 부르고 해제하면 더 부르지 않는다", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStudioLiquifyStrokeDynamics(listener);
    updateStudioLiquifyStrokeDynamics({ distortion: 30 });
    updateStudioLiquifyStrokeDynamics({ distortion: 30 });
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    updateStudioLiquifyStrokeDynamics({ momentum: 20 });
    expect(listener).toHaveBeenCalledOnce();
  });

  it("엔진 옵션은 % 를 0..1 로 바꾸고 관성은 확정 굽기에만 넣는다", () => {
    updateStudioLiquifyStrokeDynamics({ distortion: 35, momentum: 60 });
    expect(studioLiquifyStrokeDynamicsOptions("commit")).toEqual({ distortion: 0.35, momentum: 0.6 });
    expect(studioLiquifyStrokeDynamicsOptions("preview")).toEqual({ distortion: 0.35 });
    expect(studioLiquifyStrokeDynamicsOptions("commit", { distortion: 0, momentum: 100 })).toEqual({ momentum: 1 });
  });

  it("훅은 보관소 값을 구독해 다시 그린다", () => {
    const { result } = renderHook(() => useStudioLiquifyStrokeDynamics());
    expect(result.current).toEqual({ distortion: 0, momentum: 0 });
    act(() => updateStudioLiquifyStrokeDynamics({ momentum: 55 }));
    expect(result.current).toEqual({ distortion: 0, momentum: 55 });
  });

  it("문구는 ko·en 이 같은 키를 갖고 비어 있지 않다", () => {
    expect(Object.keys(STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_EN).sort())
      .toEqual(Object.keys(STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_KO).sort());
    for (const text of [
      ...Object.values(STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_KO),
      ...Object.values(STUDIO_LIQUIFY_STROKE_DYNAMICS_I18N_EN),
    ]) {
      expect(text.trim()).not.toBe("");
    }
  });
});
