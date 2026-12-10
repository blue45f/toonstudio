/**
 * 문지르기 획 반영(`runStudioSmudgeStroke`): 패널이 고른 "색 섞기"·"가장자리 단단함"이 획을 반영하는 시점에 읽혀
 * `smudgeStrokeImage` 옵션까지 닿는지 본다.
 *
 * 지연 로드 런타임(`studio-pixel-edit-brush-runtime`)과 설정 모듈은 실제 것을 쓰고, 이미지 디코드와 Worker 가 필요한
 * `smudgeStrokeImage` 만 모의한다. 그래서 런타임이 설정 읽기를 내보내지 않거나, 호스트가 그 값을 옵션에 펼쳐 담지 않으면
 * 실패한다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioSmudgeStroke } from "../studio-cuttoon-edit/studio-host-wave5-pixel-stroke-helpers";
import { loadStudioPixelEditBrushRuntime } from "../studio-page-editor-runtime-loaders";
import {
  DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS,
  getStudioSmudgeStrokeMixOptions,
  setStudioSmudgeMixSettings,
} from "./studio-smudge-mix-settings";

import type { El } from "../studio-element-model";

type SmudgeStrokeImage = typeof import("../studio-smudge-browser").smudgeStrokeImage;

const mocks = vi.hoisted(() => ({ smudgeStrokeImage: vi.fn<SmudgeStrokeImage>() }));

vi.mock("../studio-smudge-browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../studio-smudge-browser")>()),
  smudgeStrokeImage: mocks.smudgeStrokeImage,
}));

const POINTS = [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }];
const BEFORE = "data:image/png;base64,before";
const AFTER = "data:image/png;base64,after";

function harness() {
  const target: El = {
    id: "img", type: "image", src: BEFORE, x: 0, y: 0, width: 200, height: 100, rotation: 0, flipped: true,
  };
  const commitUpdatedSrc = vi.fn();
  const setError = vi.fn();
  const setSmudgeBusy = vi.fn();
  const smudgeAbortRef: { current: AbortController | null } = { current: null };
  mocks.smudgeStrokeImage.mockResolvedValue(AFTER);

  /** 획 하나를 반영하고, 그 호출이 `smudgeStrokeImage` 에 넘긴 인자를 돌려준다. */
  const stroke = async () => {
    mocks.smudgeStrokeImage.mockClear();
    await runStudioSmudgeStroke({
      elId: "img",
      points: POINTS,
      smudgeBusy: false,
      smudgeAbortRef,
      activeElementsRef: { current: [target] },
      activeSurfaceReviewLocked: false,
      groups: [],
      smudgeRadius: 28,
      smudgeStrength: 45,
      captureStudioMutationTicket: () => ({ authScopeKey: null, workId: null, accessGeneration: 0, documentGeneration: 0 }),
      canApplyStudioMutation: () => true,
      isLatestLayerContentMutationLocked: () => false,
      commitUpdatedSrc,
      setSmudgeBusy,
      setError,
      applyFailedMessage: "문지르기를 적용하지 못했어요.",
    });
    expect(setError.mock.calls).toEqual([[null]]);
    setError.mockClear();
    expect(mocks.smudgeStrokeImage).toHaveBeenCalledOnce();
    const [src, points, radiusNorm, strength, options] = mocks.smudgeStrokeImage.mock.calls[0]!;
    if (!options) throw new Error("smudgeStrokeImage 에 옵션이 넘어오지 않았어요.");
    return { src, points, radiusNorm, strength, options };
  };
  return { stroke, target, commitUpdatedSrc, setSmudgeBusy, smudgeAbortRef };
}

afterEach(() => {
  setStudioSmudgeMixSettings(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
  mocks.smudgeStrokeImage.mockReset();
});

describe("runStudioSmudgeStroke — 색 섞기·가장자리 단단함 설정", () => {
  it("지연 로드 런타임이 설정 읽기를 내보낸다", async () => {
    const runtime = await loadStudioPixelEditBrushRuntime();
    expect(runtime.getStudioSmudgeStrokeMixOptions).toBe(getStudioSmudgeStrokeMixOptions);
    expect(runtime.smudgeStrokeImage).toBe(mocks.smudgeStrokeImage);
  });

  it("기본 설정이면 smudgeStrokeImage 옵션이 설정이 생기기 전과 같은 항목뿐이다", async () => {
    const h = harness();
    const call = await h.stroke();

    expect(call.src).toBe(BEFORE);
    expect(call.points).toBe(POINTS);
    expect(call.radiusNorm).toBe(28 / 200);
    expect(call.strength).toBe(0.45);
    expect(Object.keys(call.options).toSorted()).toEqual(["flipX", "flipY", "signal"]);
    expect(call.options.flipX).toBe(true);
    expect(call.options.flipY).toBeUndefined();
    expect(call.options.signal).toBeInstanceOf(AbortSignal);
    expect(h.commitUpdatedSrc).toHaveBeenCalledExactlyOnceWith(h.target, AFTER);
    expect(h.setSmudgeBusy.mock.calls).toEqual([[true], [false]]);
    expect(h.smudgeAbortRef.current).toBeNull();
  });

  it("물감 방식·단단함 40 % 를 고르면 hardness 0.4 와 mixModel pigment 가 옵션에 실린다", async () => {
    const h = harness();
    setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 40 });
    const { options } = await h.stroke();

    expect(options.hardness).toBe(0.4);
    expect(options.mixModel).toBe("pigment");
    // 설정이 반전·취소 신호를 덮어쓰거나 밀어내지 않는다.
    expect(Object.keys(options).toSorted()).toEqual(["flipX", "flipY", "hardness", "mixModel", "signal"]);
    expect(options.flipX).toBe(true);
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("획마다 그 시점의 설정을 읽는다", async () => {
    const h = harness();
    setStudioSmudgeMixSettings({ mixModel: "pigment" });
    expect(Object.keys((await h.stroke()).options).toSorted()).toEqual(["flipX", "flipY", "mixModel", "signal"]);

    setStudioSmudgeMixSettings({ mixModel: "rgb", hardnessPercent: 100 });
    const hard = (await h.stroke()).options;
    expect(hard.hardness).toBe(1);
    expect(Object.keys(hard).toSorted()).toEqual(["flipX", "flipY", "hardness", "signal"]);

    setStudioSmudgeMixSettings(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
    expect(Object.keys((await h.stroke()).options).toSorted()).toEqual(["flipX", "flipY", "signal"]);
  });
});
