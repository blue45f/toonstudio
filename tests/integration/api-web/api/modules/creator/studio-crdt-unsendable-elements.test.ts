import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { El } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const box = { id: "stuck", x: 0, y: 0, width: 90, height: 60, rotation: 0 } as const;
/** 이름이 요소 하나의 한도(16KiB)를 넘어 보낼 수 없다. */
const name = "가".repeat(6_000);
/** 저장본에는 있을 수 있지만 실시간 문서가 받지 않는 요소를 종류마다 하나씩. */
const STUCK: readonly El[] = [
  { id: "stuck", type: "text", text: "글", x: 0, y: 0, width: 90, fontSize: 20, fill: "#111111", rotation: 0, name },
  { ...box, type: "bubble", variant: "speech", text: "글", fill: "#ffffff", textFill: "#111111", name },
  { id: "stuck", type: "sticker", text: "★", x: 0, y: 0, fontSize: 20, rotation: 0, name },
  { ...box, type: "frame", name },
  { ...box, type: "focusLines", lineCount: 9, innerRadius: 1, outerRadius: 9, stroke: "#111111", strokeWidth: 1, noise: 0, name },
  { ...box, type: "speedLines", lineCount: 9, direction: "vertical", stroke: "#111111", strokeWidth: 1, name },
  { ...box, type: "image", src: "data:image/png;base64,iVBORw0KGgo=", frameClipId: "panel\u0007" },
  { id: "stuck", type: "draw", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 9_000 },
];
const NEIGHBOR: El = { id: "neighbor", type: "text", text: "옆", x: 0, y: 0, width: 90, fontSize: 20, fill: "#111111", rotation: 0 };
const page = (id: string, elements: El[], extra: Partial<PageState> = {}): PageState => ({ id, bg: "#ffffff", bgGrad: null, canvasH: 1080, elements, ...extra });

/** 저장본 하나를 편집하는 웹 편집기와, 서버의 검사를 거쳐 그 변경을 받은 다른 편집기와 저장본. */
function deliver(saved: PageState[], edits: PageState[][], refused?: PageState[]) {
  const local = new StudioCrdtDocument(), stored = new Y.Doc();
  try {
    let previous = saved;
    for (const next of edits) {
      publishStudioCrdtSceneGraphDiff(local, previous, next);
      previous = next;
      Y.applyUpdate(stored, local.encodeStateAsUpdate());
      expect(hasValidStudioCrdtRootSchema(stored)).toBe(true);
    }
    if (refused) {
      const before = local.encodeStateAsUpdate();
      expect(() => publishStudioCrdtSceneGraphDiff(local, previous, refused)).toThrow("irreversible-deletion");
      expect(local.encodeStateAsUpdate()).toEqual(before);
    }
    const remote = new StudioCrdtDocument(Y.encodeStateAsUpdate(stored));
    const { pages } = reconcileStudioCrdtSceneGraphPages<El, PageState>(saved, remote.getStrokes({ includeDeleted: true }), remote.getSceneElements({ includeDeleted: true }), remote.getPages(true),
      remote.getLayerGroups({ includeDeleted: true }));
    remote.destroy();
    return { received: pages, stored: materializeStudioAuthoringFromCrdt({ baseline: { version: 2, pagesList: saved }, doc: stored }) };
  } finally { local.destroy(); stored.destroy(); }
}

describe("실시간 문서가 받지 않는 요소가 든 원고의 서버 왕복", () => {
  it.each(STUCK.map((stuck) => [stuck.type, stuck] as const))("%s: 옆의 요소 편집과 삭제·Undo 통과, 복구 불가 삭제는 저장과 피어에 반영하지 않는다", (_type, stuck) => {
    const saved = [page("page-1", [stuck, NEIGHBOR])], moved = { ...NEIGHBOR, x: 7 } as El;
    const edited = deliver(saved, [[page("page-1", [stuck, moved])]]);
    expect(edited.received).toEqual([page("page-1", [stuck, moved])]);
    expect(edited.stored).toMatchObject({ pagesList: [{ elements: [stuck, moved] }] });
    const kept = deliver(saved, [[page("page-1", [stuck, moved])]], [page("page-1", [{ ...moved, x: 99 } as El])]);
    expect(kept.received).toEqual([page("page-1", [stuck, moved])]);
    expect(kept.stored).toMatchObject({ pagesList: [{ elements: [stuck, moved] }] });
    const ordinaryDelete = deliver(saved, [[page("page-1", [stuck, moved])], [page("page-1", [stuck])], [page("page-1", [stuck, moved])]]);
    expect(ordinaryDelete.received).toEqual([page("page-1", [stuck, moved])]);
    expect(ordinaryDelete.stored).toMatchObject({ pagesList: [{ elements: [stuck, moved] }] });
  });

  it("컷에 연결된 색조 보정이 있는 원고도 서버가 받는다", () => {
    const correction: El = { ...box, id: "hue", type: "adjustment", adjustment: "hsl", parameters: {}, clipToBelow: false, frameClipId: "panel" };
    const moved = [page("page-1", [correction, { ...NEIGHBOR, x: 7 } as El])];
    const { received, stored } = deliver([page("page-1", [NEIGHBOR, correction])], [moved]);
    expect(received[0]?.elements.map(({ id }) => id)).toEqual(["hue", "neighbor"]);
    expect(stored).toMatchObject({ pagesList: [{ elements: [{ id: "hue" }, { id: "neighbor", x: 7 }] }] });
  });

  it("받지 않는 폴더와 페이지 정보가 있어도 다른 편집이 전달되고, 복구 불가 삭제는 남지 않는다", () => {
    const saved = [page("page-1", [NEIGHBOR], { note: "가".repeat(2_800), groups: [{ id: "folder", name: "폴더\u0007" }] }), page("page-2", [])];
    const moved = [page("page-1", [{ ...NEIGHBOR, x: 7 } as El], { note: saved[0]?.note, groups: saved[0]?.groups }), page("page-2", [])];
    expect(deliver(saved, [moved]).received).toEqual(moved);
    const ungrouped = [page("page-1", moved[0]?.elements ?? [], { note: saved[0]?.note, groups: [] }), page("page-2", [])];
    expect(deliver(saved, [moved], ungrouped).received).toEqual(moved);
    expect(deliver(saved, [moved], [page("page-2", [])]).received).toEqual(moved);
  });
});
