import { afterEach, describe, expect, it } from "vitest";

import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { STUDIO_CRDT_READER_CAPABILITIES } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-reader-capability";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../../../../../../apps/web/src/domains/creator/studio-blend-preview";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";

const WORK = "work-layer-blend-modes";

afterEach(async () => { await Promise.all(services.splice(0).map((instance) => instance.onModuleDestroy())); });

describe("혼합 모드 목록의 서버 왕복", () => {
  it("요소와 합성 폴더에 건 모드가 모두 그대로 돌아온다", async () => {
    const modes = STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => id);
    const pagesOf = (count: number): PageState[] => [{
      id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080,
      elements: modes.slice(0, count).flatMap((blendMode): PageState["elements"] => [
        { id: `text-${blendMode}`, type: "text", text: "글", x: 0, y: 0, width: 40, fontSize: 12, fill: "#000000", rotation: 0, blendMode },
        { id: `rect-${blendMode}`, type: "draw", kind: "rect", points: [0, 0, 8, 8], stroke: "#000000", strokeWidth: 1, blendMode, groupId: `folder-${blendMode}` },
      ]),
      groups: modes.slice(0, count).map((blendMode) => ({ id: `folder-${blendMode}`, name: blendMode, compositePath: [{ id: "folder", blendMode }] })),
    }];
    const local = new StudioCrdtDocument(), remote = new StudioCrdtDocument();
    const api = service(new MemoryStudioCrdtRepository());
    try {
      // 한 번에 주고받을 수 있는 크기가 정해져 있어 모드 하나씩 보내고 받는다.
      for (const count of modes.keys()) {
        const sent = local.encodeStateVector();
        publishStudioCrdtSceneGraphDiff(local, count === 0 ? [] : pagesOf(count), pagesOf(count + 1));
        await api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate(sent), readerCapabilities: STUDIO_CRDT_READER_CAPABILITIES });
        remote.applyUpdate((await api.syncBytes(WORK, remote.encodeStateVector(), STUDIO_CRDT_READER_CAPABILITIES)).update);
      }
      const [page] = reconcileStudioCrdtSceneGraphPages<PageState["elements"][number], PageState>(
        [], remote.getStrokes(), remote.getSceneElements(), remote.getPages(), remote.getLayerGroups(),
      ).pages;
      const [expected] = pagesOf(modes.length);
      expect(page?.elements.map(({ id, blendMode }) => [id, blendMode])).toEqual(expected?.elements.map(({ id, blendMode }) => [id, blendMode]));
      expect(page?.groups).toEqual(expected?.groups);
    } finally {
      remote.destroy();
      local.destroy();
    }
  });
});
