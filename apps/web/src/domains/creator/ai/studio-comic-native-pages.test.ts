import { expect, it } from "vitest";
import type { PageState } from "../project/page-state";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { planStudioComicDraft } from "./studio-comic-draft-planning";
import { buildStudioComicNativeElements, groupStudioComicSourcePages, planStudioComicNativePageInsertion } from "./studio-comic-native-pages";

const page = (id: string): PageState => ({ id, elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1280 });
const ids = () => { let count = 0; return () => `native-${++count}`; };

it("명시한 Page 경계를 네이티브 페이지·원문 말풍선·이미지로 함께 넘긴다", async () => {
  const storyText = "Page 2\nPanel 1\nScene: 역 입구\nDialogue: 하린: 기다렸어.\nPanel 2\nScene: 시계\nDialogue: 도윤: 편지를 가져왔어.\nPage 4\nPanel 1\nScene: 바다\nDialogue: 하린: 출발하자.";
  const plan = await planStudioComicDraft(createStudioAiComicDirectorSession({ storyText }), new AbortController().signal);
  const items = plan.scenes.map((item, index) => ({ ...item, imageDataUrl: `data:image/png;base64,page-image-${index}` }));
  const before = [page("before"), page("after")];
  const originalItems = structuredClone(items);
  const insertion = planStudioComicNativePageInsertion({ pages: before, afterPageId: "before", items,
    nextCanvasH: 4000, allocateId: ids() });
  expect(insertion.pages).toHaveLength(4);
  expect(insertion.pages[0]).toBe(before[0]); expect(insertion.pages[3]).toBe(before[1]);
  expect(insertion.insertedPageIds).toHaveLength(2);
  expect(insertion.pages[1]?.name).toBe("2페이지 원고"); expect(insertion.pages[2]?.name).toBe("4페이지 원고");
  expect(insertion.pages[1]?.elements.filter(element => element.type === "frame")).toHaveLength(2);
  expect(insertion.pages[2]?.elements.filter(element => element.type === "frame")).toHaveLength(1);
  expect(insertion.pages[1]?.elements.filter(element => element.type === "bubble").map(element => element.text)).toEqual(["기다렸어.", "편지를 가져왔어."]);
  expect(insertion.pages[2]?.elements.filter(element => element.type === "bubble").map(element => element.text)).toEqual(["출발하자."]);
  expect(insertion.pages[2]?.elements.find(element => element.type === "frame")).toMatchObject({ y: 24, bg: "data:image/png;base64,page-image-2" });
  const allIds = insertion.pages.flatMap(item => [item.id, ...item.elements.map(element => element.id)]);
  expect(new Set(allIds).size).toBe(allIds.length);
  expect(items).toEqual(originalItems); expect(before).toHaveLength(2);
});

it("번호 없는 세로 원고는 기존 한 페이지 배치와 그림·대사를 유지한다", () => {
  const items = layoutScenarioPanels([], 800, 1280, [{ imagePrompt: "밤", dialogue: "하린: 안녕", coverText: { title: "밤의 편지", subtitle: "첫 이야기" } }]).panels;
  const insertion = planStudioComicNativePageInsertion({ pages: [page("existing")], afterPageId: "existing", items, nextCanvasH: 1600, allocateId: ids() });
  expect(insertion.insertedPageIds).toHaveLength(1);
  expect(insertion.pages[1]?.canvasH).toBe(1600);
  expect(insertion.pages[1]?.elements.find(element => element.type === "frame")).toMatchObject(items[0]?.frame ?? {});
  expect(insertion.pages[1]?.elements.filter(element => element.type === "text").map(element => element.text)).toEqual(["밤의 편지", "첫 이야기"]);
});

it("새 페이지는 앞 페이지의 너비를 이어받는다", () => {
  const items = layoutScenarioPanels([], 1200, 1280, [{ imagePrompt: "밤", dialogue: "" }]).panels;
  const insert = (existing: PageState) => planStudioComicNativePageInsertion({ pages: [existing], afterPageId: existing.id, items, nextCanvasH: 1280, allocateId: ids() }).pages[1];
  expect(insert({ ...page("wide"), canvasW: 1200 })?.canvasW).toBe(1200);
  expect(insert(page("usual"))).not.toHaveProperty("canvasW");
});

it("뒤에 붙인 다른 원고의 같은 페이지 번호를 앞의 페이지와 합치지 않는다", () => {
  const items = layoutScenarioPanels([], 800, 1280, [1, 2, 1].map((number, index) => ({ imagePrompt: `장면 ${index}`, dialogue: "",
    sourceScript: { version: 1 as const, page: number, panel: 1, text: `원문 ${index}` } }))).panels;
  expect(groupStudioComicSourcePages(items)).toEqual([{ sourcePage: 1, indexes: [0] }, { sourcePage: 2, indexes: [1] }, { sourcePage: 1, indexes: [2] }]);
});

it("잘못된 목적지나 배치를 부분 페이지로 적용하지 않는다", () => {
  const items = layoutScenarioPanels([], 800, 1280, [{ imagePrompt: "밤", dialogue: "" }]).panels;
  const pages = [page("existing")];
  expect(() => planStudioComicNativePageInsertion({ pages, afterPageId: "missing", items, nextCanvasH: 1280, allocateId: ids() })).toThrow("페이지와 컷");
  expect(() => planStudioComicNativePageInsertion({ pages, afterPageId: "existing", items, nextCanvasH: Number.NaN, allocateId: ids() })).toThrow("컷 배치");
  expect(pages).toEqual([page("existing")]);
  expect(buildStudioComicNativeElements([], ids())).toEqual([]);
});
