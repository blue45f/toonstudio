import { describe, expect, it } from "vitest";

import { convertTextElementsToBubbles } from "../lettering/studio-dialogue-format";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "./studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";

import type { PageState } from "../project/page-state";
import type { BubbleEl, El, TextEl } from "../studio-element-model";

const TEXT: TextEl = { id: "line", type: "text", text: "첫 대사", x: 40, y: 50, width: 200, fontSize: 22, fill: "#123456", rotation: 0, wrapInBox: true, skewX: 6, paintOrder: "fill" };
const POINTING: BubbleEl = { id: "pointing", type: "bubble", variant: "speech", text: "너!", x: 0, y: 0, width: 80, height: 60, fill: "#ffffff", textFill: "#111111", rotation: 0, tailAnchorId: "line" };
const pagesOf = (elements: El[]): PageState[] => [{ id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements }];

describe("함께 편집하는 원고에서 글자를 말풍선으로 바꾸기", () => {
  const before = pagesOf([TEXT, POINTING]);
  const after = convertTextElementsToBubbles(before, { elementIds: ["line"], variant: "speech", idMap: new Map([["line", "bubble"]]) }) as PageState[];
  /** 저장본 `before`를 연 다른 편집기의 원고. */
  const seenBy = (document: StudioCrdtDocument) => {
    const peer = new StudioCrdtDocument(document.encodeStateAsUpdate());
    try {
      return reconcileStudioCrdtSceneGraphPages<El, PageState>(before, peer.getStrokes({ includeDeleted: true }), peer.getSceneElements({ includeDeleted: true }), peer.getPages(true),
        peer.getLayerGroups({ includeDeleted: true })).pages[0]?.elements;
    } finally { peer.destroy(); }
  };

  it.each([{ name: "이미 함께 편집하던 글자", registered: true }, { name: "저장본에서 연 뒤 처음 건드린 글자", registered: false }])("$name", ({ registered }) => {
    const document = new StudioCrdtDocument();
    try {
      if (registered) publishStudioCrdtSceneGraphDiff(document, [], before);
      publishStudioCrdtSceneGraphDiff(document, before, after);
      const [bubble, pointing] = seenBy(document) ?? [];
      expect(bubble).toEqual(JSON.parse(JSON.stringify(after[0]?.elements[0])));
      expect(bubble).toMatchObject({ id: "bubble", type: "bubble", text: "첫 대사", textFill: "#123456" });
      expect(pointing).toMatchObject({ id: "pointing", tailAnchorId: "bubble" });

      publishStudioCrdtSceneGraphDiff(document, after, before);
      expect(seenBy(document)).toEqual(before[0]?.elements);
      publishStudioCrdtSceneGraphDiff(document, before, after);
      expect(seenBy(document)?.map(({ id }) => id)).toEqual(["bubble", "pointing"]);
    } finally { document.destroy(); }
  });

  it("ID를 유지한 채 종류를 바꾸면 거절하므로 새 ID가 필요하다", () => {
    const document = new StudioCrdtDocument();
    try {
      publishStudioCrdtSceneGraphDiff(document, [], before);
      const kept = convertTextElementsToBubbles(before, { elementIds: ["line"], variant: "speech" }) as PageState[];
      expect(() => publishStudioCrdtSceneGraphDiff(document, before, kept)).toThrow("element-type-change-not-allowed");
    } finally { document.destroy(); }
  });
});
