import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { asStudioCrdtDocumentHost } from "./studio-crdt-document-host";

import type { StudioCrdtSceneElementInput, StudioCrdtStrokeInput } from "./studio-crdt-document";

const stroke = (id: string, pageId = "page", layerId = "page-root"): StudioCrdtStrokeInput => ({
  id, pageId, layerId, payload: { version: 1, type: "draw", kind: "freehand", mode: "pen", stroke: "#111111", strokeWidth: 4, points: [0, 0, 9, 9] },
});
const text = (id: string, pageId = "page", layerId = "page-root"): StudioCrdtSceneElementInput => ({
  id, pageId, layerId, payload: { version: 1, type: "text", props: { text: id, x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0 } },
});

/** 순서 배열을 처음부터 훑어 구한 자리. 하나씩 찾은 값이 이것과 같아야 한다. */
function scannedPlaces(document: StudioCrdtDocument): Record<string, number> {
  const places: Record<string, number> = {};
  asStudioCrdtDocumentHost(document).order.forEach((entry, index) => {
    if (entry instanceof Y.Map && entry.get("active") === true) places[String(entry.get("strokeId") ?? entry.get("elementId"))] = index;
  });
  return places;
}

function foundPlaces(document: StudioCrdtDocument, ids: Iterable<string>): Record<string, number> {
  return Object.fromEntries([...ids].flatMap((id) => {
    const record = document.getStroke(id, true) ?? document.getSceneElement(id, true);
    return record ? [[id, record.orderIndex]] : [];
  }));
}

function receive(from: StudioCrdtDocument, to: StudioCrdtDocument): void {
  const source = asStudioCrdtDocumentHost(from).doc, target = asStudioCrdtDocumentHost(to).doc;
  Y.applyUpdate(target, Y.encodeStateAsUpdate(source, Y.encodeStateVector(target)));
}

/** 같은 시험이 늘 같은 차례로 돌게 하는 난수. */
function sequence(seed: number): (below: number) => number {
  let state = seed;
  return (below) => { state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0; return (state >>> 8) % below; };
}

describe("요소가 순서에서 놓인 자리", () => {
  it.each([1, 2, 3, 4])("더하고 옮기고 폴더를 바꾸고 지우고 상대의 변경을 받아도 훑어서 찾은 자리와 같다 (%i)", (seed) => {
    const local = new StudioCrdtDocument(), peer = new StudioCrdtDocument(), random = sequence(seed), ids: string[] = [];
    try {
      for (let step = 0; step < 220; step += 1) {
        const document = random(4) === 0 ? peer : local, id = ids[random(Math.max(1, ids.length))], other = ids[random(Math.max(1, ids.length))] ?? null;
        const isStroke = id?.startsWith("ink"), page = `page-${random(2)}`, layer = ["page-root", "folder"][random(2)] ?? "page-root";
        const known = id !== undefined && (document.getStroke(id) ?? document.getSceneElement(id)) !== null;
        const action = known ? random(7) : 0;
        if (action <= 1) {
          const added = `${random(2) === 0 ? "ink" : "text"}-${seed}-${step}`;
          ids.push(added);
          if (added.startsWith("ink")) document.addStroke(stroke(added, page, layer)); else document.addSceneElement(text(added, page, layer), random(3) === 0 ? other : null);
        } else if (action === 2) document.moveElement(id, other === id ? null : other);
        else if (action === 3) { if (isStroke) document.patchStroke(id, { pageId: page, layerId: layer }); else document.patchSceneElement(id, { pageId: page, layerId: layer }); }
        else if (action === 4) { if (isStroke) document.deleteStroke(id); else document.deleteSceneElement(id); }
        else if (action === 5) { if (isStroke) document.patchStroke(id, { payload: { ...stroke(id).payload, opacity: 0.5 }, changedPayloadKeys: ["opacity"] }); else document.patchSceneElement(id, { set: { x: step } }); }
        else for (const [from, to] of [[peer, local], [local, peer]] as const) receive(from, to);
        for (const each of [local, peer]) expect(foundPlaces(each, ids)).toEqual(scannedPlaces(each));
      }
      expect(Object.keys(scannedPlaces(local)).length).toBeGreaterThan(20);
    } finally { local.destroy(); peer.destroy(); }
  });

  it("끝에 더하기만 하는 동안에는 하나를 찾을 때마다 배열을 다시 훑지 않는다", () => {
    const document = new StudioCrdtDocument(), { order } = asStudioCrdtDocumentHost(document);
    try {
      document.addStroke(stroke("ink-0"));
      const scan = vi.spyOn(order, "forEach");
      for (let index = 1; index < 60; index += 1) {
        document.addStroke(stroke(`ink-${index}`));
        expect(document.getStroke("ink-0")?.orderIndex).toBe(0);
        expect(document.getStroke(`ink-${index}`)?.orderIndex).toBe(index);
      }
      expect(scan).not.toHaveBeenCalled();
      document.moveElement("ink-0", null);
      expect(document.getStroke("ink-0")?.orderIndex).toBe(60);
      expect(scan).toHaveBeenCalledOnce();
    } finally { document.destroy(); }
  });

  it("거래가 끝나기 전에도 지금 놓인 자리를 준다", () => {
    const document = new StudioCrdtDocument(), host = asStudioCrdtDocumentHost(document);
    try {
      for (const id of ["ink-a", "ink-b", "ink-c"]) document.addStroke(stroke(id));
      expect(document.getStroke("ink-a")?.orderIndex).toBe(0);
      host.doc.transact(() => {
        document.moveElement("ink-a", null);
        expect(document.getStroke("ink-a")?.orderIndex).toBe(3);
        document.addSceneElement(text("text-d"));
        expect(document.getSceneElement("text-d")?.orderIndex).toBe(4);
        host.order.get(1).set("active", false);
        expect(document.getStroke("ink-b")?.orderIndex).toBe(Number.MAX_SAFE_INTEGER);
        host.order.get(1).set("active", true);
      });
      expect(foundPlaces(document, ["ink-a", "ink-b", "ink-c", "text-d"])).toEqual({ "ink-a": 3, "ink-b": 1, "ink-c": 2, "text-d": 4 });
    } finally { document.destroy(); }
  });

  it("변경을 알리는 동안 또 고쳐도, 그 변경을 알리기 전부터 지금 놓인 자리를 준다", () => {
    const document = new StudioCrdtDocument(), seen: (number | undefined)[] = [];
    try {
      for (const id of ["ink-a", "ink-b"]) document.addStroke(stroke(id));
      expect(document.getStroke("ink-a")?.orderIndex).toBe(0);
      const stop = document.subscribeChanges(() => {
        stop();
        document.moveElement("ink-a", null);
        seen.push(document.getStroke("ink-a")?.orderIndex);
      });
      document.addStroke(stroke("ink-c"));
      expect(seen).toEqual([3]);
      expect(foundPlaces(document, ["ink-a", "ink-b", "ink-c"])).toEqual(scannedPlaces(document));
    } finally { document.destroy(); }
  });

  it("배열에서 항목이 빠지거나 켜고 끄는 값만 바뀌어도 다시 찾는다", () => {
    const document = new StudioCrdtDocument(), { order } = asStudioCrdtDocumentHost(document);
    try {
      for (const id of ["ink-a", "ink-b", "ink-c"]) document.addStroke(stroke(id));
      expect(document.getStroke("ink-c")?.orderIndex).toBe(2);
      order.delete(0, 1);
      expect(foundPlaces(document, ["ink-b", "ink-c"])).toEqual({ "ink-b": 0, "ink-c": 1 });
      expect(document.getStroke("ink-a")?.orderIndex).toBe(Number.MAX_SAFE_INTEGER);
      order.get(1).set("active", false);
      expect(document.getStroke("ink-c")?.orderIndex).toBe(Number.MAX_SAFE_INTEGER);
      order.get(1).set("active", true);
      expect(document.getStroke("ink-c")?.orderIndex).toBe(1);
    } finally { document.destroy(); }
  });
});
