// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";
import { cutSheetInkOf, measureCutSheetInk } from "./cut-sheet-ink";
import { StudioStoryEditorFindReplace } from "./StudioStoryEditorFindReplace";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { CutSheetInk } from "./cut-row-moves";

vi.mock("./cut-sheet-ink", async (load) => ({ ...(await load<typeof import("./cut-sheet-ink")>()), measureCutSheetInk: vi.fn() }));

const H = 2_000;
const cut = (id: string, name: string, y: number): El =>
  ({ id, type: "frame", name, x: 48, y, width: 624, height: 500, bgColor: "#ffffff", stroke: "#111111", strokeWidth: 4 }) as El;
const sheet = { id: "color", type: "image", src: "asset:color", x: 0, y: 0, width: 720, height: H, rotation: 0 } as El;
const ink = (top: number, bottom: number): CutSheetInk => ({ left: 0.1, top: top / H, right: 0.8, bottom: bottom / H, filled: false });

/** 열린 캔버스에 이야기 편집기를 붙인 것. 단추 «획 긋기»는 그 사이에 원고가 바뀐 때다. */
function LiveCanvas({ elements, onPages }: { readonly elements: readonly El[]; readonly onPages: (pages: PageState[]) => void }) {
  const [pages, setPages] = useState<PageState[]>([{ id: "p1", bg: "#ffffff", bgGrad: null, canvasH: H, elements: [...elements] }]);
  onPages(pages);
  const draw = () => setPages(([page]) => [{ ...page!, elements: [...page!.elements, { id: "late", type: "draw", points: [100, 900, 300, 950], stroke: "#111111", strokeWidth: 4 }] }]);
  return (
    <>
      <button type="button" onClick={draw}>획 긋기</button>
      <StudioStoryEditorFindReplace pages={pages} currentPageId="p1"
        onApplyPages={(next) => setPages((current) => mergeSeededDialoguePagesIntoLiveCanvasPages(current, "p1", next))} />
    </>
  );
}

let pages: PageState[] = [];
const open = (elements: readonly El[]) => render(<LiveCanvas elements={elements} onPages={(next) => { pages = next; }} />);
const press = () => fireEvent.click(screen.getByTestId("story-editor-autostyle-slant-btn"));
const said = () => screen.getByTestId("story-editor-find-replace-status").textContent ?? "";
const place = (id: string) => pages[0]!.elements.find((el) => el.id === id) as { y: number; points: number[] };
const cuts = () => [cut("c1", "컷 1 · 섬광 폭발", 120), cut("c2", "컷 2 · 방", 840)];

beforeEach(() => vi.mocked(measureCutSheetInk).mockReset());
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("사선 컷·여백 리듬 단추", () => {
  it("페이지만 한 색 그림이 있으면 어느 컷의 색인지 확인한 뒤 그사이 바뀐 원고에 적용한다", async () => {
    let answer: (value: CutSheetInk) => void = () => undefined;
    vi.mocked(measureCutSheetInk).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    open([...cuts(), sheet]);
    press();
    expect(said()).toContain("확인하고 있어요");
    expect(place("c2").y).toBe(840);
    fireEvent.click(screen.getByRole("button", { name: "획 긋기" }));
    await act(async () => answer(ink(860, 1_300)));
    expect([place("c2").y, place("color").y, place("late").points[1]]).toEqual([760, -80, 820]);
    expect(said()).toContain("반영했어요");
    press();
    expect(said()).toContain("컷의 사선과 여백이 이미 맞춰져 있어요.");
    expect(measureCutSheetInk).toHaveBeenCalledTimes(1);
  });

  it("여러 컷에 걸쳐 칠한 그림이나 읽지 못한 그림이 있으면 컷을 옮기지 않고 까닭을 알린다", async () => {
    for (const result of [ink(200, 1_300), null]) {
      vi.mocked(measureCutSheetInk).mockResolvedValue(result);
      open([...cuts(), sheet]);
      press();
      await act(async () => undefined);
      expect([place("c2").y, place("color").y]).toEqual([840, 0]);
      expect(said()).toContain("여러 컷에 걸친 그림이 있는 1쪽은 컷을 옮기지 않았어요.");
      cleanup();
    }
  });

  it("읽지 못했던 그림은 다시 누르면 다시 읽는다", async () => {
    vi.mocked(measureCutSheetInk).mockResolvedValueOnce(null).mockResolvedValueOnce(ink(860, 1_300));
    open([...cuts(), sheet]);
    press();
    await act(async () => undefined);
    expect(place("c2").y).toBe(840);
    press();
    await act(async () => undefined);
    expect([place("c2").y, place("color").y]).toEqual([760, -80]);
  });

  it("같은 그림이라도 마스크가 다르면 따로 잰다", async () => {
    vi.mocked(measureCutSheetInk).mockImplementation(async (_src, maskSrc) => (maskSrc === "asset:first" ? ink(150, 600) : ink(860, 1_300)));
    open([...cuts(), { ...sheet, maskSrc: "asset:first" } as El, { ...sheet, id: "color-2", maskSrc: "asset:second" } as El]);
    press();
    await act(async () => undefined);
    expect([place("c2").y, place("color").y, place("color-2").y]).toEqual([760, 0, -80]);
    expect(vi.mocked(measureCutSheetInk).mock.calls).toEqual([["asset:color", "asset:first"], ["asset:color", "asset:second"]]);
  });

  it.each([
    ["ko", "잠긴 컷 {count}개는 그대로 두었어요. 잠금을 풀면 사선과 여백을 맞출 수 있어요."],
    ["en", "Locked cuts stayed as they are: {count}. Unlock them to slant and space them out."],
  ] as const)("잠긴 컷을 두고 끝났으면 이미 맞춰져 있다고 하지 않는다 (%s)", (lang, message) => {
    useI18n.setState({ lang });
    const [first, second] = cuts().map((el) => ({ ...el, locked: true }) as El);
    for (const [elements, count] of [[[first!, second!], 2], [[first!, cuts()[1]!], 1]] as const) {
      open(elements);
      press();
      expect(pages[0]!.elements).toEqual(elements);
      expect(said()).toContain(message.replace("{count}", String(count)));
      cleanup();
    }
  });

  it.each([
    ["ko", "사선 폴리곤 프레임 1건 · 호흡 여백 정렬 1건을 반영했어요 · 예각 경계 보정 1건 · 잠김 제외 1건."],
    ["en", "Cuts slanted: 1 · Cuts moved: 1 · Speech moved clear of slanted corners: 1 · Locked cuts left as they are: 1."],
  ] as const)("적용한 결과를 화면의 언어로 알린다 (%s)", (lang, message) => {
    useI18n.setState({ lang });
    const say = { id: "say", type: "bubble", variant: "speech", text: "어디야?", x: 50, y: 125, width: 160, height: 80, fill: "#ffffff", textFill: "#111111", rotation: 0 } as El;
    open([...cuts(), { ...cut("c3", "컷 3 · 방", 1_500), locked: true } as El, say]);
    press();
    expect(said()).toContain(message);
  });

  it("재야 할 그림이 없으면 바로 적용하고, 컷이 없으면 그렇다고 알린다", () => {
    open(cuts());
    press();
    expect(place("c2").y).toBe(760);
    expect(measureCutSheetInk).not.toHaveBeenCalled();
    cleanup();
    open([]);
    press();
    expect(said()).toContain("컷 프레임이 없어요");
  });
});

describe("그림에서 색이 있는 자리", () => {
  const paint = (width: number, height: number, alphaAt: (x: number, y: number) => number) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data[(y * width + x) * 4 + 3] = alphaAt(x, y);
    return { data, width, height };
  };

  it("칠한 칸을 비율로 재고, 빈 곳 없는 바탕과 빈 그림을 가른다", () => {
    expect(cutSheetInkOf(paint(4, 10, (x, y) => (x >= 1 && x < 3 && y >= 2 && y < 7 ? 255 : 2)))).toEqual({ left: 0.25, top: 0.2, right: 0.75, bottom: 0.7, filled: false });
    expect(cutSheetInkOf(paint(4, 10, () => 200))).toEqual({ left: 0, top: 0, right: 1, bottom: 1, filled: true });
    expect(cutSheetInkOf(paint(4, 10, () => 0))).toEqual({ left: 0, top: 0, right: 0, bottom: 0, filled: false });
    // 위아래 끝까지 칠했어도 사이가 비어 있으면 바탕이 아니라 컷마다 칠한 색이다.
    expect(cutSheetInkOf(paint(4, 10, (_, y) => (y < 4 || y > 5 ? 255 : 0)))).toMatchObject({ top: 0, bottom: 1, filled: false });
  });
});
