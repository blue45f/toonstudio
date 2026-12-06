// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MotionWebtoonCameraFocusPicker } from "./MotionWebtoonCameraFocusPicker";
import { defaultCutBgmCue, defaultCutDirection, type MotionCut } from "./motion-webtoon-model";

const SAMPLE_CUT: MotionCut = {
  id: "cut-focus-1",
  imageUrl: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='400'/>",
  altKo: "포커스 테스트 컷",
  altEn: "Focus test cut",
  direction: defaultCutDirection(),
  transitionIn: "cut",
  bgm: defaultCutBgmCue(),
  dialogues: [],
};

describe("MotionWebtoonCameraFocusPicker", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: "ko" });
  });

  it("프리셋 클릭·스테이지 포인터 좌표 지정·A↔B 반전을 반영하고 영어 모드에서 한글이 남지 않는다", () => {
    const onChangeDirection = vi.fn();

    const { rerender } = render(
      <MotionWebtoonCameraFocusPicker cut={SAMPLE_CUT} onChangeDirection={onChangeDirection} />,
    );

    fireEvent.click(screen.getByTestId("mw-focus-preset-face-to-bubble"));
    expect(onChangeDirection).toHaveBeenCalledWith(
      expect.objectContaining({
        focusStart: { x: 0.36, y: 0.28 },
        focusEnd: { x: 0.64, y: 0.72 },
      }),
    );

    const updatedCut: MotionCut = {
      ...SAMPLE_CUT,
      direction: {
        ...SAMPLE_CUT.direction,
        focusStart: { x: 0.36, y: 0.28 },
        focusEnd: { x: 0.64, y: 0.72 },
      },
    };
    rerender(
      <MotionWebtoonCameraFocusPicker cut={updatedCut} onChangeDirection={onChangeDirection} />,
    );

    expect(screen.getByTestId("mw-camera-focus-readout").textContent).toBe(
      "A(36%,28%) → B(64%,72%)",
    );

    const stage = screen.getByTestId("mw-camera-focus-stage");
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 400,
      width: 200,
      height: 400,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(stage, { clientX: 150, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(stage, { clientX: 150, clientY: 100, pointerId: 1 });
    expect(onChangeDirection).toHaveBeenLastCalledWith(
      expect.objectContaining({
        focusStart: { x: 0.36, y: 0.28 },
        focusEnd: { x: 0.75, y: 0.25 },
      }),
    );

    fireEvent.click(screen.getByTestId("mw-focus-swap-btn"));
    expect(onChangeDirection).toHaveBeenLastCalledWith(
      expect.objectContaining({
        focusStart: { x: 0.64, y: 0.72 },
        focusEnd: { x: 0.36, y: 0.28 },
      }),
    );

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    rerender(
      <MotionWebtoonCameraFocusPicker cut={updatedCut} onChangeDirection={onChangeDirection} />,
    );
    expect(screen.getByTestId("mw-camera-focus-picker").textContent).not.toMatch(/[가-힣]/u);
  });
});
