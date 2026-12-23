import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { studioWorkAssetSourceUri } from "@toonstudio/contracts/studio-work-asset-contract";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { El, ImageEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const WORK = "work-panel-image";
const PANEL: El = { id: "panel", type: "frame", x: 0, y: 0, width: 400, height: 300 };
/** 아직 작품 저장소에 올리지 않아 이 편집기에만 원본이 있는 그림. */
const LOCAL: ImageEl = { id: "art", type: "image", src: "data:image/png;base64,iVBORw0KGgo=", x: 20, y: 20, width: 80, height: 40, rotation: 0 };
const UPLOADED: ImageEl = { ...LOCAL, src: studioWorkAssetSourceUri({ elementType: "image", assetId: LOCAL.id }) };
const savedWith = (image: El) => expect.objectContaining({ pagesList: [expect.objectContaining({ elements: [PANEL, image] })] });
const pagesOf = (image: El): PageState[] => [{ id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [PANEL, image] }];

afterEach(async () => { await Promise.all(services.splice(0).map((instance) => instance.onModuleDestroy())); });

describe("컷에 담긴 이미지의 서버 왕복", () => {
  it.each([
    ["이 편집기에만 원본이 있는 이미지", LOCAL], ["보이기를 적은 이미지", { ...LOCAL, hidden: true }], ["작품 저장소에 올린 이미지", UPLOADED],
  ] satisfies [string, ImageEl][])("%s의 컷 연결을 걸고 푼다", async (_name, image) => {
    const local = new StudioCrdtDocument(), remote = new StudioCrdtDocument(), stored = new Y.Doc();
    const api = service(new MemoryStudioCrdtRepository()), linked = { ...image, frameClipId: PANEL.id };
    const exchange = async () => {
      await api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate() });
      const { update } = await api.syncBytes(WORK, remote.encodeStateVector());
      remote.applyUpdate(update); Y.applyUpdate(stored, update);
      const { pages } = reconcileStudioCrdtSceneGraphPages<El, PageState>(pagesOf(image), remote.getStrokes(), remote.getSceneElements(), remote.getPages(), remote.getLayerGroups());
      return { received: pages[0]?.elements[1], saved: materializeStudioAuthoringFromCrdt({ baseline: { version: 2, pagesList: pagesOf(image) }, doc: stored }) };
    };
    try {
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf(linked));
      expect(await exchange()).toEqual({ received: linked, saved: savedWith(linked) });
      publishStudioCrdtSceneGraphDiff(local, pagesOf(linked), pagesOf(image));
      expect(await exchange()).toEqual({ received: image, saved: savedWith(image) });
    } finally {
      for (const doc of [local, remote, stored]) doc.destroy();
    }
  });

  it.each([["빈 이름", ""], ["제어 문자", "panel\u0007"], ["너무 긴 이름", "a".repeat(161)], ["글자가 아닌 값", 3]])("컷의 ID가 %s이면 서버가 거절한다", (_name, frameClipId) => {
    const local = new StudioCrdtDocument(), server = new Y.Doc();
    try {
      publishStudioCrdtSceneGraphDiff(local, [], pagesOf({ ...LOCAL, frameClipId: PANEL.id }));
      Y.applyUpdate(server, local.encodeStateAsUpdate());
      expect(hasValidStudioCrdtRootSchema(server)).toBe(true);
      server.getMap(`scene-element:${LOCAL.id}`).set("prop:frameClipId", frameClipId);
      expect(hasValidStudioCrdtRootSchema(server)).toBe(false);
    } finally {
      server.destroy(); local.destroy();
    }
  });
});
