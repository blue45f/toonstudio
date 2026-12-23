import { describe, expect, it, vi } from "vitest";
import type { TgToTdExportPackage } from "../ai/story-cut-splitter-suite";
import type { PageState } from "../project/page-state";
import { isShotTypeId, isCameraAngleId } from "../canvas/panel-shot-tags";
import { appendStoryPanels, importStoryPanels } from "./storyboard-story-import";

const original: PageState = { id: "original", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1200, note: "원고 메모" };
const story: TgToTdExportPackage = {
  storyId: "story", storyTitle: "검증할 이야기", deepLinkUrl: "", totalCuts: 1, totalCreditCost: 0,
  cuts: [{ cutNumber: 1, markerCode: "C#1", storyboardContent: "길게 작성한 원문 ".repeat(80), cutPrompt: "도시를 내려다보는 인물", characterNames: ["민수"], backgroundPreset: "city", recommendedPose: "stand", recommendedExpression: "smile", cameraShotSize: "LongShot", cameraAngle: "HighAngle", cameraPosition: "Front", cameraLens: "WideAngle", lightingPreset: "Ambient", creditCost: 0 }],
};

describe("스토리에서 원고로 전달", () => {
  it("기존 원고 객체를 보존하고 200자를 넘는 원문·카메라·연출 지시를 새 컷에 유지한다", () => {
    const result = appendStoryPanels([original], story, 800);
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]).toBe(original);
    const added = result.pages[1];
    expect(added?.id).toBe(result.firstPageId);
    expect(added?.note).toContain(story.cuts[0]?.storyboardContent);
    expect(added?.elements[1]).toMatchObject({ type: "text", text: story.cuts[0]?.storyboardContent });
    expect(added).toMatchObject({ shotType: "ews", cameraAngle: "high" });
    expect(added?.note).toContain("도시를 내려다보는 인물");
  });

  it.each(["locked", "changed-document", "commit"])("%s 거절 시 성공·문서 이동을 보고하지 않는다", (reason) => {
    const commitPages = vi.fn((_next: PageState[]) => reason !== "commit"), onApplied = vi.fn();
    expect(importStoryPanels({ story, canvasWidth: 800, readPages: () => [original], canEdit: () => reason === "commit", commitPages, onApplied })).toBe(false);
    expect(onApplied).not.toHaveBeenCalled();
    if (reason !== "commit") expect(commitPages).not.toHaveBeenCalled();
  });

  it("현재 bridge의 최신 원고에 한 번의 undo 가능한 커밋으로 추가한다", () => {
    const latest = { ...original, note: "최신 편집" }, commitPages = vi.fn((_next: PageState[]) => true), onApplied = vi.fn();
    expect(importStoryPanels({ story, canvasWidth: 800, readPages: () => [latest], canEdit: () => true, commitPages, onApplied })).toBe(true);
    expect(commitPages).toHaveBeenCalledTimes(1);
    expect(commitPages.mock.calls[0]?.[0]?.[0]).toBe(latest);
    expect(onApplied).toHaveBeenCalledOnce();
  });

  it("모든 샷과 앵글을 원고 카탈로그의 유효한 태그로 전달한다", () => {
    const cut = story.cuts[0];
    if (!cut) throw new Error("검사할 컷이 없습니다.");
    for (const cameraShotSize of ["ExtremeCloseUp", "CloseUpShot", "BustShot", "WaistShot", "KneeShot", "FullShot", "LongShot"] as const) {
      for (const cameraAngle of ["BirdEyesAngle", "HighAngle", "EyeLevelAngle", "LowAngle", "WormsEyeAngle"] as const) {
        const page = appendStoryPanels([], { ...story, cuts: [{ ...cut, cameraShotSize, cameraAngle }] }, 800).pages[0];
        expect(isShotTypeId(page?.shotType)).toBe(true);
        expect(isCameraAngleId(page?.cameraAngle)).toBe(true);
      }
    }
  });

  it("새 페이지에 배치한 너비를 적어 글이 페이지 밖으로 나가지 않게 한다", () => {
    const [wide] = appendStoryPanels([], story, 1200).pages, [usual] = appendStoryPanels([], story, 720).pages;
    expect(wide?.canvasW).toBe(1200);
    for (const element of wide?.elements ?? []) if (element.type === "text") expect(element.x * 2 + element.width).toBe(1200);
    expect(usual).not.toHaveProperty("canvasW");
  });

  it("손상된 컷 수를 원고에 넣지 않는다", () => {
    expect(() => appendStoryPanels([original], { ...story, totalCuts: 2 }, 800)).toThrow();
  });
});
