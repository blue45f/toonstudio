import { STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY } from "@toonstudio/contracts/studio-authoring-reader";
import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { assertStudioAuthoringReader } from "../../../../../../apps/api/src/modules/creator/studio-authoring-reader";
import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { applyStudioCrdtBg3dReaderUpdate, studioCrdtBg3dReaderMetadata } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-bg3d-reader-fence";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { STUDIO_CRDT_READER_CAPABILITIES } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-reader-capability";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { DrawEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const WORK = "work-fill-rule";
const READER = STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY;
const required = { requiredReaderCapabilities: [READER] };
const OLD_READERS = STUDIO_CRDT_READER_CAPABILITIES.filter(reader => reader !== READER);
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
      await api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate(), readerCapabilities: STUDIO_CRDT_READER_CAPABILITIES });
      const { update } = await api.syncBytes(WORK, Y.encodeStateVector(stored), STUDIO_CRDT_READER_CAPABILITIES);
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

  it("저장본과 공유 획의 evenodd를 구 reader에게 주지 않고 일반 획은 호환한다", async () => {
    const local = new StudioCrdtDocument(), remote = new StudioCrdtDocument();
    const api = service(new MemoryStudioCrdtRepository());
    const write = (readerCapabilities: readonly string[]) => api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate(), readerCapabilities });
    const raw = (element: DrawEl) => ({ version: 2, pagesList: pagesOf(element) });
    try {
      expect(() => assertStudioAuthoringReader(raw(FILLED), OLD_READERS)).not.toThrow();
      expect(() => assertStudioAuthoringReader(raw({ ...FILLED, fillRule: "nonzero" }), OLD_READERS)).not.toThrow();
      expect(() => assertStudioAuthoringReader(raw(EMPTIED), OLD_READERS)).toThrow("최신 버전");
      expect(() => assertStudioAuthoringReader(raw(EMPTIED), STUDIO_CRDT_READER_CAPABILITIES)).not.toThrow();
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf(FILLED));
      await write(OLD_READERS);
      expect((await api.syncBytes(WORK, null, OLD_READERS)).requiredReaderCapabilities).toBeUndefined();
      publishStudioCrdtSceneGraphDiff(local, pagesOf(FILLED), pagesOf(EMPTIED));
      expect(studioCrdtBg3dReaderMetadata(local)).toMatchObject(required);
      await expect(write(OLD_READERS)).rejects.toMatchObject(required);
      await write(STUDIO_CRDT_READER_CAPABILITIES);
      await expect(api.syncBytes(WORK, null, OLD_READERS)).rejects.toMatchObject(required);
      const sync = await api.syncBytes(WORK, null, STUDIO_CRDT_READER_CAPABILITIES);
      expect(sync).toMatchObject(required);
      const application = { isActive: () => true, apply: () => remote.applyUpdate(sync.update) };
      expect(() => applyStudioCrdtBg3dReaderUpdate(remote, sync.update, {}, WORK, true, application)).toThrow("최신 편집기");
      await applyStudioCrdtBg3dReaderUpdate(remote, sync.update, sync, WORK, true, application);
      expect(remote.getStrokes()[0]?.payload.fillRule).toBe("evenodd");
    } finally { local.destroy(); remote.destroy(); }
  });

  it("글자가 아니거나 정해진 채움 규칙이 아닌 값은 서버가 거절한다", () => {
    const local = new StudioCrdtDocument(), server = new Y.Doc();
    try {
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf(EMPTIED));
      Y.applyUpdate(server, local.encodeStateAsUpdate());
      expect(hasValidStudioCrdtRootSchema(server)).toBe(true);
      const record = server.getMap<Y.Map<unknown>>("strokes").get(EMPTIED.id)!;
      expect(record.get("fillRule")).toBe("evenodd");
      for (const value of [1, "", "bogus", "nonzero", "e".repeat(513)]) {
        record.set("fillRule", value);
        expect(hasValidStudioCrdtRootSchema(server)).toBe(false);
      }
    } finally {
      server.destroy(); local.destroy();
    }
  });
});
