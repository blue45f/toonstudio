import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages, studioPageToCrdtPage } from "./studio-crdt-page-bridge";
import { assertStudioCrdtRestorableRemovals, publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";

import type { PageState } from "../project/page-state";
import type { AdjustmentEl, BubbleEl, DrawEl, El, ImageEl, TextEl } from "../studio-element-model";

type Text = TextEl & { groupId?: string };
const text = (id: string, extra: Partial<Text> = {}): Text => ({ id, type: "text", text: id, x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0, ...extra });
const ink = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({ id, type: "draw", kind: "freehand", points: [0, 0, 20, 10], stroke: "#111111", strokeWidth: 3, ...extra });
const page = (id: string, elements: El[], extra: Partial<PageState> = {}): PageState => ({ id, bg: "#ffffff", bgGrad: null, canvasH: 1080, elements, ...extra });

const BUBBLE: BubbleEl = { id: "stuck", type: "bubble", variant: "speech", text: "", x: 0, y: 0, width: 90, height: 60, fill: "#ffffff", textFill: "#111111", rotation: 0 };
const PICTURE: ImageEl = { id: "stuck", type: "image", src: "data:image/png;base64,iVBORw0KGgo=", x: 0, y: 0, width: 90, height: 60, rotation: 0 };
/** 저장본에는 들어 있을 수 있지만 실시간 문서가 받지 않는 요소와, 같은 요소를 받을 수 있게 고친 것. */
const STUCK: readonly { readonly name: string; readonly stuck: El; readonly fixed: El; readonly reason: string }[] = [
  { name: "모양의 점이 너무 많은 말풍선", stuck: { ...BUBBLE, customShapePoints: Array.from({ length: 3_000 }, (_, index) => index + 0.125) }, fixed: { ...BUBBLE, customShapePoints: [0, 0, 90, 0, 90, 60] }, reason: "16KiB" },
  { name: "컷의 ID가 깨진 그림", stuck: { ...PICTURE, frameClipId: "panel\n" }, fixed: { ...PICTURE, frameClipId: "panel" }, reason: "컷 클립 ID" },
  { name: "너무 굵은 획", stuck: ink("stuck", { strokeWidth: 9_000 }), fixed: ink("stuck", { strokeWidth: 900 }), reason: "획 굵기" },
];

const documents: StudioCrdtDocument[] = [];
afterEach(() => { for (const document of documents.splice(0)) document.destroy(); });

/** 저장본 하나를 연 두 편집기. `edit`는 한쪽에서 편집하고, `peer`는 다른 쪽이 보는 원고다. */
function openTogether(saved: PageState[]) {
  const document = new StudioCrdtDocument();
  documents.push(document);
  let pages = saved;
  return {
    document,
    pages: () => pages,
    edit(next: PageState[]) {
      assertStudioCrdtRestorableRemovals(pages, next);
      publishStudioCrdtSceneGraphDiff(document, pages, next);
      pages = next;
    },
    /** 거절된 편집. 까닭을 돌려주고, 실시간 문서를 조금이라도 바꿨으면 실패한다. */
    refuse(next: PageState[]): string {
      const before = document.encodeStateAsUpdate();
      let reason = "";
      try { publishStudioCrdtSceneGraphDiff(document, pages, next); } catch (cause) { reason = String(cause); }
      expect(document.encodeStateAsUpdate()).toEqual(before);
      return reason;
    },
    peer() {
      const remote = new StudioCrdtDocument(document.encodeStateAsUpdate());
      documents.push(remote);
      return reconcileStudioCrdtSceneGraphPages<El, PageState>(saved, remote.getStrokes({ includeDeleted: true }), remote.getSceneElements({ includeDeleted: true }), remote.getPages(true),
        remote.getLayerGroups({ includeDeleted: true })).pages;
    },
  };
}

describe("실시간 문서가 받지 않는 요소가 든 원고", () => {
  describe.each(STUCK)("$name", ({ stuck, fixed, reason }) => {
    const first = text("first"), second = ink("second"), elsewhere = text("elsewhere");
    const saved = [page("page-1", [stuck, first, second]), page("page-2", [elsewhere])];

    it("다른 요소를 고치고 더하고 지우고 순서를 바꾸는 편집은 상대에게 간다", () => {
      const room = openTogether(saved);
      room.edit([page("page-1", [stuck, { ...first, x: 5 }, second]), room.pages()[1] as PageState]);
      room.edit([room.pages()[0] as PageState, page("page-2", [{ ...elsewhere, text: "바꿈" }])]);
      room.edit([page("page-1", [stuck, { ...first, x: 5 }, second, text("added")]), room.pages()[1] as PageState]);
      expect(room.peer()).toMatchObject(room.pages());
      room.edit([page("page-1", [stuck, text("added"), { ...first, x: 5 }]), room.pages()[1] as PageState]);
      expect(room.peer()).toMatchObject(room.pages());
      room.edit([page("page-1", [stuck, { ...first, x: 5 }]), page("page-2", [{ ...elsewhere, text: "바꿈" }, text("added")])]);
      expect(room.peer()).toMatchObject(room.pages());
    });

    it("새 객체로 베끼기만 한 것은 고친 것이 아니다", () => {
      const room = openTogether(saved);
      room.edit(structuredClone(saved).map((copy) => (copy.id === "page-2" ? { ...copy, elements: [{ ...elsewhere, x: 9 }] } : copy)));
      expect(room.peer()).toMatchObject(room.pages());
    });

    it("그 요소를 고치면 까닭을 알리고, 함께 한 편집도 보내지 않는다", () => {
      const room = openTogether(saved);
      const next = [page("page-1", [{ ...stuck, name: "이름" } as El, { ...first, x: 5 }, second, text("added")], { groups: [{ id: "folder", name: "새 폴더" }] }), page("page-2", [])];
      expect(room.refuse(next)).toContain(reason);
      expect(room.refuse([page("page-1", [first, second]), page("page-2", [elsewhere, stuck])])).toContain(reason);
      expect(room.refuse([...saved, page("page-3", [{ ...stuck, id: "copy" } as El])])).toContain(reason);
    });

    it("받을 수 있게 고치면 요소를 통째로 보낸다", () => {
      const room = openTogether(saved);
      room.edit([page("page-1", [fixed, first, second]), saved[1] as PageState]);
      expect(room.peer()).toMatchObject(room.pages());
      room.edit([page("page-1", [{ ...fixed, opacity: 0.5 } as El, first, second]), saved[1] as PageState]);
      // 이 편집기에만 원본이 있는 그림은 자리와 보이기만 공유한다.
      expect(room.peer()[0]?.elements[0]).toMatchObject(stuck.type === "image" ? { id: "stuck" } : { id: "stuck", opacity: 0.5 });
    });

    it("복구 불가 삭제를 원자적으로 거절하고, 고친 뒤 삭제·되돌리기는 상대에게 전달된다", () => {
      const room = openTogether(saved);
      const destructive = [page("page-1", [{ ...first, x: 5 }, second]), page("page-2", [])];
      expect(room.refuse(destructive)).toContain("irreversible-deletion");
      expect(room.peer()).toMatchObject(saved);
      expect(room.refuse([saved[1] as PageState])).toContain("irreversible-deletion");
      expect(room.peer()).toMatchObject(saved);
      const repaired = [page("page-1", [fixed, first, second]), saved[1] as PageState];
      room.edit(repaired);
      room.edit([page("page-1", [first, second]), saved[1] as PageState]);
      expect(room.peer()).toMatchObject(room.pages());
      room.edit(repaired);
      expect(room.peer()).toMatchObject(repaired);
    });
  });

  it("컷에 연결된 색조 보정은 그대로 공유한다. 화면이 보정의 컷을 보지 않으므로 그 연결만 보내지 않는다", () => {
    const correction: AdjustmentEl & { frameClipId: string } = { id: "hue", type: "adjustment", x: 0, y: 0, width: 90, height: 60, rotation: 0, adjustment: "hsl", parameters: {}, clipToBelow: false, frameClipId: "panel" };
    const saved = [page("page-1", [text("first"), correction])];
    const room = openTogether(saved);
    room.edit([page("page-1", [correction, text("first")])]);
    room.edit([page("page-1", [{ ...correction, clipToBelow: true, frameClipId: "other" } as El, text("first"), text("added")])]);
    expect(room.peer()[0]?.elements.map(({ id }) => id)).toEqual(["hue", "first", "added"]);
    expect(room.document.getSceneElement("hue")?.payload).toEqual({ version: 1, type: "reference", props: { elementType: "adjustment" } });
  });

  it("상대가 이미 고쳐 실시간 문서에 있는 요소는, 고친 값과 문서의 값을 견줘 달라진 것만 보낸다", () => {
    const { stuck } = STUCK[0] as (typeof STUCK)[number];
    const room = openTogether([page("page-1", [stuck])]);
    publishStudioCrdtSceneGraphDiff(room.document, [], [page("page-1", [{ ...BUBBLE, text: "상대", x: 7 }])]);
    room.edit([page("page-1", [{ ...BUBBLE, text: "나", x: 7 }])]);
    expect(room.document.getSceneElement("stuck")?.payload.props).toMatchObject({ text: "나", x: 7 });
    expect(room.document.getSceneElements()).toHaveLength(1);
  });
});

describe("실시간 문서가 받지 않는 폴더나 페이지 정보가 든 원고", () => {
  const folder = { id: "folder", name: "폴더\u0007" };
  const inside = text("inside", { groupId: "folder" });

  it("폴더 안팎의 요소를 고치고 폴더를 접을 수 있으며, 폴더의 이름을 고치면 보낸다", () => {
    const room = openTogether([page("page-1", [inside, ink("outside")], { groups: [folder] })]);
    room.edit([page("page-1", [{ ...inside, x: 4 }, ink("outside", { opacity: 0.5 })], { groups: [folder] })]);
    room.edit([page("page-1", room.pages()[0]?.elements ?? [], { groups: [{ ...folder, collapsed: true }] })]);
    expect(room.document.getLayerGroups({ includeDeleted: true })).toEqual([]);
    expect(room.document.getSceneElement("inside")).toMatchObject({ layerId: "folder", payload: { props: { x: 4 } } });
    expect(room.refuse([page("page-1", room.pages()[0]?.elements ?? [], { groups: [{ ...folder, hidden: true }] })])).toContain("그룹 이름");
    room.edit([page("page-1", room.pages()[0]?.elements ?? [], { groups: [{ id: "folder", name: "폴더" }] })]);
    expect(room.peer()[0]?.groups).toEqual([{ id: "folder", name: "폴더" }]);
  });

  it("복구 불가 폴더는 삭제하지 않고, 정상 이름으로 고친 뒤 삭제·되돌리기를 한다", () => {
    const saved = [page("page-1", [inside], { groups: [folder] })];
    const room = openTogether(saved);
    const removed = [page("page-1", [text("inside")], { groups: [] })];
    expect(room.refuse(removed)).toContain("irreversible-deletion");
    expect(room.peer()).toMatchObject(saved);
    const repaired = [page("page-1", [inside], { groups: [{ id: "folder", name: "폴더" }] })];
    room.edit(repaired);
    room.edit(removed);
    expect(room.document.getLayerGroup("page-1", "folder", true)).toMatchObject({ deleted: true });
    expect(room.peer()[0]?.groups ?? []).toEqual([]);
    room.edit(repaired);
    expect(room.peer()).toMatchObject(repaired);
  });

  // 한글 메모는 2,700자를 조금 넘으면 페이지 정보의 8KiB를 넘는다.
  const note = "가".repeat(2_800);

  it("메모가 너무 긴 페이지에서도 요소를 고치고 페이지를 더하거나 지운다. 그 페이지의 정보를 고치면 까닭을 알린다", () => {
    const room = openTogether([page("page-1", [text("first")], { note }), page("page-2", [])]);
    room.edit([page("page-1", [text("first", { x: 3 })], { note }), page("page-2", [])]);
    room.edit([page("page-1", [text("first", { x: 3 })], { note }), page("page-2", []), page("page-3", [text("third")])]);
    expect(room.peer()).toMatchObject(room.pages());
    expect(room.refuse([page("page-1", [text("first", { x: 3 })], { note, bg: "#eeeeee" }), ...room.pages().slice(1)])).toContain("8KiB");
    room.edit([page("page-1", [text("first", { x: 3 })], { note: "짧게", bg: "#eeeeee" }), ...room.pages().slice(1)]);
    expect(room.peer()).toMatchObject(room.pages());
  });

  it("복구 불가 페이지의 삭제도 차단하고 메모를 고친 뒤 삭제·되돌리기를 한다", () => {
    const saved = [page("page-1", [text("first")], { note }), page("page-2", [])];
    const room = openTogether(saved);
    expect(room.refuse([page("page-2", [])])).toContain("irreversible-deletion");
    expect(room.peer()).toMatchObject(saved);
    const repaired = [page("page-1", [text("first")], { note: "짧게" }), page("page-2", [])];
    room.edit(repaired);
    room.edit([page("page-2", [])]);
    expect(room.peer()).toMatchObject(room.pages());
    room.edit(repaired);
    expect(room.peer()).toMatchObject(repaired);
  });
});

describe("편집 한 번이 읽는 것", () => {
  it("건드리지 않은 요소와 페이지는 값을 읽지 않는다", () => {
    let reads = 0;
    const counted = <T extends object, K extends keyof T>(value: T, key: K): T => {
      const kept = value[key];
      return Object.defineProperty({ ...value }, key, { enumerable: true, get: () => { reads += 1; return kept; } });
    };
    const elements: El[] = [...Array.from({ length: 20 }, (_, index) => counted(text(`text-${index}`), "text")), ...Array.from({ length: 20 }, (_, index) => counted(ink(`ink-${index}`), "points"))];
    const other = counted(page("page-2", []), "note");
    const room = openTogether([page("page-1", [...elements, text("moving")]), other]);
    room.edit([page("page-1", [...elements, text("moving", { x: 1 })]), other]);
    expect(reads).toBeGreaterThan(0);
    reads = 0;
    room.edit([page("page-1", [...elements, text("moving", { x: 2 })]), other]);
    room.edit([page("page-1", [...elements, text("moving", { x: 2 }), text("added")]), other]);
    room.edit([page("page-1", [text("added"), ...elements]), other]);
    expect(reads).toBe(0);
  });
});

describe("설정이 너무 커서 보내지 못하던 페이지", () => {
  const colorProof: PageState["colorProof"] = {
    version: 1, sourceSpace: "srgb", intent: "media-relative",
    profile: { name: "교정", base64: "AAAA".repeat(1_366), sha256: "0".repeat(64), embeddingAuthorized: true },
  };
  const saved = page("page-1", [], { note: "가".repeat(1_500), colorProof, guideColor: "#aa0000" });
  const { colorProof: _colorProof, ...fits } = saved;
  /** 서버가 저장본에 실시간 문서를 합친 페이지. */
  const onServer = (document: StudioCrdtDocument) => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, document.encodeStateAsUpdate());
    return (materializeStudioAuthoringFromCrdt({ baseline: { pagesList: [saved] }, doc }) as { pagesList: PageState[] }).pagesList[0];
  };

  it.each([
    { name: "기록이 아직 없으면", recorded: false },
    { name: "작을 때 남긴 기록이 있으면", recorded: true },
  ])("$name 이번에 비운 설정이 남의 원고와 서버에서도 사라진다", ({ recorded }) => {
    expect(() => studioPageToCrdtPage(saved)).toThrow(/8KiB/u);
    const room = openTogether([saved]);
    if (recorded) room.document.addPage(studioPageToCrdtPage(page("page-1", [])));
    room.edit([fits]);
    for (const seen of [room.peer()[0], onServer(room.document)]) {
      expect(seen).not.toHaveProperty("colorProof");
      expect(seen).toMatchObject({ note: fits.note, guideColor: "#aa0000" });
    }
  });

  it("새로 만든 페이지에는 비웠다는 표시를 남기지 않는다", () => {
    const room = openTogether([page("page-0", [])]);
    room.edit([page("page-0", []), fits]);
    expect(room.document.getPage("page-1")?.unsetProps ?? []).toEqual([]);
  });
});
