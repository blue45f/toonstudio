/**
 * 문지르기 획 저장(`releaseStudioRetouchStroke`): 패널이 고른 "색 섞기"·"가장자리 단단함"이 펜을 뗀 획의 `smudgeStrokeImage`
 * 옵션까지 닿는지 본다. 긋는 동안 보여 주지 못한 획이 저장하면서 처음부터 그려지는 길이다.
 *
 * 지연 로드 런타임(`pixel-edit-brush-runtime`)과 설정 모듈은 실제 것을 쓰고, 이미지 디코드와 Worker 가 필요한
 * `smudgeStrokeImage` 만 모의한다. 그래서 설정을 굳히지 않거나 옵션에 펼쳐 담지 않으면 실패한다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  releaseStudioRetouchStroke,
  type StudioReleasedStrokeTool,
} from "../cuttoon-edit/studio-host-released-retouch-stroke";
import { createReleasedStrokeQueue } from "../workspace/released-stroke-queue";
import {
  DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS,
  setStudioSmudgeMixSettings,
} from "./studio-smudge-mix-settings";

import type { El } from "../studio-element-model";

type SmudgeStrokeImage = typeof import("../workspace/smudge-browser").smudgeStrokeImage;

const mocks = vi.hoisted(() => ({ smudgeStrokeImage: vi.fn<SmudgeStrokeImage>() }));

vi.mock("../workspace/smudge-browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../workspace/smudge-browser")>()),
  smudgeStrokeImage: mocks.smudgeStrokeImage,
}));

const POINTS = [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }];
const BEFORE = "data:image/png;base64,before";
const AFTER = "data:image/png;base64,after";

function harness() {
  const target: El = {
    id: "img", type: "image", src: BEFORE, x: 0, y: 0, width: 200, height: 100, rotation: 0, flipped: true,
  };
  const elementsRef: { current: readonly El[] } = { current: [target] };
  const commit = vi.fn(() => { elementsRef.current = [{ ...target }]; return true; });
  const report = vi.fn();
  const saving = vi.fn();
  const queue = createReleasedStrokeQueue<StudioReleasedStrokeTool>({ onSavingChange: saving });
  mocks.smudgeStrokeImage.mockResolvedValue(AFTER);

  /** 획 하나를 저장하고, 그 호출이 `smudgeStrokeImage` 에 넘긴 인자를 돌려준다. */
  const stroke = async () => {
    mocks.smudgeStrokeImage.mockClear();
    await releaseStudioRetouchStroke({
      settings: { tool: "smudge", radius: 28, strength: 45 },
      elementId: "img",
      points: POINTS,
      drawing: null,
      queue,
      host: {
        elementsRef,
        captureTicket: () => ({ authScopeKey: null, workId: null, accessGeneration: 0, documentGeneration: 0 }),
        canApply: () => true,
        isLocked: () => false,
        commit,
      },
      report,
      failedMessage: "문지르기를 적용하지 못했어요.",
    });
    expect(report.mock.calls).toEqual([[null]]);
    report.mockClear();
    expect(mocks.smudgeStrokeImage).toHaveBeenCalledOnce();
    const [src, points, radiusNorm, strength, options] = mocks.smudgeStrokeImage.mock.calls[0]!;
    if (!options) throw new Error("smudgeStrokeImage 에 옵션이 넘어오지 않았어요.");
    return { src, points, radiusNorm, strength, options };
  };
  return { stroke, target, commit, saving, queue };
}

afterEach(() => {
  setStudioSmudgeMixSettings(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
  mocks.smudgeStrokeImage.mockReset();
});

describe("뗀 문지르기 획 — 색 섞기·가장자리 단단함 설정", () => {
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
    expect(h.commit).toHaveBeenCalledExactlyOnceWith(h.target, AFTER);
    expect(h.saving.mock.calls).toEqual([["smudge", true], ["smudge", false]]);
    expect(h.queue.size()).toBe(0);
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
