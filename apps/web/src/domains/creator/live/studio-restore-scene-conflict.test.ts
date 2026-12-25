import { expect, it } from "vitest";
import type { PageState } from "../project/page-state";
import type { El, TextEl } from "../studio-element-model";
import { StudioCrdtDocument } from "./studio-crdt-document";
import { publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";

const text = (id: string): TextEl => ({
  id, type: "text", text: id, x: 1, y: 2, width: 80, fontSize: 20, fill: "#222", rotation: 0,
});
const page = (elements: El[]): PageState => ({
  id: "page", bg: "#fff", bgGrad: null, canvasH: 720, elements,
});

it("rejects incompatible scene IDs before deleting another existing element", () => {
  const doc = new StudioCrdtDocument();
  try {
    const before = [page([text("victim"), text("same-id")])];
    publishStudioCrdtSceneGraphDiff(doc, [], before);
    const state = doc.encodeStateAsUpdate();
    const after = [page([{ id: "same-id", type: "frame", x: 0, y: 0, width: 200, height: 200 }])];
    expect(() => publishStudioCrdtSceneGraphDiff(doc, before, after))
      .toThrow("element-type-change-not-allowed");
    expect(doc.getSceneElement("victim", true)?.deleted).toBe(false);
    expect(doc.encodeStateAsUpdate()).toEqual(state);
  } finally {
    doc.destroy();
  }
});
