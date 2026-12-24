import { describe, expect, it } from "vitest";

import { autoApplyGutterTransitionsInPages } from "../lettering/studio-cut-gutter-transition-seed";
import { storyNativeCutEffects } from "../planning/story-beats/story-native-editor-effects";
import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";

import type { PlotrCutCard } from "../planning/story-beats/story-beat-types";
import type { PageState } from "../project/page-state";

/** 연출이 넣은 페이지를 함께 편집하는 원고에 보내고, 담긴 획의 이름을 돌려준다. */
function strokeNamesAfterSending(pages: PageState[]): unknown[] {
  const document = new StudioCrdtDocument();
  try {
    publishStudioCrdtSceneGraphDiff(document, [], pages);
    return document.getStrokes().map((stroke) => stroke.payload.extensions?.name);
  } finally {
    document.destroy();
  }
}

const CUT: PlotrCutCard = {
  id: "cut-1", orderIndex: 0, sceneTitle: "번쩍", actionSummary: "", dialogues: [], cameraShot: "", cameraSide: "center",
  locationName: "", emotionBeat: "", tensionScore: 50, effectLine: "none", sfxText: "", referencedAssetIds: [],
  bubblesApplied: false, panelBorderEnabled: true, panelBorderWidthPx: 4, renderReady: false, compositionBrief: "",
};

describe("선 없이 면만 채운 연출", () => {
  it("이야기 편집기의 여백 전환 브리지가 원고에 들어간다", () => {
    const { pages } = autoApplyGutterTransitionsInPages([{
      id: "page-1",
      elements: [
        { id: "cut-1", type: "frame", name: "컷 1 · 섬광 폭발", x: 48, y: 120, width: 624, height: 500 },
        { id: "cut-2", type: "frame", name: "컷 2 · 심연 암전", x: 48, y: 840, width: 624, height: 500 },
      ],
    }]);
    const names = strokeNamesAfterSending(mergeSeededDialoguePagesIntoLiveCanvasPages([], "page-1", pages));
    expect(names).toEqual([expect.stringContaining("여백 브리지 · 컷 1→2"), expect.stringContaining("여백 브리지 · 컷 2 엔딩")]);
  });

  it.each(["focus", "flash", "speed", "fall"] as const)("이야기 컷의 %s 효과가 원고에 들어간다", (effectLine) => {
    const elements = storyNativeCutEffects({ ...CUT, effectLine }, "page-1", 720, 1_000);
    const strokes = elements.filter(({ type }) => type === "draw");
    expect(strokes.length).toBeGreaterThan(0);
    const names = strokeNamesAfterSending([{ id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1_000, elements }]);
    expect(names).toEqual(strokes.map(({ name }) => name));
  });
});
