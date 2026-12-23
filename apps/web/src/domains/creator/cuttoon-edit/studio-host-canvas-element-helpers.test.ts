import { describe, expect, it } from "vitest";

import { computeStudioScenarioDraftRelayout } from "./studio-host-canvas-element-helpers";
import type { StudioComicScriptSource } from "../ai/studio-comic-script-source";
import { CANVAS_W } from "../studio-assets";
import type { FrameEl } from "../studio-element-model";
import { layoutScenarioPanels } from "../workspace/scenario-layout";

describe("원문 컷의 실제 편집기 재배치", () => {
  it.each(["current-page", "new-page"] as const)("%s에서 긴 대사를 자르거나 다음 컷과 겹치지 않게 유지한다", (target) => {
    const dialogue = Array.from({ length: 20 }, (_, index) => `하린: ${index + 1}번째 약속을 기억하며 비 오는 역에서 기다리고 있어.`).join("\n");
    const sourceScript: StudioComicScriptSource = {
      version: 1, page: 2, panel: 3, text: `Panel 3\nScene: 비 오는 역\nDialogue:\n${dialogue}`,
    };
    const items = layoutScenarioPanels([], CANVAS_W, 1080, [
      { sourceScript, comicArtStyleId: "webtoon-clean", imagePrompt: "비 오는 역", dialogue },
      { imagePrompt: "도착한 기차", dialogue: "민수: 약속대로 왔어." },
    ]).panels;
    const original = JSON.stringify(items);
    const existing: FrameEl = { id: "existing", type: "frame", x: 24, y: 24, width: 672, height: 400 };

    const result = computeStudioScenarioDraftRelayout({ items, target, elements: [existing], canvasWidth: CANVAS_W, canvasHeight: 1080 });

    expect(result.items).toHaveLength(2);
    const [first, second] = result.items;
    if (!first || !second) throw new Error("재배치한 두 컷이 필요합니다.");
    expect(first.frame.height).toBeGreaterThan(900);
    expect(first.dialogue).toBe(dialogue);
    expect(first.sourceScript).toEqual(sourceScript);
    expect(first.comicArtStyleId).toBe("webtoon-clean");
    expect(first.bubbles).toHaveLength(20);
    for (const bubble of first.bubbles) {
      expect(bubble.y).toBeGreaterThanOrEqual(first.frame.y);
      expect(bubble.y + bubble.height).toBeLessThanOrEqual(first.frame.y + first.frame.height);
      expect(bubble.y + bubble.height).toBeLessThan(second.frame.y);
    }
    expect(second.frame.y).toBeGreaterThanOrEqual(first.frame.y + first.frame.height + 24);
    expect(result.nextCanvasH).toBeGreaterThanOrEqual(second.frame.y + second.frame.height + 24);
    expect(first.frame.y).toBe(target === "current-page" ? existing.y + existing.height + 24 : 24);
    expect(JSON.stringify(items)).toBe(original);
  });
});
