import { afterEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../workspace/local-database-commit-outcome";
import { createInitialWorkbenchState, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { deviceCompareAndSet, layeredTestAssets, layeredTestDatabase, layeredTestFiles } from "./__tests__/layered-stage-storage-fixture";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, workbenchStorageKey } from "./layered-stage-storage-and-psd";

afterEach(() => vi.restoreAllMocks());

function document(red = 17): WorkbenchDocumentState {
  const source = createInitialWorkbenchState(1, 1);
  return { ...source, title: "원문 · pixels", activeLayerId: source.layers[0]!.id, layers: source.layers.slice(0, 1).map((layer) => {
    if (layer.kind !== "raster") throw new Error("raster fixture required");
    const backing = Uint8Array.from([200, red, 2, 3, 255, 201]);
    return { ...layer, rgba: backing.subarray(1, 5), name: "원래 선화" };
  }) };
}
const key = () => workbenchStorageKey("actor-a");
const owner = () => `${LAYERED_WORKBENCH_NAMESPACE}:${key()}`;
const readRaw = () => layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, key());

describe("실제 SQLite CAS와 OPFS 바이트 저장 경계", () => {
  it("호출 시점 RGBA typed array의 offset·픽셀·메타데이터를 보존하고 SQLite에는 참조만 기록한다", async () => {
    const source = document();
    const pending = saveWorkbenchToLocalDb(source, "actor-a");
    const raster = source.layers[0];
    if (raster?.kind !== "raster") throw new Error("raster fixture required");
    raster.rgba.fill(222);
    const receipt = await pending;
    const restored = await loadWorkbenchFromLocalDb("actor-a");
    const restoredLayer = restored?.layers[0];
    expect(restoredLayer).toMatchObject({ kind: "raster", name: "원래 선화" });
    if (restoredLayer?.kind !== "raster") throw new Error("restored raster required");
    expect(restoredLayer.rgba).toBeInstanceOf(Uint8Array);
    expect([...restoredLayer.rgba]).toEqual([17, 2, 3, 255]);
    expect(restored).toMatchObject({ title: source.title, storageRevision: receipt.storageRevision });
    const raw = await readRaw();
    expect(raw).toContain('"rgbaRef"');
    expect(raw).not.toContain('"rgbaBuffer"');
    expect(raw).not.toContain('"rgba":');
    expect((await layeredTestAssets().ownerRefs(owner()))).toHaveLength(1);
  });

  it("계정·문서 범위를 나누며 변경된 manifest의 범위 위조를 거절한다", async () => {
    await saveWorkbenchToLocalDb(document(), "actor-a");
    expect(await loadWorkbenchFromLocalDb("actor-b")).toBeNull();
    expect(await loadWorkbenchFromLocalDb("actor-a", "another-doc")).toBeNull();
    const original = await readRaw();
    if (!original) throw new Error("manifest required");
    const corrupt = JSON.stringify({ ...JSON.parse(original), actorId: "actor-b" });
    await layeredTestDatabase().kvSet(LAYERED_WORKBENCH_NAMESPACE, key(), corrupt);
    await expect(loadWorkbenchFromLocalDb("actor-a")).rejects.toThrow(/범위/u);
    expect(await readRaw()).toBe(corrupt);
  });

  it("OPFS의 같은 길이 픽셀 손상도 실제 SHA 검증에서 거절한다", async () => {
    await saveWorkbenchToLocalDb(document(), "actor-a");
    const paths = await layeredTestFiles().list("blobs/");
    expect(paths).toHaveLength(1);
    await layeredTestFiles().write(paths[0]!, Uint8Array.from([99, 2, 3, 255]));
    await expect(loadWorkbenchFromLocalDb("actor-a")).rejects.toThrow();
  });

  it("OPFS 쓰기 실패 때 이전 manifest와 픽셀 참조를 보존한다", async () => {
    const receipt = await saveWorkbenchToLocalDb(document(), "actor-a");
    const raw = await readRaw();
    const refs = await layeredTestAssets().ownerRefs(owner());
    vi.spyOn(layeredTestAssets(), "put").mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    await expect(saveWorkbenchToLocalDb(document(23), "actor-a", receipt.storageRevision)).rejects.toThrow("full");
    expect(await readRaw()).toBe(raw);
    expect(await layeredTestAssets().ownerRefs(owner())).toEqual(refs);
    expect(layeredTestFiles().counts.remove).toBe(0);
  });

  it("CAS 거절 때 새·이전 픽셀 참조를 보존하고 기존 원고를 덮어쓰지 않는다", async () => {
    const receipt = await saveWorkbenchToLocalDb(document(), "actor-a");
    const raw = await readRaw();
    const oldRefs = await layeredTestAssets().ownerRefs(owner());
    deviceCompareAndSet.mockResolvedValueOnce(false);
    await expect(saveWorkbenchToLocalDb(document(23), "actor-a", receipt.storageRevision)).rejects.toThrow(/다른 탭/u);
    expect(await readRaw()).toBe(raw);
    const refs = await layeredTestAssets().ownerRefs(owner());
    expect(refs).toHaveLength(2);
    expect(refs).toEqual(expect.arrayContaining(oldRefs));
    expect(layeredTestFiles().counts.remove).toBe(0);
  });

  it.each([false, true])("Worker ACK가 유실되면 commit=%s 모두 기존·신규 참조를 남긴다", async (committed) => {
    const receipt = await saveWorkbenchToLocalDb(document(), "actor-a");
    const oldRaw = await readRaw();
    const oldRefs = await layeredTestAssets().ownerRefs(owner());
    deviceCompareAndSet.mockImplementationOnce(async (...args) => {
      if (committed) await layeredTestDatabase().kvCompareAndSet(...args);
      throw new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new Error("lost response"));
    });
    await expect(saveWorkbenchToLocalDb(document(23), "actor-a", receipt.storageRevision))
      .rejects.toBeInstanceOf(StudioLocalDatabaseCommitOutcomeUnknownError);
    const refs = await layeredTestAssets().ownerRefs(owner());
    expect(refs).toHaveLength(2);
    expect(refs).toEqual(expect.arrayContaining(oldRefs));
    const restored = await loadWorkbenchFromLocalDb("actor-a");
    const layer = restored?.layers[0];
    expect(layer?.kind === "raster" ? layer.rgba[0] : null).toBe(committed ? 23 : 17);
    expect((await readRaw()) === oldRaw).toBe(!committed);
    expect(layeredTestFiles().counts.remove).toBe(0);
  });

  it("ACK 뒤 안전한 여분 참조를 줄이지 못해도 확정된 저장을 실패로 바꾸지 않는다", async () => {
    const receipt = await saveWorkbenchToLocalDb(document(), "actor-a");
    const assets = layeredTestAssets();
    const setOwnerRefs = assets.setOwnerRefs.bind(assets);
    vi.spyOn(assets, "setOwnerRefs").mockImplementationOnce(setOwnerRefs)
      .mockRejectedValueOnce(new Error("cleanup failed"));
    await expect(saveWorkbenchToLocalDb(document(23), "actor-a", receipt.storageRevision)).resolves.toHaveProperty("storageRevision");
    expect(await assets.ownerRefs(owner())).toHaveLength(2);
    const layer = (await loadWorkbenchFromLocalDb("actor-a"))?.layers[0];
    expect(layer?.kind === "raster" ? layer.rgba[0] : null).toBe(23);
  });

  it("정상 ACK 뒤에는 현재 원고의 참조 목록을 유지한다", async () => {
    const receipt = await saveWorkbenchToLocalDb(document(), "actor-a");
    const old = await layeredTestAssets().ownerRefs(owner());
    await saveWorkbenchToLocalDb(document(23), "actor-a", receipt.storageRevision);
    const next = await layeredTestAssets().ownerRefs(owner());
    expect(next).toHaveLength(1);
    expect(next).not.toEqual(old);
    expect(layeredTestFiles().counts.remove).toBe(0);
  });

  it("픽셀 저장 중 A→B→A 인증 세대 변경은 canonical manifest 기록을 막는다", async () => {
    const assets = layeredTestAssets();
    const put = assets.put.bind(assets);
    vi.spyOn(assets, "put").mockImplementationOnce(async (...args) => {
      const result = await put(...args);
      useApp.setState({ userId: "actor-b", authGeneration: 1 });
      useApp.setState({ userId: null, authGeneration: 2 });
      return result;
    });
    await expect(saveWorkbenchToLocalDb(document(), "actor-a")).rejects.toThrow(/인증/u);
    expect(await readRaw()).toBeNull();
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });
});
