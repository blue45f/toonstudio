// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useReducer, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { settleStudioFillBeforeCommits } from "../fill/studio-fill-before-commit";
import { measureCutSheetInk } from "../lettering/cut-sheet-ink";
import { StudioStoryEditorFindReplace } from "../lettering/StudioStoryEditorFindReplace";
import { StudioLiveCanvasBridgeContext } from "./studio-live-canvas-bridge-context";
import { StudioExpandedToolUiStage } from "./StudioExpandedToolUiStage";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

vi.mock("../lettering/cut-sheet-ink", async (load) => ({ ...(await load<typeof import("../lettering/cut-sheet-ink")>()), measureCutSheetInk: vi.fn() }));

const H = 2_000;
const cut = (id: string, name: string, y: number): El =>
  ({ id, type: "frame", name, x: 48, y, width: 624, height: 500, bgColor: "#ffffff", stroke: "#111111", strokeWidth: 4 }) as El;
const line = { id: "line", type: "draw", points: [100, 900, 300, 950], stroke: "#111111", strokeWidth: 4 } as El;
const color = { id: "color", type: "image", src: "asset:color", x: 0, y: 0, width: 720, height: H, rotation: 0 } as El;

/** 컷 2를 칠했지만 아직 «적용»을 누르지 않은 원고. 채운 색은 제품과 같은 길로 원고에 들어간다. */
function ManuscriptWithWaitingFill({ onPages }: { readonly onPages: (pages: readonly PageState[]) => void }) {
  const history = useRef<PageState[][]>([[{ id: "p1", bg: "#ffffff", bgGrad: null, canvasH: H, elements: [cut("c1", "컷 1 · 섬광 폭발", 120), cut("c2", "컷 2 · 방", 840), line] }]]);
  const isWaiting = useRef(true), [, redraw] = useReducer((count: number) => count + 1, 0);
  const read = () => history.current.at(-1)!;
  const push = (next: PageState[]) => { history.current.push(next); onPages(next); redraw(); return true; };
  const inPage = (elements: El[]) => read().map((page) => ({ ...page, elements }));
  const settle = () => { if (isWaiting.current) { isWaiting.current = false; push(inPage([color, ...read()[0]!.elements])); } };
  const { commitPages } = settleStudioFillBeforeCommits(
    { commit: (next: El[]) => push(inPage(next)), commitCoalesced: (next: El[]) => { push(inPage(next)); }, commitPages: (next: PageState[]) => push(next) },
    { pending: () => isWaiting.current, settle, pages: read, pageId: "p1" },
  );
  return (
    <StudioLiveCanvasBridgeContext.Provider value={{ projectId: "work", documentTitleKo: "원고", pages: read(), readPages: read, settlePendingFill: settle, currentPageId: "p1", commitPages }}>
      <StudioExpandedToolUiStage loaderId="story-find-replace-panel" primaryExportName="StudioStoryEditorFindReplace" loadedModule={{ StudioStoryEditorFindReplace }}
        projectId="work" onBack={vi.fn()} onActivity={vi.fn()} />
    </StudioLiveCanvasBridgeContext.Provider>
  );
}

afterEach(cleanup);

describe("«적용»을 누르지 않은 채우기가 있는 원고의 사선 컷·여백 리듬", () => {
  it("채운 색을 먼저 원고에 넣고 컷과 함께 옮기며, 되돌리면 색은 남는다", async () => {
    vi.mocked(measureCutSheetInk).mockResolvedValue({ left: 0.1, top: 860 / H, right: 0.8, bottom: 1_300 / H, filled: false });
    let pages: readonly PageState[] = [];
    const place = (id: string) => pages[0]!.elements.find((el) => el.id === id) as { y: number; points: number[] };
    render(<ManuscriptWithWaitingFill onPages={(next) => { pages = next; }} />);
    fireEvent.click(screen.getByTestId("story-editor-autostyle-slant-btn"));
    await act(async () => undefined);
    expect([place("c2").y, place("color").y, place("line").points[1]]).toEqual([760, -80, 820]);
    fireEvent.click(screen.getByRole("button", { name: "치환 되돌리기" }));
    expect([place("c2").y, place("color").y, place("line").points[1]]).toEqual([840, 0, 900]);
  });
});
