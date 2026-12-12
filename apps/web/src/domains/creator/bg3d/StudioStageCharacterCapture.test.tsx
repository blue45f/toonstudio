// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageCharacterCapture, type StudioStageCharacterCaptureHost } from "./StudioStageCharacterCapture";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const host: StudioStageCharacterCaptureHost = {
  sharedCharacters: [{ elementId: "a", label: "주연" }, { elementId: "b", label: "친구" }],
  sharedCharacterCaptureElementIds: ["b", "a"],
  includeSharedCharactersInCapture: true,
};

afterEach(cleanup);

describe("배경과 인물의 출력 상태", () => {
  it("순서가 달라도 정확히 같은 두 명이 준비됐을 때만 포함으로 표시한다", () => {
    const view = render(<StudioStageCharacterCapture h={host} busy={false} />);
    expect(screen.getByRole("status").textContent).toBe("원고 인물 2명 포함");
    view.rerender(<StudioStageCharacterCapture h={{ ...host, sharedCharacterCaptureElementIds: ["b"] }} busy={false} />);
    expect(screen.getByRole("status").textContent).toBe("인물 준비 중 1/2");
  });

  it.each([
    { sharedCharacterCaptureElementIds: ["a", "a"] },
    { sharedCharacterCaptureElementIds: ["a", "other"] },
    { sharedCharacters: [{ elementId: "a", label: "주연" }, { elementId: "a", label: "복제" }] },
    { sharedCharacterUnavailableCount: 1 },
    { sharedCharacterPreviewOmissionCount: 1 },
    { targetHasLinkedCharacters: true, sharedCharacters: [], sharedCharacterCaptureElementIds: [] },
  ])("인물이 누락되거나 잘못 연결되면 확인 필요로 표시한다 %#", change => {
    render(<StudioStageCharacterCapture h={{ ...host, ...change }} busy={false} />);
    expect(screen.getByRole("status").textContent).toBe("출력할 인물 확인 필요");
  });

  it("저장된 배경만 출력하는 경우와 인물을 새로 연결하는 경우를 구분한다", () => {
    const select = vi.fn();
    const saved = { ...host, selectSharedStageMutation: select, targetHasSavedSharedScene: true };
    const view = render(<StudioStageCharacterCapture h={saved} busy />);
    fireEvent.click(screen.getByRole("button"));
    expect(select).not.toHaveBeenCalled();
    view.rerender(<StudioStageCharacterCapture h={saved} busy={false} />);
    fireEvent.click(screen.getByRole("button"));
    expect(select).toHaveBeenLastCalledWith("refresh");
    view.rerender(<StudioStageCharacterCapture h={{ ...saved, includeSharedCharactersInCapture: false,
      sharedCharacterCaptureElementIds: [] }} busy={false} />);
    fireEvent.click(screen.getByRole("button"));
    expect(select).toHaveBeenLastCalledWith("connect");
    view.rerender(<StudioStageCharacterCapture h={{ ...saved, targetHasLinkedCharacters: true }} busy={false} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
