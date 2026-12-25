// @vitest-environment jsdom

import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { recordMaterialUseInStorage } from "../workspace/material-usage";
import { StudioAssetMenuPanel } from "./StudioAssetMenuPanel";

import type { StudioAssetMenuPanelProps } from "../catalog/studio-asset-menu-panel-props";
import type { SharedAssetCatalogItem } from "@/platform/creator-client";

const local = (id: string, name: string, createdAt: number) =>
  ({ id, name, createdAt, dataUrl: `data:image/png;base64,${btoa(id)}`, width: 64, height: 64 });
const shared = (id: string, name: string, createdAt: string, downloads: number): SharedAssetCatalogItem => ({
  id, name, createdAt, downloads, previewDataUrl: "data:image/png;base64,AA", previewWidth: 16, previewHeight: 16,
  previewAvailable: true, width: 64, height: 64, kind: "image", isOwner: false,
  author: { id: "author", name: "작가", avatar: "" },
});

const LOCAL = [local("a", "가 효과음", 3), local("b", "나 배경", 2), local("c", "다 말풍선", 1)];
const SHARED = [
  shared("a", "가 공유", "2026-07-03T00:00:00.000Z", 30),
  shared("b", "나 공유", "2026-07-02T00:00:00.000Z", 20),
  shared("c", "다 공유", "2026-07-01T00:00:00.000Z", 10),
];
const noop = () => undefined;

function panel(overrides: Partial<StudioAssetMenuPanelProps>) {
  return (
    <StudioAssetMenuPanel
      assetTab="mine" setAssetTab={noop} onUploadAsset={noop} assetPrompt="" setAssetPrompt={noop} assetPromptName=""
      setAssetPromptName={noop} assetPromptSize="1024x1024" setAssetPromptSize={noop} assetPromptQuality="high"
      setAssetPromptQuality={noop} assetGenerating={false} onGenerateAsset={noop} assetSearchQuery="" setAssetSearchQuery={noop}
      assetSortOrder="recent" setAssetSortOrder={noop} favoriteState={{ version: 1, ids: [] }} favoriteOnly={false}
      setFavoriteOnly={noop} onToggleFavorite={noop} assets={LOCAL} assetsLoading={false} renamingAssetId={null}
      setRenamingAssetId={noop} renamingAssetName="" setRenamingAssetName={noop} handleRenameAsset={noop}
      onUseLocalAsset={() => true} onShareAsset={noop} onDeleteAsset={noop} publishingId={null} shared={SHARED}
      sharedLoading={false} sharedLoadingMore={false} sharedHasMore={false} sharedError={null} loadSharedAssets={noop}
      loadMoreSharedAssets={noop} onUseSharedAsset={noop} onDeleteSharedAsset={noop} onReportSharedAsset={noop}
      {...overrides}
    />
  );
}

const order = (origin: "local" | "community") =>
  [...document.querySelectorAll<HTMLElement>(`[data-favorite-id^="${origin}:"]`)].map((item) => item.dataset.favoriteId);
/** 다른 탭에서 넣은 것처럼 저장소에 바로 적는다. */
const useElsewhere = (...ids: string[]) => {
  ids.forEach((id, index) => recordMaterialUseInStorage(window.localStorage, null, id, "image", (index + 1) * 60_000));
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("소재의 최근 사용순과 사용 빈도순", () => {
  it("내 소재를 마지막에 넣은 것부터 보여 주고, 넣은 적 없는 것은 등록순으로 뒤에 둔다", () => {
    useElsewhere("local:b", "local:c");
    render(panel({}));
    expect(order("local")).toEqual(["local:c", "local:b", "local:a"]);
  });

  it("내 소재를 많이 넣은 것부터 보여 준다", () => {
    // 같은 소재를 이어서 세 번 넣은 것도 세 번이다.
    useElsewhere("local:b", "local:b", "local:b", "local:c", "local:a", "local:c");
    render(panel({ assetSortOrder: "frequency" }));
    expect(order("local")).toEqual(["local:b", "local:c", "local:a"]);
  });

  it.each(["recent", "frequency"] as const)("서버가 준 만큼만 보이는 공유 소재에는 사용 기록 순서를 보이지 않고, %s을(를) 골라 둔 채 넘어오면 최신순으로 보인다", (assetSortOrder) => {
    useElsewhere("community:c", "community:b", "community:c");
    render(panel({ assetTab: "community", assetSortOrder }));
    const sort = screen.getByRole<HTMLSelectElement>("combobox", { name: "소재 정렬" });
    expect(within(sort).getAllByRole("option").map(({ textContent }) => textContent)).toEqual(["최신순", "인기순", "이름순", "크기순"]);
    expect(sort.value).toBe("newest");
    expect(order("community")).toEqual(["community:a", "community:b", "community:c"]);
  });

  it("열어 둔 채 다른 탭에서 넣어도 순서가 바뀐다", () => {
    render(panel({}));
    expect(order("local")).toEqual(["local:a", "local:b", "local:c"]);
    act(() => {
      useElsewhere("local:c");
      window.dispatchEvent(new StorageEvent("storage", { key: window.localStorage.key(0) }));
    });
    expect(order("local")).toEqual(["local:c", "local:a", "local:b"]);
  });

  it("내려받은 횟수가 없는 내 소재에는 인기순을 보이지 않고, 골라 둔 채 넘어오면 최신순으로 보인다", () => {
    const view = render(panel({ assetSortOrder: "popular" }));
    const sort = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "소재 정렬" });
    expect(within(sort()).queryByRole("option", { name: "인기순" })).toBeNull();
    expect(sort().value).toBe("newest");
    expect(order("local")).toEqual(["local:a", "local:b", "local:c"]);
    view.rerender(panel({ assetTab: "community", assetSortOrder: "popular" }));
    expect(within(sort()).getByRole("option", { name: "인기순" })).toBeTruthy();
    expect(sort().value).toBe("popular");
  });
});
