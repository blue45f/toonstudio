import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { DrawEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const WORK = "work-fill-rule";
/** 올가미로 칠한 면처럼 안을 채운 자유선. */
const FILLED: DrawEl = {
  id: "cross", type: "draw", kind: "freehand", mode: "pen",
  points: [0, 0, 20, 20, 0, 20, 20, 0], stroke: "#222222", strokeWidth: 2, fill: "#3366cc",
};
const EMPTIED: DrawEl = { ...FILLED, fillRule: "evenodd" };
const pagesOf = (element: DrawEl): PageState[] => [{ id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [element] }];

afterEach(async () => { await Promise.all(services.splice(0).map((instance) => instance.onModuleDestroy())); });

describe("«겹친 면 비우기»의 서버 왕복", () => {
  it("켜고 끈 값이 서버를 지나 저장본까지 간다", async () => {
    const local = new StudioCrdtDocument(), stored = new Y.Doc();
    const api = service(new MemoryStudioCrdtRepository());
    const savedElement = async () => {
      await api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate() });
      const { update } = await api.syncBytes(WORK, Y.encodeStateVector(stored));
      Y.applyUpdate(stored, update);
      const saved = materializeStudioAuthoringFromCrdt({ baseline: { version: 2, pagesList: pagesOf(FILLED) }, doc: stored }) as { pagesList: PageState[] };
      return saved.pagesList[0]?.elements[0];
    };
    try {
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf(EMPTIED));
      expect(await savedElement()).toMatchObject({ id: "cross", fill: "#3366cc", fillRule: "evenodd" });
      publishStudioCrdtSceneGraphDiff(local, pagesOf(EMPTIED), pagesOf(FILLED));
      expect(await savedElement()).toMatchObject({ id: "cross", fill: "#3366cc", fillRule: undefined });
    } finally {
      local.destroy(); stored.destroy();
    }
  });

  it("글자가 아니거나 너무 긴 값은 서버가 거절한다", () => {
    const local = new StudioCrdtDocument(), server = new Y.Doc();
    try {
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf(EMPTIED));
      Y.applyUpdate(server, local.encodeStateAsUpdate());
      expect(hasValidStudioCrdtRootSchema(server)).toBe(true);
      const record = server.getMap<Y.Map<unknown>>("strokes").get(EMPTIED.id)!;
      expect(record.get("fillRule")).toBe("evenodd");
      for (const value of [1, "", "e".repeat(513)]) {
        record.set("fillRule", value);
        expect(hasValidStudioCrdtRootSchema(server)).toBe(false);
      }
    } finally {
      server.destroy(); local.destroy();
    }
  });
});
