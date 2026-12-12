import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import type { Bg3dVerifiedStoredRecord } from "./studio-bg3d-model-library-loader";
import { recoverStudioBg3dRendererModels } from "./studio-bg3d-renderer-model-recovery";
import { readSessionModelSource } from "./studio-bg3d-session-model-storage";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

vi.mock("./studio-bg3d-session-model-storage", () => ({ readSessionModelSource: vi.fn() }));
beforeEach(() => { vi.mocked(readSessionModelSource).mockReset(); });

type Recovery = Parameters<typeof recoverStudioBg3dRendererModels>[0];

function fixture() {
  const actor = createStudioBg3dCacheTestRecord("local-actor");
  const room = createStudioBg3dCacheTestRecord("bundled-room", `sha256:${"b".repeat(64)}`);
  const attachment = (record: Bg3dVerifiedStoredRecord, source: StudioBg3dModelAttachment["source"]): StudioBg3dModelAttachment => ({
    id: `scene-${record.id}`, name: record.name, hash: record.contentHash, byteSize: record.byteSize,
    mime: record.mime, rights: record.rights, source,
  });
  const attachments = new Map([[actor.id, attachment(actor, "local-library")], [room.id, attachment(room, "bundled")]]);
  const storageIds = new Map([...attachments].map(([storageId, item]) => [item.id, storageId] as const));
  const live = { customModels: [{ modelId: actor.id }, { modelId: actor.id }] };
  const history = [{ customModels: [{ modelId: room.id }] }, live];
  const controller = new AbortController();
  const resolve = vi.fn<Recovery["resolve"]>(async hash => ({
    record: hash === actor.contentHash ? actor : room, deletionReceipt: null,
  }));
  const admit = vi.fn<Recovery["admit"]>().mockResolvedValue(undefined);
  const input = { live, history, attachments, storageIds, signal: controller.signal, isCurrent: () => true, resolve, admit };
  return { input, controller, actor, room };
}

describe("렌더러 교체 시 모델 원본 복원", () => {
  it("현재 배치와 실행 취소 이력의 중복 원본을 한 번씩만 원래 출처에서 읽는다", async () => {
    const { input, actor, room } = fixture();
    const before = new Map(input.attachments);
    await expect(recoverStudioBg3dRendererModels(input)).resolves.toBe("ready");
    expect(input.resolve.mock.calls).toEqual([
      [actor.contentHash, { signal: input.signal, source: "local-library" }],
      [room.contentHash, { signal: input.signal }],
    ]);
    expect(input.admit.mock.calls).toEqual([[actor, 0], [room, actor.byteSize]]);
    expect(input.attachments).toEqual(before);
    expect(input.storageIds).toEqual(new Map([[`scene-${actor.id}`, actor.id], [`scene-${room.id}`, room.id]]));
  });

  it("서로 다른 보관함 ID나 권리로 바뀐 원본은 캐시에 올리지 않고 기존 연결을 보존한다", async () => {
    const { input, actor } = fixture();
    const before = input.attachments.get(actor.id);
    for (const record of [
      { ...actor, id: "other-storage" },
      { ...actor, rights: { ...actor.rights, commercialUse: false } },
      { ...actor, byteSize: actor.byteSize + 1 },
      null,
    ]) {
      input.resolve.mockResolvedValueOnce({ record, deletionReceipt: null });
      await expect(recoverStudioBg3dRendererModels({ ...input, history: [] })).resolves.toBe("incomplete");
      expect(input.attachments.get(actor.id)).toBe(before);
    }
    expect(input.admit).not.toHaveBeenCalled();
    await expect(recoverStudioBg3dRendererModels({ ...input, history: [] })).resolves.toBe("ready");
    expect(input.admit).toHaveBeenCalledExactlyOnceWith(actor, 0);
  });

  it("같은 첨부 객체의 임시 원본을 우선하고 다른 ID·해시·권리는 별도 조회로 우회하지 않는다", async () => {
    const { input, actor } = fixture();
    const attachment = input.attachments.get(actor.id);
    const liveOnly = { ...input, history: [] };
    vi.mocked(readSessionModelSource).mockImplementation((key, id) =>
      key === attachment && id === actor.id ? actor : undefined);
    await expect(recoverStudioBg3dRendererModels(liveOnly)).resolves.toBe("ready");
    expect(input.admit).toHaveBeenCalledExactlyOnceWith(actor, 0);
    input.admit.mockClear();
    for (const record of [
      { ...actor, id: "other-storage" },
      { ...actor, rights: { ...actor.rights, attributionRequired: true } },
      { ...actor, contentHash: `sha256:${"c".repeat(64)}` as const },
    ]) {
      vi.mocked(readSessionModelSource).mockReturnValueOnce(record);
      await expect(recoverStudioBg3dRendererModels(liveOnly)).resolves.toBe("incomplete");
    }
    expect(input.resolve).not.toHaveBeenCalled();
    expect(input.admit).not.toHaveBeenCalled();
    expect(input.attachments.get(actor.id)).toBe(attachment);
  });

  it("현재 모델의 양방향 연결이 잘못됐거나 디코딩이 실패하면 갱신을 보류한다", async () => {
    const { input } = fixture();
    await expect(recoverStudioBg3dRendererModels({ ...input, history: [], storageIds: new Map() })).resolves.toBe("incomplete");
    expect(input.resolve).not.toHaveBeenCalled();
    input.admit.mockRejectedValueOnce(new Error("원본을 읽을 수 없습니다."));
    await expect(recoverStudioBg3dRendererModels(input)).resolves.toBe("incomplete");
    expect(input.admit.mock.calls[1]?.[1]).toBe(0);
  });

  it("이력에만 있는 모델의 실패는 현재 장면을 차단하지 않는다", async () => {
    const { input, actor } = fixture();
    input.resolve.mockResolvedValueOnce({ record: actor, deletionReceipt: null }).mockRejectedValueOnce(new Error("삭제된 모델"));
    await expect(recoverStudioBg3dRendererModels(input)).resolves.toBe("ready");
    expect(input.admit).toHaveBeenCalledExactlyOnceWith(actor, 0);
  });

  it("원본 검증 도중 이전 렌더러 요청이 취소되면 캐시를 갱신하지 않는다", async () => {
    const { input, controller } = fixture();
    const pending = recoverStudioBg3dRendererModels(input);
    controller.abort();
    await expect(pending).resolves.toBe("cancelled");
    expect(input.resolve).toHaveBeenCalledOnce();
    expect(input.admit).not.toHaveBeenCalled();
  });
});
