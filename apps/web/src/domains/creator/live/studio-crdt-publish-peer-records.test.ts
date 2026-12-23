import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../bg3d/studio-bg3d-scene-document";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dStageDocument } from "../workspace/shared-3d-stage-document";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { asStudioCrdtDocumentHost } from "./studio-crdt-document-host";
import { publishStudioCrdtDrawGraphDiff, publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";

import type { PageState } from "../project/page-state";
import type { DrawEl, El, TextEl } from "../studio-element-model";

type Grouped = { groupId?: string };
const text = (id: string, extra: Partial<TextEl & Grouped> = {}): El => ({ id, type: "text", text: id, x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0, ...extra });
const ink = (id: string, extra: Partial<DrawEl & Grouped> = {}): El => ({ id, type: "draw", kind: "freehand", points: [0, 0, 20, 10], stroke: "#111111", strokeWidth: 3, ...extra });
const page = (id: string, elements: El[], extra: Partial<PageState> = {}): PageState => ({ id, bg: "#ffffff", bgGrad: null, canvasH: 1080, elements, ...extra });

const documents: StudioCrdtDocument[] = [];
afterEach(() => { for (const document of documents.splice(0)) document.destroy(); });

/** `recorded`가 이미 적혀 있는 실시간 문서. 저장본과 달리 상대가 먼저 보낸 것을 뜻한다. */
function sharedDocument(recorded: PageState[] = []): StudioCrdtDocument {
  const document = new StudioCrdtDocument();
  documents.push(document);
  publishStudioCrdtSceneGraphDiff(document, [], recorded);
  return document;
}
/** 페이지에 놓인 요소의 차례. */
const orderOn = (document: StudioCrdtDocument, pageId: string): string[] =>
  [...document.getStrokes({ pageId }), ...document.getSceneElements({ pageId })].sort((left, right) => left.orderIndex - right.orderIndex).map(({ id }) => id);

describe("저장본에만 있던 것의 발행", () => {
  it("폴더 안의 요소를 고치면, 요소가 가리키는 폴더도 건드리지 않았지만 함께 적는다", () => {
    const groups = [{ id: "folder", name: "폴더", hidden: true }], document = sharedDocument();
    publishStudioCrdtSceneGraphDiff(document, [page("page-1", [text("inside", { groupId: "folder" })], { groups })], [page("page-1", [text("inside", { groupId: "folder", x: 4 })], { groups })]);
    expect(document.getSceneElement("inside")).toMatchObject({ layerId: "folder", payload: { props: { x: 4 } } });
    expect(document.getLayerGroup("page-1", "folder")?.payload.props).toMatchObject({ name: "폴더", hidden: true });
  });

  it("두 페이지에 ID가 같은 폴더가 있어도 따로 적는다", () => {
    const document = sharedDocument([page("page-1", [], { groups: [{ id: "folder", name: "첫째" }] }), page("page-2", [], { groups: [{ id: "folder", name: "둘째" }] })]);
    expect(document.getLayerGroups().map(({ pageId, payload }) => [pageId, payload.props.name])).toEqual([["page-1", "첫째"], ["page-2", "둘째"]]);
  });

  it("획은 베끼기만 했으면 적지 않고, 모양은 그대로 두고 폴더나 페이지만 옮겼으면 적는다", () => {
    const document = sharedDocument();
    publishStudioCrdtDrawGraphDiff(
      document, [page("page-1", [ink("copied"), ink("grouped"), ink("carried")]), page("page-2", [])],
      [page("page-1", [ink("copied"), ink("grouped", { groupId: "folder" })]), page("page-2", [ink("carried")])],
    );
    expect(document.getStrokes().map(({ id, pageId, layerId }) => [id, pageId, layerId])).toEqual([["grouped", "page-1", "folder"], ["carried", "page-2", "page-root"]]);
  });

  it("되돌리기를 맞추는 발행은 새로 생긴 획을 적지 않는다. 그 획은 그리던 쪽이 적는다", () => {
    const document = sharedDocument();
    expect(publishStudioCrdtDrawGraphDiff(document, [page("page-1", [])], [page("page-1", [ink("drawn")])], { registerNewDraws: false })).toBe(0);
    expect(document.getStrokes({ includeDeleted: true })).toEqual([]);
  });

  it.each([
    { what: "획", code: "duplicate-draw-id", pages: [page("page-1", [ink("same")]), page("page-2", [ink("same")])] },
    { what: "요소", code: "duplicate-scene-element-id", pages: [page("page-1", [text("same")]), page("page-2", [text("same")])] },
    { what: "폴더", code: "duplicate-layer-group-id", pages: [page("page-1", [], { groups: [{ id: "same", name: "첫째" }, { id: "same", name: "둘째" }] })] },
  ])("$what의 ID가 겹치는 원고는 아무것도 적지 않고 거절한다", ({ code, pages }) => {
    const document = sharedDocument();
    expect(() => publishStudioCrdtSceneGraphDiff(document, [], pages)).toThrow(expect.objectContaining({ code }));
    expect([document.getStrokes(), document.getSceneElements(), document.getPages()]).toEqual([[], [], []]);
  });

  describe("공유 3D 무대", () => {
    const character = { id: "character", type: "image", src: "data:image/png;base64,iVBORw0KGgo=", x: 0, y: 0, width: 90, height: 60, rotation: 0, hidden: true, vrmScene: createStudioVrmSceneDocument() } as El;
    const shared3dStage = createStudioShared3dStageDocument({
      backgroundBundleId: "bundle", characterElementIds: ["character"], hiddenByStageElementIds: ["character"],
      elements: [{ id: "background", type: "image", bg3dLtBundleId: "bundle", bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT }, character],
    }) ?? undefined;

    it("무대가 숨기던 인물을 그대로 두고 무대만 없애면, 숨김을 사용자가 고른 값으로 적는다", () => {
      const staged = [page("page-1", [character], { shared3dStage })], document = sharedDocument(staged);
      expect(document.getSceneElement("character")?.payload.props.hidden).toBe(false);
      publishStudioCrdtSceneGraphDiff(document, staged, [page("page-1", [character])]);
      expect(document.getSceneElement("character")?.payload.props.hidden).toBe(true);
    });

    it("무대가 있는 새 페이지의 정보는, 상대가 나중에 옛 저장본의 값을 기준으로 적어도 그대로다", () => {
      const document = sharedDocument([page("page-1", [character], { shared3dStage, bg: "#123456" })]);
      const record = asStudioCrdtDocumentHost(document).doc.getMap("studio-page:page-1");
      record.set("base:bg", "#ffffff");
      expect(document.getPage("page-1")?.payload.props.bg).toBe("#123456");
    });
  });
});

describe("상대가 먼저 고친 것의 발행", () => {
  it("보낼 수 없던 것을 고치면 상대가 적어 둔 값과 견줘 달라진 것만 적는다", () => {
    const document = sharedDocument([page("page-1", [ink("ink", { opacity: 0.5 })], { groups: [{ id: "folder", name: "상대", locked: true }], bg: "#123456", note: "상대" })]);
    const stuck = [page("page-1", [ink("ink", { strokeWidth: 9_000 })], { groups: [{ id: "folder", name: "폴더\u0007" }], note: "가".repeat(2_800) })];
    publishStudioCrdtSceneGraphDiff(document, stuck, [page("page-1", [ink("ink", { strokeWidth: 9, opacity: 0.5 })], { groups: [{ id: "folder", name: "나", locked: true }], bg: "#123456", note: "나" })]);
    expect(document.getStroke("ink")?.payload).toMatchObject({ strokeWidth: 9, opacity: 0.5 });
    expect(document.getLayerGroup("page-1", "folder")?.payload.props).toMatchObject({ name: "나", locked: true });
    expect(document.getPage("page-1")?.payload.props).toMatchObject({ bg: "#123456", note: "나" });
  });

  it("상대가 지운 획은 옛 원고에서 고쳐도 살아나지 않고, 없던 것을 다시 넣으면 살아난다", () => {
    const saved = [page("page-1", [ink("ink")])], edited = [page("page-1", [ink("ink", { stroke: "#ff0000" })])], document = sharedDocument(saved);
    document.deleteStroke("ink");
    publishStudioCrdtSceneGraphDiff(document, saved, edited);
    expect(document.getStroke("ink", true)?.deleted).toBe(true);
    publishStudioCrdtSceneGraphDiff(document, [page("page-1", [])], edited);
    expect(document.getStroke("ink")?.payload.stroke).toBe("#ff0000");
  });

  it("상대가 같은 ID로 먼저 더한 요소와 페이지와 폴더는 덮어쓰지 않는다", () => {
    const document = sharedDocument([page("page-1", []), page("page-2", [text("added", { text: "상대" })], { bg: "#123456", groups: [{ id: "folder", name: "상대" }] })]);
    publishStudioCrdtSceneGraphDiff(document, [page("page-1", [])], [page("page-1", []), page("page-2", [text("added", { text: "나" })], { groups: [{ id: "folder", name: "나" }] })]);
    expect(document.getSceneElement("added")?.payload.props.text).toBe("상대");
    expect(document.getPage("page-2")?.payload.props.bg).toBe("#123456");
    expect(document.getLayerGroup("page-2", "folder")?.payload.props.name).toBe("상대");
  });

  it("상대가 다른 페이지로 옮긴 요소는, 옛 페이지에서 차례를 바꿔도 옮긴 자리에 그대로 있다", () => {
    const saved = [page("page-1", [text("words"), ink("line"), text("a"), ink("b"), text("c")]), page("page-2", [text("top")])], document = sharedDocument(saved);
    document.patchSceneElement("words", { pageId: "page-2" });
    document.patchStroke("line", { pageId: "page-2" });
    for (const id of ["words", "line"]) document.moveElement(id, "top");
    expect(orderOn(document, "page-2")).toEqual(["words", "line", "top"]);
    publishStudioCrdtSceneGraphDiff(document, saved, [page("page-1", [text("words"), ink("line"), ink("b"), text("a"), text("c")]), page("page-2", [text("top")])]);
    expect(orderOn(document, "page-1")).toEqual(["b", "a", "c"]);
    expect(orderOn(document, "page-2")).toEqual(["words", "line", "top"]);
  });
});
