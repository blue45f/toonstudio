// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAssetMenuPanel } from "./StudioAssetMenuPanel";

import type { StudioAssetMenuPanelProps } from "./StudioAssetMenuPanel";
import type { SharedAssetCatalogItem } from "@/platform/creator-client";

afterEach(cleanup);

const LOCAL_ASSET = {
  id: "local-1",
  name: "내 배경 소재",
  dataUrl: "data:image/png;base64,AA",
  width: 512,
  height: 512,
  createdAt: 1,
  kind: "imported" as const,
};

const SHARED_ASSET: SharedAssetCatalogItem = {
  id: "shared-1",
  name: "커뮤니티 배경",
  previewDataUrl: "data:image/png;base64,AA",
  previewWidth: 160,
  previewHeight: 160,
  previewAvailable: true,
  width: 512,
  height: 512,
  kind: "image",
  downloads: 1,
  author: { id: "other-author", name: "다른 작가", avatar: "" },
  isOwner: false,
  createdAt: "2026-07-11T00:00:00.000Z",
};

function makeProps(overrides: Partial<StudioAssetMenuPanelProps> = {}): StudioAssetMenuPanelProps {
  return {
    assetTab: "mine",
    setAssetTab: vi.fn(),
    onUploadAsset: vi.fn(),
    assetPrompt: "",
    setAssetPrompt: vi.fn(),
    assetPromptName: "",
    setAssetPromptName: vi.fn(),
    assetPromptSize: "1024x1024",
    setAssetPromptSize: vi.fn(),
    assetPromptQuality: "medium",
    setAssetPromptQuality: vi.fn(),
    assetGenerating: false,
    onGenerateAsset: vi.fn(),
    assetSearchQuery: "",
    setAssetSearchQuery: vi.fn(),
    assetSortOrder: "newest",
    setAssetSortOrder: vi.fn(),
    favoriteState: { version: 1, ids: [] },
    favoriteOnly: false,
    setFavoriteOnly: vi.fn(),
    onToggleFavorite: vi.fn(),
    assets: [LOCAL_ASSET],
    assetsLoading: false,
    renamingAssetId: null,
    setRenamingAssetId: vi.fn(),
    renamingAssetName: "",
    setRenamingAssetName: vi.fn(),
    handleRenameAsset: vi.fn(),
    onUseLocalAsset: () => true,
    onShareAsset: vi.fn(),
    onDeleteAsset: vi.fn(),
    publishingId: null,
    shared: [SHARED_ASSET],
    sharedLoading: false,
    sharedLoadingMore: false,
    sharedHasMore: false,
    sharedError: null,
    loadSharedAssets: vi.fn(),
    loadMoreSharedAssets: vi.fn(),
    onUseSharedAsset: vi.fn(),
    onDeleteSharedAsset: vi.fn(),
    onReportSharedAsset: vi.fn(),
    ...overrides,
  };
}

describe("StudioAssetMenuPanel modal dialogs a11y", () => {
  it("opens PublishAssetDialog with role=dialog aria-modal=true and dismisses on Escape", () => {
    render(<MemoryRouter><StudioAssetMenuPanel {...makeProps()} /></MemoryRouter>);

    fireEvent.click(screen.getByRole("button", { name: /내 배경 소재 관리 작업 열기/u }));
    fireEvent.click(screen.getByRole("button", { name: /내 배경 소재 커뮤니티에 공유/u }));

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens ReportAssetDialog with role=dialog aria-modal=true and dismisses on Escape", () => {
    render(<MemoryRouter><StudioAssetMenuPanel {...makeProps({ assetTab: "community" })} /></MemoryRouter>);

    fireEvent.click(screen.getByRole("button", { name: /커뮤니티 배경 공유 작업 열기/u }));
    fireEvent.click(screen.getByRole("button", { name: /커뮤니티 배경 신고/u }));

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("consumes Escape in capture phase so background Studio hotkey listeners do not also fire", () => {
    const backgroundBubbleEscape = vi.fn();
    window.addEventListener("keydown", backgroundBubbleEscape);
    try {
      render(<MemoryRouter><StudioAssetMenuPanel {...makeProps()} /></MemoryRouter>);

      fireEvent.click(screen.getByRole("button", { name: /내 배경 소재 관리 작업 열기/u }));
      fireEvent.click(screen.getByRole("button", { name: /내 배경 소재 커뮤니티에 공유/u }));

      const dialog = screen.getByRole("dialog");
      const laterCaptureEscape = vi.fn();
      window.addEventListener("keydown", laterCaptureEscape, true);
      try {
        fireEvent.keyDown(dialog, { key: "Escape" });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(backgroundBubbleEscape).not.toHaveBeenCalled();
        expect(laterCaptureEscape).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener("keydown", laterCaptureEscape, true);
      }
    } finally {
      window.removeEventListener("keydown", backgroundBubbleEscape);
    }
  });
});
