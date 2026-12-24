// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioCanvasResizer } from "./StudioCanvasResizer";
import { StudioSceneToolPopoverBody } from "../StudioSceneToolPopoverBody";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";
import type { El } from "../studio-element-model";
import type { ReactNode } from "react";

vi.mock("../studio-page-lazy-ui", async () => ({
  Studio2dSceneBrowser: () => null, StudioTonePanel: () => null,
  StudioBackgroundPanel: ({ sizeSlot }: { sizeSlot: ReactNode }) => <>{sizeSlot}</>,
  StudioCanvasResizer: (props: Parameters<typeof StudioCanvasResizer>[0]) => <StudioCanvasResizer {...props} />,
}));

afterEach(cleanup);

const cut = (id: string, x: number, y: number) => ({ id, type: "frame", x, y, width: 200, height: 300 }) as El;
const cuts = [cut("a", 40, 100), cut("b", 300, 100), cut("c", 40, 500), cut("d", 40, 900)];

/** 배경 메뉴의 «편집» 자리를 연다. 여럿을 고르면 편집기는 `selected`를 비우고 `marqueeIds`에 적는다. */
function openEditTab(selection: Pick<StudioToolBeltContentProps, "selected" | "marqueeIds"> & Partial<Pick<StudioToolBeltContentProps, "studioComments">>) {
  const applyStudioArtboardSize = vi.fn(() => true);
  const toolBelt = {
    menu: "bgFill", setMenu: vi.fn(), canvasH: 1600, bg: "#ffffff", bgGrad: null, magicResizeStrategy: "smart", masterEditMode: false, activeSurfaceReviewLocked: false,
    activePage: { id: "page", elements: cuts, bg: "#ffffff", bgGrad: null, canvasH: 1600 }, studioOptionalAssets: { bgSceneGenreGroups: [] },
    stableHandlers: { applyStudioArtboardSize, applyStudioBackgroundFill: vi.fn(), applyMagicResizePreset: vi.fn() }, setCanvasH: vi.fn(), studioComments: { threads: [] }, ...selection,
  } as unknown as StudioToolBeltContentProps;
  render(<StudioSceneToolPopoverBody toolBelt={toolBelt} />);
  return applyStudioArtboardSize;
}

it("컷 여럿을 고르고 열어도 그 테두리에 맞춰 자를 수 있다", () => {
  const apply = openEditTab({ selected: null, marqueeIds: ["a", "b", "c"] });
  const crop = screen.getByRole<HTMLButtonElement>("button", { name: "선택에 맞춰 자르기 (460×700px)" });
  expect(crop.disabled).toBe(false);
  fireEvent.click(crop);
  expect(apply).toHaveBeenCalledExactlyOnceWith({ width: 460, height: 700 }, expect.any(Function));
  expect(screen.queryByText(/캔버스에서 요소를 고르면/u)).toBeNull();
});

it("이 페이지에 단 댓글 핀이 나가면 누르기 전에 알린다", () => {
  const pin = (pageId: string) => ({ anchor: { type: "point", pageId, x: 0.5, y: 0.9 }, resolved: false });
  openEditTab({ selected: null, marqueeIds: ["a", "b", "c"], studioComments: { threads: [pin("page"), pin("other")] } as unknown as StudioToolBeltContentProps["studioComments"] });
  expect(screen.getByText(/댓글 핀 1개가 페이지 밖으로 나가 가장자리에 붙어요/u)).toBeDefined();
});

it("하나만 골랐으면 그것에 맞추고, 고른 것이 없으면 고르라고 알린다", () => {
  openEditTab({ selected: cuts[3]!, marqueeIds: [] });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "선택에 맞춰 자르기 (200×300px)" }).disabled).toBe(false);
  cleanup();
  openEditTab({ selected: null, marqueeIds: [] });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "선택에 맞춰 자르기" }).disabled).toBe(true);
  expect(screen.getByText(/캔버스에서 요소를 고르면/u)).toBeDefined();
});
