import { beforeEach, expect, it, vi } from "vitest";

import { materializeStudioBrushCatalogSelection, preloadStudioBrushCatalogSelection } from "./studio-brush-selection";

const { prepare } = vi.hoisted(() => ({ prepare: vi.fn(() => Promise.resolve(true)) }));
vi.mock("./wet-paper/studio-wet-live", () => ({ prewarmStudioWetLive: prepare }));

const WET_BRUSHES = ["ink-wash--dry-brush", "ink-wash--moxi-bake", "watercolor--curtis-bake", "watercolor--granulating-bake"];

beforeEach(() => { prepare.mockClear(); });

it.each(WET_BRUSHES)("%s: 포인터·키보드로 고르려는 때부터 번짐 계산을 준비한다", async (brush) => {
  await preloadStudioBrushCatalogSelection(brush);
  expect(prepare).toHaveBeenCalledTimes(1);
});

it.each(WET_BRUSHES)("%s: 바로 골라도 준비하되, 끝나기를 기다리며 선택을 막지 않는다", async (brush) => {
  prepare.mockImplementationOnce(() => new Promise<boolean>(() => {}));
  const selection = await materializeStudioBrushCatalogSelection(brush);
  expect(selection?.runtimeBrushId).toBe(brush);
  expect(prepare).toHaveBeenCalledTimes(1);
});

it("다른 레인과 알 수 없는 선택에서는 준비하지 않는다", async () => {
  await preloadStudioBrushCatalogSelection("pen");
  await preloadStudioBrushCatalogSelection("watercolor--granular");
  await materializeStudioBrushCatalogSelection("pen");
  await materializeStudioBrushCatalogSelection(null);
  expect(prepare).not.toHaveBeenCalled();
});
