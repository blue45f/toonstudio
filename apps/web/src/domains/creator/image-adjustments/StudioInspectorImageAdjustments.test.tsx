// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorImageAdjustments } from "./StudioInspectorImageAdjustments";

import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

afterEach(cleanup);

/** 그림 하나를 고르고 «필터 복사»를 누른다. */
async function copyFrom(filters: Partial<ImageFilterFields>) {
  const selected = { id: "a", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 40, height: 40, rotation: 0, ...filters } as El;
  const model = {
    selected, elements: [selected], groups: [], masterEditMode: false, currentPageId: "page-1", studioRoute: null, filterClipboard: { contrast: 12 },
    setFilterClipboard: vi.fn(), announceDrawingShortcut: vi.fn(), effectFavoriteState: { version: 1, favorites: [], recent: [] },
  };
  render(<Suspense fallback={null}><StudioInspectorImageAdjustments model={model as unknown as StudioInspectorAsideModel} /></Suspense>);
  fireEvent.click(await screen.findByText("필터 복사", {}, { timeout: 10_000 }));
  return model;
}

describe("고른 그림의 «필터 복사»", () => {
  it.each([
    ["필터를 쓴 적 없는 그림", {}],
    ["조절했다가 모두 되돌린 그림", { contrast: 0, brightness: 0, grayscale: false, smartFilters: { version: 1, entries: [] } }],
  ] satisfies [string, Partial<ImageFilterFields>][])("%s에서는 복사할 것이 없다고 알리고 앞서 복사한 필터를 남긴다", async (_name, filters) => {
    const { announceDrawingShortcut, setFilterClipboard } = await copyFrom(filters);
    expect(setFilterClipboard).not.toHaveBeenCalled();
    expect(announceDrawingShortcut).toHaveBeenCalledExactlyOnceWith("이 그림에는 복사할 필터가 없어요.");
  });

  it.each([
    ["보정", { contrast: 20 }],
    ["꺼 둔 스마트 필터", { smartFilters: { version: 1, entries: [{ id: "warm", engine: "brightness-contrast", enabled: false, params: { brightness: 0.2 } }] } }],
  ] satisfies [string, Partial<ImageFilterFields>][])("%s이(가) 있으면 그대로 복사한다", async (_name, filters) => {
    const { announceDrawingShortcut, setFilterClipboard } = await copyFrom(filters);
    expect(setFilterClipboard).toHaveBeenCalledExactlyOnceWith(filters);
    expect(announceDrawingShortcut).not.toHaveBeenCalled();
  });
});
