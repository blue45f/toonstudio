// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionEpisode,
} from "../motion-webtoon/motion-webtoon-model";

import { MotionBookWorkspaceModal } from "./MotionBookWorkspaceModal";

const listSerialReverseAssetMetadataMock = vi.fn(async () => []);

vi.mock("../assets/serial-reverse-asset-store", () => ({
  listSerialReverseAssetMetadata: () => listSerialReverseAssetMetadataMock(),
}));

function makeEpisode(): MotionEpisode {
  return {
    id: "ep-1",
    titleKo: "테스트 회차",
    titleEn: "Test Episode",
    characters: [],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "data:image/png;base64,YQ==",
        altKo: "첫 컷",
        altEn: "First cut",
        direction: defaultCutDirection(),
        transitionIn: "cut",
        bgm: defaultCutBgmCue(),
        dialogues: [
          {
            id: "dlg-1",
            text: "안녕!",
            characterId: "narrator",
            startOffsetSeconds: 0,
          },
        ],
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MotionBookWorkspaceModal", () => {
  it("가이드 뷰 리더 탭과 역자산 2.5D 탭 모두에서 Escape 한 번으로 닫고 포커스를 복원한다", async () => {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.textContent = "모션북 열기";
    document.body.appendChild(trigger);
    trigger.focus();

    const onClose = vi.fn();
    const { unmount } = render(<MotionBookWorkspaceModal episode={makeEpisode()} onClose={onClose} />);
    await waitFor(() => expect(listSerialReverseAssetMetadataMock).toHaveBeenCalledTimes(1));

    const closeBtn = screen.getByRole("button", { name: "모션북 닫기" });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "역자산 2.5D" }));
    expect(screen.getByTestId("motion-book-parallax-bridge")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(onClose).toHaveBeenCalledTimes(2);

    const prevented = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
    prevented.preventDefault();
    window.dispatchEvent(prevented);
    expect(onClose).toHaveBeenCalledTimes(2);

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("닫기 전 포커스 요소가 DOM에서 사라져도 오류 없이 정리된다", async () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();

    const { unmount } = render(<MotionBookWorkspaceModal episode={makeEpisode()} onClose={vi.fn()} />);
    await waitFor(() => expect(listSerialReverseAssetMetadataMock).toHaveBeenCalledTimes(1));
    trigger.remove();

    expect(() => unmount()).not.toThrow();
  });
});
