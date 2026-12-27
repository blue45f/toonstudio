import { STUDIO_COMPOSITE_FOLDER_CAPABILITY } from "@toonstudio/contracts/studio-composite-folder";
import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { assertStudioAuthoringReader } from "../../../../../../apps/api/src/modules/creator/studio-authoring-reader";
import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { applyStudioCrdtBg3dReaderUpdate, studioCrdtBg3dReaderMetadata } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-bg3d-reader-fence";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { STUDIO_CRDT_READER_CAPABILITIES } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-reader-capability";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";
import { validateStudioCrdtLayerGroupPayload } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-schema";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { LayerGroup } from "../../../../../../apps/web/src/domains/creator/layer/layers";
import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";

const WORK = "work-composite-folder";
const FOLDERS: NonNullable<LayerGroup["compositePath"]> = [{ id: "outer", opacity: 0.5 }, { id: "inner", blendMode: "multiply", clipBelow: true }];
const OLD_READERS = STUDIO_CRDT_READER_CAPABILITIES.filter((reader) => reader !== STUDIO_COMPOSITE_FOLDER_CAPABILITY);
const required = { requiredReaderCapabilities: [STUDIO_COMPOSITE_FOLDER_CAPABILITY] };
const pagesWith = (group: Partial<LayerGroup> = {}): PageState[] =>
  [{ id: "page-1", elements: [], groups: [{ id: "cast", name: "인물", ...group }], bg: "#ffffff", bgGrad: null, canvasH: 1080 }];

afterEach(async () => { await Promise.all(services.splice(0).map((instance) => instance.onModuleDestroy())); });

describe("합성 폴더의 서버 왕복", () => {
  it("폴더 목록이 적힌 뒤에는 읽을 수 있는 편집기와만 주고받고, 지운 뒤에도 그 조건을 지킨다", async () => {
    const local = new StudioCrdtDocument(), remote = new StudioCrdtDocument(), stored = new Y.Doc();
    const api = service(new MemoryStudioCrdtRepository());
    const write = (readerCapabilities?: readonly string[]) =>
      api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate(), readerCapabilities });
    const receive = async () => {
      const sync = await api.syncBytes(WORK, remote.encodeStateVector(), STUDIO_CRDT_READER_CAPABILITIES);
      Y.applyUpdate(stored, sync.update);
      const apply = vi.fn(() => remote.applyUpdate(sync.update));
      if (sync.requiredReaderCapabilities) {
        expect(sync).toMatchObject(required);
        expect(() => applyStudioCrdtBg3dReaderUpdate(remote, sync.update, {}, WORK, true, { isActive: () => true, apply })).toThrow("최신 편집기");
        expect(apply).not.toHaveBeenCalled();
      }
      await applyStudioCrdtBg3dReaderUpdate(remote, sync.update, sync, WORK, true, { isActive: () => true, apply });
      return reconcileStudioCrdtSceneGraphPages<PageState["elements"][number], PageState>([], [], [], remote.getPages(), remote.getLayerGroups()).pages[0]?.groups;
    };
    const saved = () => materializeStudioAuthoringFromCrdt({ baseline: { version: 2, pagesList: pagesWith() }, doc: stored });
    try {
      const plain = pagesWith(), folded = pagesWith({ compositePath: FOLDERS });
      publishStudioCrdtSceneGraphDiff(local, [], plain);
      await write();
      expect((await api.syncBytes(WORK)).requiredReaderCapabilities).toBeUndefined();
      expect(await receive()).toEqual(plain[0]?.groups);

      publishStudioCrdtSceneGraphDiff(local, plain, folded);
      expect(studioCrdtBg3dReaderMetadata(local)).toMatchObject(required);
      await expect(write(OLD_READERS)).rejects.toMatchObject(required);
      await write(STUDIO_CRDT_READER_CAPABILITIES);
      await expect(api.syncBytes(WORK, null, OLD_READERS)).rejects.toMatchObject(required);
      expect(await receive()).toEqual(folded[0]?.groups);
      expect(saved()).toMatchObject({ pagesList: [{ groups: [{ id: "cast", compositePath: FOLDERS }] }] });

      publishStudioCrdtSceneGraphDiff(local, folded, plain);
      await write(STUDIO_CRDT_READER_CAPABILITIES);
      await expect(api.syncBytes(WORK, null, OLD_READERS)).rejects.toMatchObject(required);
      expect(await receive()).toEqual(plain[0]?.groups);
      expect(saved()).toMatchObject({ pagesList: [{ groups: [{ id: "cast", name: "인물" }] }] });
      expect(JSON.stringify(saved())).not.toContain("compositePath");
    } finally {
      stored.destroy();
      remote.destroy();
      local.destroy();
    }
  });

  it("문서를 통째로 저장할 때도 폴더를 모르는 편집기의 덮어쓰기를 거절한다", () => {
    expect(() => assertStudioAuthoringReader({ pagesList: pagesWith() }, [])).not.toThrow();
    expect(() => assertStudioAuthoringReader({ pagesList: pagesWith({ compositePath: FOLDERS }) }, OLD_READERS)).toThrow("최신 버전");
    expect(() => assertStudioAuthoringReader({ pagesList: pagesWith({ compositePath: FOLDERS }) }, STUDIO_CRDT_READER_CAPABILITIES)).not.toThrow();
  });

  it.each([
    ["빈 목록", []], ["목록이 아닌 값", { id: "outer" }], ["1보다 큰 불투명도", [{ id: "outer", opacity: 1.5 }]],
    ["모르는 칸", [{ id: "outer", name: "바깥" }]], ["되풀이한 폴더", [{ id: "outer" }, { id: "outer" }]],
  ])("%s은(는) 웹과 서버가 함께 거절하고, 바른 값으로 덮어도 숨길 수 없다", (_name, compositePath) => {
    const local = new StudioCrdtDocument(), server = new Y.Doc();
    try {
      publishStudioCrdtSceneGraphDiff(local, [], pagesWith({ compositePath: FOLDERS }));
      const payload = local.getLayerGroup("page-1", "cast")?.payload;
      expect(payload?.props.compositePath).toEqual(FOLDERS);
      expect(() => validateStudioCrdtLayerGroupPayload({ version: 1, props: { name: "인물", compositePath } })).toThrow("합성 폴더");
      Y.applyUpdate(server, local.encodeStateAsUpdate());
      expect(hasValidStudioCrdtRootSchema(server)).toBe(true);
      const name = [...server.share.keys()].find((key) => key.startsWith("layer-group:"));
      server.getMap(name).set("base:compositePath", compositePath);
      expect(hasValidStudioCrdtRootSchema(server)).toBe(false);
    } finally {
      server.destroy();
      local.destroy();
    }
  });
});
