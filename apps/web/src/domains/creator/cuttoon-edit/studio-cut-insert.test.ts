import { describe, expect, it, vi } from "vitest";

import { buildStudioMenuAssetLoaderEntries } from "./studio-host-assets-catalog-helpers";
import { planStudioDiagonalSplitFrames } from "./studio-host-canvas-element-helpers";
import { runStudioAddFrame, studioInsertedRowScrollTop } from "./studio-host-content-insert-helpers";

import type { El, FrameEl } from "../studio-element-model";
import type { StudioMenu } from "../workspace/editor-tool-model";

const lowest: FrameEl = { id: "cut-1", type: "frame", x: 24, y: 24, width: 1152, height: 300 };
const ids = () => { let next = 0; return () => `id-${++next}`; };
const frames = (elements: readonly El[]) => elements.filter((el): el is FrameEl => el.type === "frame");
/** 점으로 모양을 적은 컷은 점이 닿는 가장 오른쪽이 실제 너비다. */
const rightEdge = (frame: FrameEl) => frame.x + Math.max(frame.width, ...(frame.points ?? []).filter((_, index) => index % 2 === 0));

describe("컷을 넣는 자리", () => {
  it("새 컷은 맨 아래 컷 다음에 페이지 너비로 놓이고, 넣은 자리를 돌려준다", () => {
    const updateActivePage = vi.fn();
    const inserted = runStudioAddFrame({
      elements: [lowest], groups: [], canvasH: 400, canvasW: 1200, updateActivePage, setSelectedId: vi.fn(), setTool: vi.fn(),
    });
    const added = frames(updateActivePage.mock.calls[0]![0].elements).at(-1)!;
    expect(rightEdge(added)).toBe(1200 - 24);
    expect(inserted).toEqual({ top: 24 + 300 + 24, height: added.height });
    expect(added.y).toBe(inserted.top);
  });

  it("맨 아래 컷을 끌어 자리가 소수가 됐어도 늘어난 페이지 높이는 정수다", () => {
    const dragged: FrameEl = { ...lowest, y: 612.37, height: 320 };
    const updateActivePage = vi.fn();
    runStudioAddFrame({ elements: [dragged], groups: [], canvasH: 1000, canvasW: 1200, updateActivePage, setSelectedId: vi.fn(), setTool: vi.fn() });
    const { canvasH } = updateActivePage.mock.calls[0]![0] as { canvasH: number };
    expect(canvasH).toBe(Math.ceil(612.37 + 320 + 24 + 320 + 24));
    const diagonal = planStudioDiagonalSplitFrames({ elements: [dragged], groups: [], canvasHeight: 1000, canvasWidth: 1200, allocateId: ids() });
    expect(diagonal.canvasH).toBe(Math.ceil(612.37 + 320 + 24 + 440 + 24));
    // 이미 소수인 페이지도 이때 정수가 된다.
    expect(planStudioDiagonalSplitFrames({ elements: [], groups: [], canvasHeight: 1460.37, canvasWidth: 1200, allocateId: ids() }).canvasH).toBe(1461);
  });

  it.each([690, 1200, 1600])("사선 컷도 페이지 너비(%d)에 맞는다", (canvasWidth) => {
    const { inserted, ...page } = planStudioDiagonalSplitFrames({
      elements: [lowest], groups: [], canvasHeight: 400, canvasWidth, allocateId: ids(),
    });
    const [upper, lower] = frames(page.elements).slice(1);
    for (const frame of [upper!, lower!]) {
      expect(frame.x).toBe(24);
      expect(rightEdge(frame)).toBe(canvasWidth - 24);
    }
    expect(inserted.top).toBe(upper!.y);
    expect(inserted.top + inserted.height).toBe(lower!.y + lower!.height);
    // 넣은 자리는 화면을 옮기는 데만 쓴다. 페이지 값에 섞이면 원고 파일에 없는 칸이 저장된다.
    expect(Object.keys(page).sort()).toEqual(["canvasH", "elements", "groups"]);
  });
});

describe("넣은 컷이 화면 밖이면 그 자리를 보여 준다", () => {
  const view = { scale: 0.5, scrollTop: 100, clientHeight: 600 };

  it("이미 다 보이면 보던 자리를 그대로 둔다", () => {
    expect(studioInsertedRowScrollTop({ top: 400, height: 480 }, view)).toBeNull();
  });

  it.each([
    ["아래로 벗어나면", { top: 4000, height: 480 }, 4000 * 0.5 - 24],
    ["아래가 잘리면", { top: 1300, height: 480 }, 1300 * 0.5 - 24],
    ["위로 벗어나면", { top: 24, height: 300 }, 0],
  ])("%s 위쪽에 조금 여유를 두고 옮긴다", (_when, row, expected) => {
    expect(studioInsertedRowScrollTop(row, view)).toBe(expected);
  });
});

it("컷 창을 열어도 컷 틀 목록을 불러온다", () => {
  const active = (menu: StudioMenu) => buildStudioMenuAssetLoaderEntries({
    menu, panelLayoutPresetsLength: 0, setPanelLayoutsLoading: vi.fn(), errorMessages: { panelLayouts: "컷 틀을 불러오지 못했어요." },
  } as unknown as Parameters<typeof buildStudioMenuAssetLoaderEntries>[0]).filter((entry) => entry.active).map((entry) => entry.errorMessage);
  expect(active("cut")).toEqual(["컷 틀을 불러오지 못했어요."]);
  expect(active("template")).toEqual(["컷 틀을 불러오지 못했어요."]);
  expect(active("bubble")).toEqual([]);
});
