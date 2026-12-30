// @vitest-environment node
import { Mesh } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { disposeSharedStudioBg3dValidationWorker } from "./studio-bg3d-glb-validation-worker-client";
import { StudioBg3dValidationWorkerTestFixture } from "./studio-bg3d-glb-validation-worker.test-fixture";
import { isStageArtworkGripId, readStageArtworkGrip } from "./studio-stage-artwork-grip";
import { createStageArtworkGripFixture } from "./studio-stage-artwork-grip.test-fixture";
import { isStageHandProp } from "./studio-stage-grip-shapes";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import { createStageModelResolver, stageCatalogEntryForHash } from "./studio-stage-model-identity";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import {
  bindStagePropToCharacterSocket, buildUnifiedSceneGraphTree, gripStageHandProp, isStageGripNode,
} from "./studio-unified-scene-graph-controller";

let dispose: (() => void) | undefined;
beforeEach(() => { vi.stubGlobal("Worker", StudioBg3dValidationWorkerTestFixture); });
afterEach(() => {
  dispose?.();
  dispose = undefined;
  disposeSharedStudioBg3dValidationWorker();
  vi.unstubAllGlobals();
});

async function scene(depthScale = 0.09) {
  const original = await createStageArtworkGripFixture(depthScale);
  dispose = original.dispose;
  const { host, record, model: prop } = original;
  const actors = [webtoonStageModel("hajun", "desktop"), webtoonStageModel("miryeo", "desktop")] as const;
  const actor = createBgCustomModelInstance(actors[0].id, 0);
  const guest = createBgCustomModelInstance(actors[1].id, 1);
  const modelLibrary = actors.map(entry => ({ id: entry.id, contentHash: "sha256:" + entry.sha256 }));
  for (const entry of actors) host.genericModelClassifications.set(entry.id, "character");
  const commitStageHandProp = vi.fn<(request: StageHandPropRequest) => boolean>(() => true);
  return {
    ...original, actor, guest, prop, assetId: "artwork:" + record.contentHash,
    host: { ...host, modelLibrary, customModels: [actor, guest, prop], selectedCustomModel: actor,
      selectedIdsRef: { current: new Set([actor.id]) }, commitStageHandProp, updateCustomModelTransform: vi.fn() },
  };
}

describe("현재 컷 원화 소품의 손 연결", () => {
  it("식별자 전체와 원본 해시를 대조한다. 원화 ID만으로 카탈로그를 통과할 수 없다", () => {
    const hash = "sha256:" + "a".repeat(64), id = "artwork:" + hash;
    expect(isStageArtworkGripId(id)).toBe(true);
    expect(isStageArtworkGripId(id, hash)).toBe(true);
    expect(isStageArtworkGripId(id, null)).toBe(false);
    expect(isStageGripNode({ propAssetId: id })).toBe(false);
    expect(isStageGripNode({ propAssetId: id, contentHash: "sha256:" + "b".repeat(64) })).toBe(false);
    for (const invalid of [undefined, hash, id.slice(1), id.slice(0, -1), id.toUpperCase(), id + "0", " " + id]) {
      expect(isStageArtworkGripId(invalid)).toBe(false);
    }
    expect(isStageHandProp(id)).toBe(false);
  });

  it.each([[0.09, "phone"], [0.55, "cup"]] as const)("원화 깊이 %s의 %s 단면만 재사용하고 연결은 매번 대조한다", async (depth, kind) => {
    const { host, prop, assetId, record, entry, attachment } = await scene(depth);
    prop.name = "meshy-prop-handheld-smartphone";
    const read = () => readStageArtworkGrip(host, prop);
    const first = read();
    expect(first).toMatchObject({ id: assetId, hash: record.contentHash, normalizationScale: entry.normalizationScale, geometry: { kind } });
    expect(read()?.geometry).toBe(first?.geometry);
    expect(stageCatalogEntryForHash(record.contentHash)).toBeUndefined();
    expect(createStageModelResolver(host)(prop)).toMatchObject({
      kind: "prop", locked: false, contentHash: record.contentHash, propAssetId: assetId, registeredProp: false,
    });
    host.storageModelIdByAttachmentIdRef.current.delete(attachment.id);
    expect(read()).toBeNull();
    expect(createStageModelResolver(host)(prop).propAssetId).toBeUndefined();
    host.storageModelIdByAttachmentIdRef.current.set(attachment.id, record.id);
    expect(read()?.geometry).toBe(first?.geometry);
    const mesh = entry.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error("원화 메시가 없습니다.");
    const { start, count } = mesh.geometry.drawRange;
    mesh.geometry.setDrawRange(0, 3);
    expect(read()).toBeNull();
    mesh.geometry.setDrawRange(start, count);
    expect(read()?.geometry.kind).toBe(kind);
    host.attachmentByStorageModelIdRef.current.set(record.id, {
      ...attachment, rights: { ...attachment.rights, commercialUse: !attachment.rights.commercialUse },
    });
    expect(read()).toBeNull();
  });

  it("같은 원본의 두 소품 중 선택한 개체만 쥐고 건네거나 놓는다. 일반 소켓에는 붙이지 않는다", async () => {
    const { host, actor, guest, prop, record, assetId } = await scene();
    const duplicate = createBgCustomModelInstance(prop.modelId, 2, prop.scale);
    host.customModels.push(duplicate);
    const size = [...prop.scale];
    expect(gripStageHandProp(host, actor.id, prop.id, assetId, "left")).toBe(true);
    expect(host.commitStageHandProp).toHaveBeenCalledWith({
      actorId: actor.id, actorModelId: actor.modelId, propId: prop.id, propModelId: record.id, assetId, hand: "left",
    });
    expect(bindStagePropToCharacterSocket(host, assetId, actor.id, "rightHand", duplicate.id).ok).toBe(false);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    prop.parentId = actor.id;
    prop.handGrip = { side: "left", before: [] };
    const tree = buildUnifiedSceneGraphTree(host);
    expect(tree.nodes[prop.id]).toMatchObject({
      parentId: actor.id, propAssetId: assetId, contentHash: record.contentHash, gripSide: "left", locked: false,
    });
    expect(tree.nodes[actor.id]?.childIds).toEqual([prop.id]);
    expect(tree.nodes[duplicate.id]?.gripSide).toBeUndefined();
    const pass = {
      actorId: guest.id, actorModelId: guest.modelId, hand: "right" as const,
      senderHash: "sha256:" + webtoonStageModel("hajun", "desktop").sha256,
      contentHash: "sha256:" + webtoonStageModel("miryeo", "desktop").sha256,
    };
    expect(gripStageHandProp(host, actor.id, prop.id, assetId, "left", false, pass)).toBe(true);
    expect(host.commitStageHandProp).toHaveBeenLastCalledWith(expect.objectContaining({ propId: prop.id, passTo: pass }));
    expect(gripStageHandProp(host, actor.id, prop.id, assetId, "right", true)).toBe(false);
    expect(gripStageHandProp(host, actor.id, prop.id, assetId, "left", true)).toBe(true);
    expect(host.commitStageHandProp).toHaveBeenLastCalledWith(expect.objectContaining({ propId: prop.id, release: true }));
    expect(prop.scale).toEqual(size);
    prop.locked = true;
    expect(gripStageHandProp(host, actor.id, prop.id, assetId, "left", true)).toBe(false);
    prop.locked = false;
    host.storageModelIdByAttachmentIdRef.current.clear();
    expect(buildUnifiedSceneGraphTree(host).nodes[prop.id]?.locked).toBe(true);
    expect(gripStageHandProp(host, actor.id, prop.id, assetId, "left", true)).toBe(false);
    expect(host.commitStageHandProp).toHaveBeenCalledTimes(3);
  });
});
