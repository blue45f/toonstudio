// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";
import type { StudioAsset } from "../assets/asset-library";
import type { SerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionEpisode,
} from "../motion-webtoon/motion-webtoon-model";

import { MotionBookWorkspaceModal } from "./MotionBookWorkspaceModal";

const listSerialReverseAssetMetadataMock = vi.fn<() => Promise<readonly SerialReverseAssetMetadata[]>>(
  async () => [],
);
const listAssetsMock = vi.fn<() => Promise<StudioAsset[]>>(async () => []);

vi.mock("../assets/serial-reverse-asset-store", () => ({
  listSerialReverseAssetMetadata: () => listSerialReverseAssetMetadataMock(),
}));

vi.mock("../assets/asset-library", async () => {
  const actual = await vi.importActual<typeof import("../assets/asset-library")>("../assets/asset-library");
  return {
    ...actual,
    listAssets: () => listAssetsMock(),
  };
});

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

  it("listAssets()에서 assetId 및 contentHash로 실제 dataUrl 이미지를 찾아 2.5D 패럴랙스 층에 렌더링한다", async () => {
    const bgHash = `sha256:${"a".repeat(64)}` as const;
    const fgHash = `sha256:${"b".repeat(64)}` as const;
    const bgDataUrl = "data:image/png;base64,QkdfSU1BR0U=";
    const fgDataUrl = "data:image/png;base64,RkdfSU1BR0U=";
    const confirmedRights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-28T00:00:00.000Z",
      source: {
        fileName: "episode-1.png",
        mimeType: "image/png",
        sizeBytes: 128,
        width: 800,
        height: 1200,
        sha256: "a".repeat(64),
      },
    });

    listSerialReverseAssetMetadataMock.mockResolvedValueOnce([
      {
        assetId: "serial-bg-direct",
        contentHash: bgHash,
        name: "노을 옥상 배경",
        role: "serial-bg",
        episode: "1화",
        tags: [],
        palette: ["#1e293b"],
        sourceRights: confirmedRights,
        savedAt: 200,
      },
      {
        assetId: "serial-fg-by-hash",
        contentHash: fgHash,
        name: "주인공 스탠딩",
        role: "serial-fg",
        episode: "1화",
        tags: [],
        palette: ["#cbd5e1"],
        sourceRights: confirmedRights,
        savedAt: 100,
      },
    ]);
    listAssetsMock.mockResolvedValueOnce([
      {
        id: "serial-bg-direct",
        name: "노을 옥상 배경",
        dataUrl: bgDataUrl,
        width: 800,
        height: 1200,
        createdAt: 200,
      },
      {
        id: "different-local-id",
        name: "주인공 원본",
        dataUrl: fgDataUrl,
        contentHash: fgHash,
        width: 500,
        height: 900,
        createdAt: 100,
      },
    ]);

    render(<MotionBookWorkspaceModal episode={makeEpisode()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "역자산 2.5D" }));

    await waitFor(() => {
      const stage = screen.getByTestId("parallax-live-stage");
      const bgImg = stage.querySelector('[data-plane="bg-sky"] img') as HTMLImageElement | null;
      const fgImg = stage.querySelector('[data-plane="character"] img') as HTMLImageElement | null;
      expect(bgImg?.getAttribute("src")).toBe(bgDataUrl);
      expect(fgImg?.getAttribute("src")).toBe(fgDataUrl);
    });
  });
});
