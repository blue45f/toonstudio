import { describe, expect, it } from "vitest";
import { appendComicPage, reviewComicResult } from "../image-tools/comic-image-review";
import { computeStudioScenarioDraftRelayout } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { planStudioScenarioProductionImport } from "../cuttoon-edit/studio-host-ai-assist-helpers";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { planStudioComicNativePageInsertion } from "./studio-comic-native-pages";
import { hydrateStudioComicScriptSource } from "./studio-comic-script-source";
import { approveScenarioImageCandidate, scenarioCandidateReviewStatus, scenarioImageReferenceSignature } from "./studio-scenario-candidate-workflow";
import { createStudioToonProductionHandoff } from "./studio-toon-production-board";

const left = { description: "기차역", dialogue: "민수: 여기야.", frame: { x: 0, y: 0, width: 400, height: 500 } };
const right = { description: "시계", dialogue: "수아: 안녕!", frame: { ...left.frame, x: 400 } };
const draft = createStudioAiComicDirectorSession({ id: "manual", title: "약속", storyText: "역에서 다시 만났다." });
const source = { version: 1 as const, page: 1, panel: 1, text: left.description };

describe("수동 원고 페이지의 편집기 인계", () => {
  it("400×500 좌우 두 컷의 비율과 승인 후보를 복원하고, 대상 변경과 네이티브 적용 뒤에도 유지한다", () => {
    const added = { ...draft, ...appendComicPage(draft, [left, right]) };
    const art = { id: "art", dataUrl: "data:image/png;base64,aQ==", width: 400, height: 500,
      title: "역", createdAt: "2026-12-12T00:00:00Z" };
    const reviewed = reviewComicResult(added, art, 0);
    const scenes = reviewed.scenes?.map((item, i) => i === 0 ? approveScenarioImageCandidate(item, art.id) : item);
    const saved = hydrateStudioAiComicDirectorSession(JSON.parse(JSON.stringify({ ...added, scenes })));
    if (!saved) throw Error("원고 복원 실패");
    const handoff = createStudioToonProductionHandoff(saved);
    const existing = { type: "frame" as const, id: "old", x: 24, y: 24, width: 672, height: 800 };
    const imported = planStudioScenarioProductionImport({ handoff, target: "current-page", elements: [existing], canvasW: 720, canvasH: 1080 });
    const [first, second] = imported.items;
    expect(first.frame).toEqual({ x: 24, y: 848, width: 336, height: 420 });
    expect(second.frame).toEqual({ ...first.frame, x: 360 });
    expect(imported.nextCanvasH).toBe(1292);
    const relaid = computeStudioScenarioDraftRelayout({ items: imported.items, target: "new-page", elements: [existing], canvasWidth: 720, canvasHeight: 1080 });
    expect(relaid.items.map(item => item.frame)).toEqual([{ ...first.frame, y: 24 }, { ...second.frame, y: 24 }]);
    for (const items of [imported.items, relaid.items]) {
      expect(scenarioCandidateReviewStatus(items[0], scenarioImageReferenceSignature([]))).toBe("approved");
      expect(items[0].imageCandidates).toEqual(saved.scenes[0].imageCandidates);
      for (const item of items) {
        expect(item.aspect).toBe("portrait");
        const [bubble] = item.bubbles;
        expect(bubble.x).toBeGreaterThanOrEqual(item.frame.x);
        expect(bubble.x + bubble.width).toBeLessThanOrEqual(item.frame.x + item.frame.width);
      }
    }
    let id = 0;
    const { pages } = planStudioComicNativePageInsertion({
      ...relaid, afterPageId: "existing", allocateId: () => String(++id),
      pages: [{ id: "existing", elements: [existing], bg: "#fff", bgGrad: null, canvasH: 1080 }],
    });
    expect(pages[1].elements.filter(el => el.type === "frame")).toMatchObject([
      { ...relaid.items[0].frame, bg: art.dataUrl }, relaid.items[1].frame,
    ]);
    expect(pages[1].elements.filter(el => el.type === "bubble").map(el => el.text)).toEqual(["여기야.", "안녕!"]);
  });

  it("자동 배치와 수동 배치를 섞어도 각 페이지의 마지막 컷 아래로 이어 붙인다", () => {
    const auto = { description: "도착", dialogue: "" };
    const first = { ...draft, ...appendComicPage(draft, [auto, auto]) };
    const second = { ...first, ...appendComicPage(first, [{ ...left, frame: { ...left.frame, y: 500 } }, right]) };
    const next = { ...second, ...appendComicPage(second, [auto]) };
    const handoff = createStudioToonProductionHandoff(next);
    const imported = planStudioScenarioProductionImport({ handoff, target: "new-page", elements: [], canvasW: 720, canvasH: 1080 });
    const [a, b, c, d, e] = imported.items.map(item => item.frame);
    expect(a).toEqual({ x: 24, y: 24, width: 672, height: 360 });
    expect(b.y).toBe(a.y + a.height + 24);
    expect(d.y).toBe(b.y + b.height + 24);
    expect(c.y).toBe(d.y + 420);
    expect(e.y).toBe(c.y + c.height + 24);
    expect(handoff.scenes[0].sourceScript).not.toHaveProperty("manualFrame");
  });

  it.each([{ x: -1 }, { y: Infinity }, { width: 0 }, { height: NaN }, { x: 401 }, { y: 501 }])(
    "잘못된 원본 좌표 %j를 삽입하거나 복원하지 않는다", patch => {
      const manualFrame = { ...left.frame, ...patch };
      expect(() => appendComicPage(draft, [{ ...left, frame: manualFrame }])).toThrow();
      expect(hydrateStudioComicScriptSource({ ...source, manualFrame })).toBeUndefined();
    },
  );

  it("겹친 원본이나 편집한 대사가 넘친 페이지의 컷은 자동 배치로 안전하게 나눈다", () => {
    const first = { imagePrompt: "역", dialogue: "", sourceScript: { ...source, manualFrame: left.frame } };
    for (const other of [first, { ...first, sourceScript: { ...source, manualFrame: right.frame }, dialogue: "하린: 안녕\n".repeat(20) }]) {
      const [a, b] = layoutScenarioPanels([], 720, 1080, [first, other]).panels;
      expect(a.frame.width).toBe(672);
      expect(b.frame.y).toBeGreaterThan(a.frame.y + a.frame.height);
      expect(b.bubbles.every(bubble => bubble.y + bubble.height <= b.frame.y + b.frame.height)).toBe(true);
    }
  });
});
