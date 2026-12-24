import { describe, expect, it } from "vitest";

import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";

import { autoApplyGutterTransitionsInPages, isGutterTransitionElement } from "./studio-cut-gutter-transition-seed";
import { autoApplyPanelSlantAndGutterInPages } from "./studio-cut-panel-slant-gutter-seed";
import { seedPanelsFromScript } from "./studio-script-to-panels-seed";

import type { PageState } from "../project/page-state";
import type { DrawEl, El, FrameEl } from "../studio-element-model";

const cut = (id: string, name: string, y: number, change: Partial<FrameEl> = {}): El =>
  ({ id, type: "frame", name, x: 48, y, width: 624, height: 500, bgColor: "#ffffff", stroke: "#111111", strokeWidth: 4, ...change }) as El;
const page = (elements: El[], change: Partial<PageState> = {}): PageState =>
  ({ id: "page-1", elements, bg: "#ffffff", bgGrad: null, canvasH: 2_400, ...change });
const TWO_CUTS = () => page([cut("cut-1", "컷 1 · 섬광 폭발", 120), cut("cut-2", "컷 2 · 심연 암전", 840)]);

/** 이야기 편집기의 단추를 누르고, 그 결과를 열린 캔버스에 합친다. */
function press(tool: typeof autoApplyGutterTransitionsInPages | typeof autoApplyPanelSlantAndGutterInPages, pages: PageState[]) {
  const result = tool(pages);
  return { result, pages: result.pages === pages ? pages : mergeSeededDialoguePagesIntoLiveCanvasPages(pages, "page-1", result.pages) };
}
const placed = (pages: PageState[]) => press(autoApplyGutterTransitionsInPages, pages).pages;
const bands = (pages: PageState[], index = 0) =>
  pages[index]!.elements.filter((el): el is DrawEl => el.type === "draw" && isGutterTransitionElement(el)).sort((a, b) => a.points[1]! - b.points[1]!);
const spans = (pages: PageState[], index = 0) => bands(pages, index).map((band) => band.points);
const edit = (pages: PageState[], id: string, change: Partial<El>): PageState[] =>
  pages.map((one) => ({ ...one, elements: one.elements.map((el) => (el.id === id ? { ...el, ...change } as El : el)) }));

describe("캔버스에 놓인 컷 사이 전환 띠", () => {
  it("페이지마다 그 페이지의 너비를 가득 채운다", () => {
    const pages = placed([TWO_CUTS(), { ...TWO_CUTS(), id: "page-2", canvasW: 1080 }]);
    expect(spans(pages, 0).map(([left, , right]) => [left, right])).toEqual([[0, 720], [0, 720]]);
    expect(spans(pages, 1).map(([left, , right]) => [left, right])).toEqual([[0, 1080], [0, 1080]]);
    expect(spans(press(autoApplyPanelSlantAndGutterInPages, pages).pages, 1).map(([left, , right]) => [left, right])).toEqual([[0, 1080], [0, 1080]]);
  });

  it("그대로인 전환 띠는 바꿨다고 하지 않는다", () => {
    const pages = placed([TWO_CUTS()]);
    const { result } = press(autoApplyGutterTransitionsInPages, pages);
    expect(result).toMatchObject({ injectedCount: 0, updatedCount: 0, removedCount: 0, unchangedCount: 2 });
    expect(result.pages).toBe(pages);
  });

  it("컷을 옮긴 뒤 다시 누르면 새 띠를 겹쳐 넣지 않고 있던 띠를 새 자리로 옮긴다", () => {
    const moved = edit(placed([TWO_CUTS()]), "cut-2", { y: 1140 });
    const { result, pages } = press(autoApplyGutterTransitionsInPages, moved);
    expect(result).toMatchObject({ injectedCount: 0, updatedCount: 2 });
    expect(new Set(pages[0]!.elements.map(({ id }) => id)).size).toBe(pages[0]!.elements.length);
    expect(spans(pages)).toEqual([[0, 620, 720, 1140], [0, 1640, 720, 1920]]);
  });

  it("컷을 기울이고 여백을 맞추면 띠도 컷을 따라가고, 다음 컷을 덮지 않는다", () => {
    const { pages } = press(autoApplyPanelSlantAndGutterInPages, placed([TWO_CUTS()]));
    const [first, second] = pages[0]!.elements.filter((el): el is FrameEl => el.type === "frame");
    expect(second!.y).toBe(760);
    expect(spans(pages)[0]).toEqual([0, first!.y + first!.height, 720, second!.y]);
    expect(spans(pages)[1]![1]).toBe(second!.y + second!.height);

    const locked = placed([page([...TWO_CUTS().elements, cut("cut-3", "컷 3 · 잠금", 1_560, { locked: true } as Partial<FrameEl>)])]);
    expect(spans(press(autoApplyPanelSlantAndGutterInPages, locked).pages)[1]).toEqual([0, 1_260, 720, 1_560]);
  });

  it("전환의 종류가 바뀌면 색과 이름을 함께 바꾼다", () => {
    const pages = edit(placed([TWO_CUTS()]), "cut-1", { name: "컷 1 · 지난 회상" } as Partial<El>);
    const [before] = bands(pages), [after] = bands(placed(pages));
    expect(before!.name).toContain("백색 플래시");
    expect(after!.name).toBe("여백 브리지 · 컷 1→2 회상 안개");
    expect(after!.gradient).not.toEqual(before!.gradient);
  });

  it("작가가 고친 투명도, 색, 이름은 자리를 맞출 때 되돌리지 않는다", () => {
    const [first, second] = bands(placed([TWO_CUTS()]));
    let pages = edit(placed([TWO_CUTS()]), first!.id, { opacity: 0.3, gradient: { type: "linear", angleDeg: 90, stops: [{ offset: 0, color: "#112233" }, { offset: 1, color: "#445566" }] } } as Partial<El>);
    pages = edit(edit(pages, second!.id, { name: "밤으로 넘어가기" } as Partial<El>), "cut-2", { y: 1140 });
    const next = placed(pages), [flash, night] = bands(next);
    expect(flash).toMatchObject({ opacity: 0.3, gradient: { angleDeg: 90 }, points: [0, 620, 720, 1140] });
    expect(night).toMatchObject({ name: "밤으로 넘어가기", points: [0, 1640, 720, 1920] });
    expect(press(autoApplyGutterTransitionsInPages, next).result.pages).toBe(next);
  });

  it("앞에 컷을 더하면 있던 띠는 제 컷에 남고, 새 컷에는 id가 겹치지 않는 띠가 생긴다", () => {
    const [first] = bands(placed([TWO_CUTS()]));
    const lowered = edit(placed([TWO_CUTS()]), first!.id, { opacity: 0.3 })[0]!.elements.map((el): El =>
      el.type === "draw" ? { ...el, points: el.points.map((value, index) => value + (index % 2) * 800) } : { ...el, y: (el as FrameEl).y + 800 } as El);
    const pages = placed([page([cut("new-cut", "새 컷 · 섬광", 120), ...lowered])]);
    expect(new Set(pages[0]!.elements.map(({ id }) => id)).size).toBe(pages[0]!.elements.length);
    expect(spans(pages)).toEqual([[0, 620, 720, 920], [0, 1420, 720, 1640], [0, 2140, 720, 2420]]);
    expect(bands(pages).map(({ opacity }) => opacity === 0.3)).toEqual([false, true, false]);
  });

  it("잠근 띠는 컷을 옮길 때도 그대로 둔다", () => {
    const pages = placed([TWO_CUTS()]), [first] = bands(pages);
    const locked = edit(pages, first!.id, { locked: true } as Partial<El>);
    expect(bands(press(autoApplyPanelSlantAndGutterInPages, locked).pages)[0]!.points).toEqual(first!.points);
  });

  it("대본으로 이어 넣은 컷의 띠는 앞서 있던 컷이 아니라 제 컷에 붙어 있다", () => {
    const seeded = seedPanelsFromScript("[컷 1 - 섬광 각성]\n민수(외침): 깨어났어!\n\n[컷 2 - 암전]\n서연(생각): 그날이었다.", { autoGutterTransition: true });
    const pages = mergeSeededDialoguePagesIntoLiveCanvasPages([TWO_CUTS()], "page-1", seeded.pages);
    const cuts = pages[0]!.elements.filter((el): el is FrameEl => el.type === "frame").sort((a, b) => a.y - b.y);
    const own = new Map(bands(pages).map((band) => [band.id, cuts.findIndex((one) => one.y + one.height === band.points[1])]));
    expect([...own.values()]).toEqual([2, 3]);
    const next = placed(edit(pages, cuts[3]!.id, { y: cuts[3]!.y + 200 }));
    expect(bands(next).filter(({ id }) => own.has(id)).map((band) => band.points[1])).toEqual([cuts[2]!.y + cuts[2]!.height, cuts[3]!.y + 200 + cuts[3]!.height]);
    expect(bands(next)).toHaveLength(4);
  });
});
