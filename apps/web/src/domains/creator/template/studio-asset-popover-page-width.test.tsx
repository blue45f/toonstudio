// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioAssetToolPopoverBody } from "../StudioAssetToolPopoverBody";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";
import type { StudioMenu } from "../workspace/editor-tool-model";

const seen = vi.hoisted(() => ({ collage: vi.fn(), elements: vi.fn() }));
vi.mock("../studio-page-lazy-ui", () => ({
  StudioAssetMenuPanel: () => null, StudioEmeresLibraryPanel: () => null, StudioRasterAssetGrid: () => null, StudioStickerGrid: () => null,
  StudioCollagePanel: ({ canvasW }: { canvasW: number }) => { seen.collage(canvasW); return null; },
  StudioElementsPanel: ({ canvasWidth }: { canvasWidth: number }) => { seen.elements(canvasWidth); return null; },
  preloadStudioAssetMenuPanel: vi.fn(),
}));
vi.mock("../workspace/use-studio-community-marketplace-initial-view", () => ({ useStudioCommunityMarketplaceInitialView: () => undefined }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

function show(menu: StudioMenu, canvasW?: number) {
  const toolBelt = {
    menu, setMenu: vi.fn(), elements: [], panelLayoutPresets: [], panelLayoutsLoading: false, panelLayoutsError: null,
    activePage: { id: "page", elements: [], bg: "white", bgGrad: null, canvasH: 1600, ...(canvasW ? { canvasW } : {}) }, stableHandlers: {},
  } as unknown as StudioToolBeltContentProps;
  render(<StudioAssetToolPopoverBody toolBelt={toolBelt} />);
}

it.each([[undefined, 720], [1200, 1200]])("콜라주와 요소는 페이지 폭(%s)에 맞춰 놓는다", (canvasW, expected) => {
  show("collage", canvasW);
  expect(seen.collage).toHaveBeenLastCalledWith(expected);
  cleanup();
  show("elements", canvasW);
  expect(seen.elements).toHaveBeenLastCalledWith(expected);
});
