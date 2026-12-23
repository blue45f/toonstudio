import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createBg3dBundleProjectFixture } from "../bg3d/studio-bg3d-bundle-project.test-fixture";

import { planStudioCrdtBg3dBundleDiff, readStudioCrdtBg3dBundleReferences, STUDIO_BG3D_BUNDLE_ACTIVE_ROOT } from "./studio-crdt-bg3d-bundle-refs";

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

  it("켜 둔 revision은 그대로이고 그 참조만 없어도 적는다", async () => {
    const [page] = (await createBg3dBundleProjectFixture()).project.pagesList, doc = new Y.Doc();
    if (!page) throw new Error("묶음이 든 페이지가 없습니다.");
    doc.getMap<string>(STUDIO_BG3D_BUNDLE_ACTIVE_ROOT).set(JSON.stringify([page.id, "bundle-1"]), "rev-1");
    planStudioCrdtBg3dBundleDiff(doc, [page])();
    expect(readStudioCrdtBg3dBundleReferences(doc, page.id)).toMatchObject({ active: { "bundle-1": "rev-1" }, revisions: [{ renderRevisionId: "rev-1" }] });
    doc.destroy();
  });
});
