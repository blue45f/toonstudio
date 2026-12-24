import { afterEach, describe, expect, it } from "vitest";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { studioDrawElementToCrdtStroke } from "./studio-crdt-draw-bridge";
import { reconcileStudioCrdtSceneGraphPages, studioCrdtStrokeToDrawElement } from "./studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";

import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";

/** 올가미로 칠한 면처럼 안을 채운 자유선. */
const FILLED: DrawEl = {
  id: "cross",
  type: "draw",
  kind: "freehand",
  mode: "pen",
  points: [0, 0, 20, 20, 0, 20, 20, 0],
  stroke: "#222222",
  strokeWidth: 2,
  fill: "#3366cc",
};
const pagesOf = (element: El): PageState[] => [{
  id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1_080, elements: [element],
}];

describe("studio fill rule document round trip", () => {
  it("keeps an even-odd freehand fill and drops any other rule", () => {
    const input = studioDrawElementToCrdtStroke("page-1", {
      id: "cross",
      type: "draw",
      kind: "freehand",
      mode: "pen",
      points: [0, 0, 20, 20],
      pressures: [0.4, 0.8],
      stroke: "#222222",
      strokeWidth: 2,
      fill: "#3366cc",
      fillRule: "evenodd",
    });
    expect(input.payload.fillRule).toBe("evenodd");
    const restored = studioCrdtStrokeToDrawElement({
      ...input,
      status: "finalized",
      deleted: false,
      orderIndex: 0,
    });
    expect(restored.fill).toBe("#3366cc");
    expect(restored.fillRule).toBe("evenodd");

    const poisoned = studioCrdtStrokeToDrawElement({
      ...input,
      payload: { ...input.payload, fillRule: "nonzero" },
      status: "finalized",
      deleted: false,
      orderIndex: 1,
    });
    expect(poisoned.fillRule).toBeUndefined();
  });

  describe("실시간 문서로 보낼 때", () => {
    const documents: StudioCrdtDocument[] = [];
    afterEach(() => { for (const document of documents.splice(0)) document.destroy(); });

    /** 한쪽 편집을 다른 편집기가 받았을 때의 획. */
    function received(local: StudioCrdtDocument): DrawEl {
      const remote = new StudioCrdtDocument();
      documents.push(remote);
      remote.applyUpdate(local.encodeStateAsUpdate());
      const { pages } = reconcileStudioCrdtSceneGraphPages<El, PageState>(
        pagesOf(FILLED), remote.getStrokes(), remote.getSceneElements(), remote.getPages(), remote.getLayerGroups(),
      );
      return pages[0]!.elements[0] as DrawEl;
    }

    it("새로 넣은 획의 «겹친 면 비우기»가 사라지지 않는다", () => {
      const local = new StudioCrdtDocument();
      documents.push(local);
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf({ ...FILLED, fillRule: "evenodd" }));
      expect(received(local).fillRule).toBe("evenodd");
    });

    it("이미 있는 획의 «겹친 면 비우기»를 켜고 끌 수 있다", () => {
      const local = new StudioCrdtDocument();
      documents.push(local);
      const emptied: DrawEl = { ...FILLED, fillRule: "evenodd" };
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf(FILLED));
      publishStudioCrdtSceneGraphDiff(local, pagesOf(FILLED), pagesOf(emptied));
      expect(received(local).fillRule).toBe("evenodd");
      publishStudioCrdtSceneGraphDiff(local, pagesOf(emptied), pagesOf(FILLED));
      expect(received(local).fillRule).toBeUndefined();
    });
  });
});
