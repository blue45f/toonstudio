import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { planStudioCrdtBg3dBundleDiff, STUDIO_BG3D_BUNDLE_ACTIVE_ROOT } from "./studio-crdt-bg3d-bundle-refs";

/** 상태 전체를 베끼면 실패하는 문서. */
function unreadableDoc(): Y.Doc {
  const doc = new Y.Doc();
  doc.getMap("strokes").set("ink", "본문");
  Object.defineProperty(doc, "store", { get() { throw new Error("원고 전체를 베꼈다"); } });
  return doc;
}

describe("3D 묶음의 발행 계획", () => {
  it("묶음이 바뀌지 않으면 원고를 베끼지 않고 아무것도 적지 않는다", () => {
    const doc = unreadableDoc();
    const publish = planStudioCrdtBg3dBundleDiff(doc, [{ id: "page-1" }, { id: "page-2" }]);
    publish();
    expect([...doc.getMap(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT).keys()]).toEqual([]);
  });

  it("끌 묶음이 있으면 크기를 확인한 뒤에 적는다", () => {
    const active = JSON.stringify(["page-1", "bundle"]);
    const doc = new Y.Doc();
    doc.getMap<string>(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT).set(active, "revision");
    const publish = planStudioCrdtBg3dBundleDiff(doc, [{ id: "page-1" }]);
    expect(doc.getMap(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT).get(active)).toBe("revision");
    publish();
    expect(doc.getMap(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT).get(active)).toBe("");
    doc.destroy();
  });
});
