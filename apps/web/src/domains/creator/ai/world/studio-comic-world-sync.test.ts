import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioComicWorldSyncSession } from "./studio-comic-world-sync";
import { emptyStudioComicWorldLocalSnapshot, type StudioComicWorldLocalSnapshot } from "./studio-comic-world-store";
import { StudioComicWorldSyncError, type StudioComicWorldTransport } from "./studio-comic-world-transport";
import { worldDeferred, worldDocument, worldMemoryStore, worldPlace, worldServer } from "./studio-comic-world-test-support";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("세계관 계정 동기화", () => {
  it("계정 복원은 기기 guest 자료를 자동으로 읽거나 업로드하지 않는다", async () => {
    const { store } = worldMemoryStore([{ ...emptyStudioComicWorldLocalSnapshot(null), document: worldDocument }]);
    const read = vi.spyOn(store, "read"); const save = vi.fn<StudioComicWorldTransport["save"]>();
    const session = new StudioComicWorldSyncSession({ ownerId: "actor-a", store, transport: { get: async () => worldServer(), save }, isCurrent: () => true, onChange: () => {} });
    await session.initialize();
    expect(read).toHaveBeenCalledExactlyOnceWith("actor-a");
    expect(session.getState().document.places).toHaveLength(0); expect(save).not.toHaveBeenCalled(); session.dispose();
  });

  it("A→B→A와 같은 계정 재로그인 뒤 늦은 GET을 새 세션에 반영하지 않는다", async () => {
    const pending = worldDeferred<ReturnType<typeof worldServer>>();
    const { store } = worldMemoryStore(); let current = true; const changed = vi.fn();
    const session = new StudioComicWorldSyncSession({ ownerId: "actor-a", store, transport: { get: () => pending.promise, save: vi.fn() }, isCurrent: () => current, onChange: changed });
    const initialization = session.initialize();
    await vi.waitFor(() => expect(session.getState().ready).toBe(true));
    const last = changed.mock.calls.length; current = false;
    pending.resolve(worldServer(worldDocument, 4)); await initialization;
    expect(changed).toHaveBeenCalledTimes(last); expect(session.getState().document.places).toHaveLength(0); session.dispose();
  });

  it("이미 수락한 기기 편집은 패널을 닫아도 저장하고 인증이 바뀌면 차단한다", async () => {
    const { store, documents } = worldMemoryStore();
    const session = new StudioComicWorldSyncSession({ ownerId: null, store, transport: null, isCurrent: () => true, onChange: () => {} });
    await session.initialize();
    const saving = session.saveDocument(worldDocument, 0); session.dispose(); await saving;
    expect(documents.get(null)?.document).toEqual(worldDocument);
    let current = true;
    const other = new StudioComicWorldSyncSession({ ownerId: "actor-a", store, transport: null, isCurrent: () => current, onChange: () => {} });
    await other.initialize(); const rejected = other.saveDocument(worldDocument, 0); current = false;
    await expect(rejected).rejects.toThrow("계정"); expect(documents.has("actor-a")).toBe(false); other.dispose();
  });

  it("요청 중 고친 장소 본문을 보존하면서 서버의 새 instanceId를 반영한다", async () => {
    const { store } = worldMemoryStore(); const gate = worldDeferred<ReturnType<typeof worldServer>>();
    const save = vi.fn<StudioComicWorldTransport["save"]>(() => gate.promise);
    const session = new StudioComicWorldSyncSession({ ownerId: "actor-a", store, transport: { get: async () => worldServer(), save }, isCurrent: () => true, onChange: () => {} });
    await session.initialize(); await session.saveDocument(worldDocument, session.getState().localRevision);
    const sync = session.sync(); await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    await session.saveDocument({ ...worldDocument, places: [{ ...worldPlace, description: "늦게 고친 항구" }] }, session.getState().localRevision);
    gate.resolve(worldServer({ ...worldDocument, places: [{ ...worldPlace, instanceId: "server-instance", revision: 2 }] }, 1)); await sync;
    expect(session.getState()).toMatchObject({ dirty: true, baseRevision: 1, document: { places: [{ description: "늦게 고친 항구", instanceId: "server-instance" }] } });
    session.dispose();
  });

  it("서버 CAS 충돌 때 원문을 유지하고 확인한 버전 위에만 다시 저장한다", async () => {
    const { store } = worldMemoryStore(); const remote = worldServer({ ...worldDocument, rules: [] }, 2);
    const save = vi.fn<StudioComicWorldTransport["save"]>().mockRejectedValue(new StudioComicWorldSyncError("conflict", remote));
    const session = new StudioComicWorldSyncSession({ ownerId: "actor-a", store, transport: { get: async () => worldServer(), save }, isCurrent: () => true, onChange: () => {} });
    await session.initialize(); await session.saveDocument(worldDocument, session.getState().localRevision); await session.sync();
    expect(session.getState()).toMatchObject({ status: "conflict", document: worldDocument, conflict: remote });
    await session.resolveConflict("local"); expect(session.getState()).toMatchObject({ baseRevision: 2, document: worldDocument, dirty: true });
    session.dispose();
  });

  it("다른 창의 기기 CAS 충돌은 두 초안을 보존하고 명시 선택으로 복구한다", async () => {
    const { store, documents } = worldMemoryStore();
    const session = new StudioComicWorldSyncSession({ ownerId: null, store, transport: null, isCurrent: () => true, onChange: () => {} });
    await session.initialize();
    const elsewhere: StudioComicWorldLocalSnapshot = { ...emptyStudioComicWorldLocalSnapshot(null), localRevision: 1, document: { ...worldDocument, rules: [] } };
    documents.set(null, elsewhere);
    await expect(session.saveDocument(worldDocument, 0)).rejects.toThrow("다른 창");
    expect(session.getState()).toMatchObject({ document: worldDocument, deviceConflict: elsewhere });
    await session.resolveDeviceConflict("local");
    expect(documents.get(null)).toMatchObject({ document: worldDocument, localRevision: 2 });
    expect(session.getState().deviceConflict).toBeNull(); session.dispose();
  });

  it("네트워크 오류와 내용 한도를 저장 성공이나 절삭으로 숨기지 않는다", async () => {
    const { store } = worldMemoryStore();
    const session = new StudioComicWorldSyncSession({ ownerId: "actor-a", store, transport: { get: async () => { throw new Error("network"); }, save: vi.fn() }, isCurrent: () => true, onChange: () => {} });
    await session.initialize(); await session.saveDocument(worldDocument, session.getState().localRevision);
    expect(session.getState().document).toEqual(worldDocument);
    await expect(session.saveDocument({ ...worldDocument, places: [{ ...worldPlace, description: "가".repeat(4_001) }] }, session.getState().localRevision)).rejects.toThrow("잘라내지 않았어요");
    expect(session.getState().document).toEqual(worldDocument); session.dispose();
  });
});
