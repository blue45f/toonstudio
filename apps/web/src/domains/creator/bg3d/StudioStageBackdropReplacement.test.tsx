// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageBackdropReplacement } from "./StudioStageBackdropReplacement";
import { StudioWebtoonStageLibrary, type AddWebtoonModels } from "./StudioWebtoonStageLibrary";
import * as replacement from "./studio-stage-backdrop-replacement";
import * as catalogReview from "./studio-stage-catalog-review";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";

const host = { importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" } };
const item = {
  instanceId: "wall", modelId: "studio", name: "우리 공방", ordinal: 1, position: [0, 0, -1], matches: () => true,
} as const;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("배경만 바꾸기", () => {
  it("장면 목록에서 현재 공간을 빼고, 고른 배경 한 개만 같은 자리에 교체 요청한다", () => {
    const [before, ...others] = STAGE_BACKDROPS;
    vi.spyOn(replacement, "readStageBackdropReplacement").mockReturnValue({ entry: before.entry, item, alternatives: STAGE_BACKDROPS.slice(1) });
    const onAdd = vi.fn<AddWebtoonModels>();
    render(<StudioWebtoonStageLibrary h={host} busy={false} goal="background" onAdd={onAdd} />);
    expect(screen.queryByTestId("stage-backdrop-picker")).toBeNull();
    fireEvent.click(screen.getByTestId("webtoon-stage-filter-toggle"));
    fireEvent.click(screen.getByRole("button", { name: "배경만" }));

    const panel = within(screen.getByRole("group", { name: "배경만 바꾸기" }));
    expect(panel.queryByTestId("stage-swap-" + before.entry.id)).toBeNull();
    expect(panel.getAllByRole("button")).toHaveLength(others.length);
    for (const { asset, entry } of others) {
      const button = panel.getByRole("button", { name: "우리 공방 교체 · " + entry.labelKo + " · blue45f · CC BY 4.0" });
      expect(button.querySelector("img")?.getAttribute("src")).toBe(asset.thumbnailUrl);
      fireEvent.click(button);
      expect(onAdd).toHaveBeenLastCalledWith(entry.labelKo, [{
        entry, replaceInstanceId: item.instanceId, replaceSetting: [item], replaceBackdrop: true,
      }]);
    }
    expect(onAdd).toHaveBeenCalledTimes(others.length);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "천문대" } });
    expect(screen.queryByTestId("stage-backdrop-picker")).toBeNull();
  });

  it("현재 배경과 이미 놓은 배경을 빼고 더 바꿀 공간이 없으면 목록을 닫는다", () => {
    const [before, present, ...others] = STAGE_BACKDROPS;
    const read = vi.spyOn(replacement, "readStageBackdropReplacement");
    const pick = () => <StudioStageBackdropReplacement host={host} busy={false} onAdd={vi.fn()} />;
    read.mockReturnValue({ entry: before.entry, item, alternatives: others });
    const { rerender } = render(pick());
    expect(screen.queryByTestId("stage-swap-" + present.entry.id)).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(others.length);
    read.mockReturnValue({ entry: before.entry, item, alternatives: [] });
    rerender(pick());
    expect(screen.queryByTestId("stage-backdrop-picker")).toBeNull();
  });

  it("교체할 배경이 없을 때는 숨기고 불러오는 중이거나 검수가 취소되면 교체하지 않는다", () => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const pick = (busy = false) => <StudioStageBackdropReplacement host={host} busy={busy} onAdd={onAdd} />;
    const { rerender } = render(pick());
    expect(screen.queryByTestId("stage-backdrop-picker")).toBeNull();
    const [before, next] = STAGE_BACKDROPS;
    vi.spyOn(replacement, "readStageBackdropReplacement").mockReturnValue({ entry: before.entry, item, alternatives: STAGE_BACKDROPS.slice(1) });
    const option = () => screen.getByTestId("stage-swap-" + next.entry.id);
    rerender(pick(true));
    expect(option().hasAttribute("disabled")).toBe(true);
    fireEvent.click(option());
    rerender(pick());
    expect(option().hasAttribute("disabled")).toBe(false);
    vi.spyOn(catalogReview, "canSelectStudioStageCatalogEntry").mockReturnValue(false);
    fireEvent.click(option());
    expect(onAdd).not.toHaveBeenCalled();
    rerender(pick());
    expect(screen.queryByTestId("stage-backdrop-picker")).toBeNull();
  });
});
