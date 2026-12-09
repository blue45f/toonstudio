import { afterEach, describe, expect, it, vi } from "vitest";
import type { CharacterCanonSnapshot } from "@toonstudio/contracts/studio-character-canon";

import { buildCharacterCanonSheet, emptyCharacterCanonDocument, type CharacterCanonDocument } from "./studio-character-canon";
import { emptyCanonLocalSnapshot, type CanonLocalSnapshot } from "./studio-character-canon-local-store";
import { CanonSyncError } from "./studio-character-canon-sync-client";
import { CharacterCanonSyncSession } from "./studio-character-canon-sync";

const doc = (name: string): CharacterCanonDocument => ({
  ...emptyCharacterCanonDocument(),
  sheets: [buildCharacterCanonSheet({ name, appearance: "은발", outfit: "", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null }, { id: name, now: "2026-12-09T00:00:00.000Z" })],
});
const remote = (ownerId: string, document = emptyCharacterCanonDocument(), revision = 0): CharacterCanonSnapshot => ({
  ownerId, document, revision, updatedAt: revision ? "2026-12-09T00:00:00.000Z" : null,
});
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("Promise 준비 전 호출"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const sessions: CharacterCanonSyncSession[] = [];
function fixture(ownerId: string | null = "owner-a", cached?: Partial<CanonLocalSnapshot>) {
  let current = true;
  let server = remote(ownerId ?? "guest");
  const cache = new Map<string | null, CanonLocalSnapshot>();
  if (cached) cache.set(ownerId, { ...emptyCanonLocalSnapshot(ownerId), ...cached });
  const store = {
    read: vi.fn(async (owner: string | null) => cache.get(owner) ?? emptyCanonLocalSnapshot(owner)),
    write: vi.fn(async (value: CanonLocalSnapshot) => { cache.set(value.ownerId, value); return true; }),
  };
  const transport = {
    get: vi.fn(async (_signal: AbortSignal) => server),
    save: vi.fn(async (baseRevision: number, document: CharacterCanonDocument, _signal: AbortSignal) => {
      server = remote(ownerId ?? "guest", document, baseRevision + 1);
      return server;
    }),
  };
  const changed = vi.fn();
  const session = new CharacterCanonSyncSession({ ownerId, localStore: store, transport: ownerId ? transport : null, isCurrent: () => current, onChange: changed });
  sessions.push(session);
  return { session, cache, store, transport, changed, changeAccount: () => { current = false; }, setServer: (value: CharacterCanonSnapshot) => { server = value; } };
}
afterEach(() => { for (const session of sessions.splice(0)) session.dispose(); });

describe("캐논 계정 동기화", () => {
  it("서버 자료를 복원하고 초기 빈 문서를 업로드하지 않는다", async () => {
    const f = fixture(); f.setServer(remote("owner-a", doc("서버 주인공"), 4));
    await f.session.initialize();
    expect(f.session.getState()).toMatchObject({ status: "synced", baseRevision: 4, dirty: false });
    expect(f.session.getState().document).toEqual(doc("서버 주인공"));
    expect(f.transport.save).not.toHaveBeenCalled();
  });

  it("기기 자료는 자동 업로드하지 않고 명시적 가져오기에서 새 ID로 복사한다", async () => {
    const f = fixture(); f.cache.set(null, { ...emptyCanonLocalSnapshot(null), document: doc("기기 캐릭터") });
    await f.session.initialize();
    expect(f.session.getState().document.sheets).toHaveLength(0);
    expect(f.transport.save).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(f.session.getState().deviceSheets).toHaveLength(1));
    f.session.importDeviceSheets();
    await f.session.flush();
    expect(f.transport.save).toHaveBeenCalledTimes(1);
    expect(f.session.getState().document.sheets[0]?.name).toBe("기기 캐릭터");
    expect(f.session.getState().document.sheets[0]?.id).not.toBe("기기 캐릭터");
    expect(f.session.getState().deviceImportCompleted).toBe(true);
  });

  it("게스트 편집과 복원 전 편집을 보존하면서 서버는 호출하지 않는다", async () => {
    const f = fixture(null);
    const reading = deferred<CanonLocalSnapshot>(); f.store.read.mockReturnValueOnce(reading.promise);
    const start = f.session.initialize(); f.session.replaceDocument(doc("새 캐릭터"));
    expect(f.store.write).not.toHaveBeenCalled();
    reading.resolve({ ...emptyCanonLocalSnapshot(null), document: doc("옛 캐릭터") }); await start;
    expect(f.session.getState().document.sheets.map((sheet) => sheet.name)).toEqual(["옛 캐릭터", "새 캐릭터"]);
    expect(f.transport.get).not.toHaveBeenCalled(); expect(f.transport.save).not.toHaveBeenCalled();
  });

  it("A 계정의 늦은 GET은 계정 전환 뒤 화면과 저장소를 갱신하지 않는다", async () => {
    const f = fixture(); const reading = deferred<CharacterCanonSnapshot>();
    f.transport.get.mockReturnValueOnce(reading.promise);
    const start = f.session.initialize(); await vi.waitFor(() => expect(f.transport.get).toHaveBeenCalled());
    f.changeAccount(); const changes = f.changed.mock.calls.length;
    reading.resolve(remote("owner-a", doc("A 비공개"), 3)); await start;
    expect(f.changed).toHaveBeenCalledTimes(changes); expect(f.store.write).not.toHaveBeenCalled();
    expect(f.transport.save).not.toHaveBeenCalled();
  });

  it("계정이 바뀌면 예약된 업로드와 오래된 편집 콜백을 거절한다", async () => {
    const f = fixture(); await f.session.initialize();
    f.session.replaceDocument(doc("A 초안")); f.changeAccount();
    expect(f.session.replaceDocument(doc("늦은 편집"))).toBe(false);
    await f.session.flush(); expect(f.transport.save).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(f.cache.get("owner-a")?.document).toEqual(doc("A 초안")));
    expect(f.cache.has("owner-b")).toBe(false);
  });

  it("다른 계정의 서버 응답을 복원하지 않는다", async () => {
    const f = fixture(); f.setServer(remote("owner-b", doc("B 비공개"), 2));
    await f.session.initialize();
    expect(f.session.getState()).toMatchObject({ status: "error", issue: "auth" });
    expect(f.session.getState().document.sheets).toHaveLength(0);
  });

  it("서버를 읽지 못하면 로컬 초안만 보존하고 재시도로 GET 후 저장한다", async () => {
    const f = fixture("owner-a", { document: doc("오프라인 초안"), dirty: true, baseRevision: 0 });
    f.transport.get.mockRejectedValueOnce(new Error("offline"));
    await f.session.initialize();
    expect(f.session.getState()).toMatchObject({ status: "error", issue: "network" });
    expect(f.transport.save).not.toHaveBeenCalled();
    await f.session.retry(); await f.session.flush();
    expect(f.session.getState()).toMatchObject({ status: "synced", dirty: false, baseRevision: 1 });
    expect(f.session.getState().document).toEqual(doc("오프라인 초안"));
  });

  it("CAS 충돌은 초안을 보존하며 사용자가 선택한 경우에만 새 revision으로 저장한다", async () => {
    const f = fixture(); await f.session.initialize(); f.session.replaceDocument(doc("로컬 초안"));
    f.transport.save.mockRejectedValueOnce(new CanonSyncError("conflict", remote("owner-a", doc("원격 수정"), 2)));
    await f.session.flush();
    expect(f.session.getState().document).toEqual(doc("로컬 초안")); expect(f.session.getState().status).toBe("conflict");
    await f.session.flush(); expect(f.transport.save).toHaveBeenCalledTimes(1);
    f.session.resolveConflict("local"); await f.session.flush();
    expect(f.transport.save).toHaveBeenLastCalledWith(2, doc("로컬 초안"), expect.any(AbortSignal));
  });

  it("충돌에서 서버 버전을 선택하면 추가 업로드 없이 복원한다", async () => {
    const f = fixture("owner-a", { document: doc("남은 초안"), dirty: true, baseRevision: 1 });
    f.setServer(remote("owner-a", doc("최신 서버"), 3)); await f.session.initialize();
    expect(f.session.getState().status).toBe("conflict"); f.session.resolveConflict("server");
    expect(f.session.getState().document).toEqual(doc("최신 서버")); expect(f.transport.save).not.toHaveBeenCalled();
  });

  it("복원 중 로컬 삭제를 서버 목록과 합쳐 되살리지 않는다", async () => {
    const f = fixture("owner-a", { document: emptyCharacterCanonDocument(), dirty: true, baseRevision: 2 });
    f.setServer(remote("owner-a", doc("삭제할 캐릭터"), 2)); await f.session.initialize(); await f.session.flush();
    expect(f.session.getState().document.sheets).toHaveLength(0);
    expect(f.transport.save).toHaveBeenCalledWith(2, emptyCharacterCanonDocument(), expect.any(AbortSignal));
  });

  it("저장 도중 새 편집을 보존하고 응답받은 revision으로 다음 저장을 이어간다", async () => {
    const f = fixture(); await f.session.initialize(); f.session.replaceDocument(doc("첫 수정"));
    const saving = deferred<CharacterCanonSnapshot>(); f.transport.save.mockReturnValueOnce(saving.promise);
    const first = f.session.flush(); f.session.replaceDocument(doc("두 번째 수정"));
    saving.resolve(remote("owner-a", doc("첫 수정"), 1)); await first;
    expect(f.session.getState().document).toEqual(doc("두 번째 수정")); expect(f.session.getState().dirty).toBe(true);
    await f.session.flush();
    expect(f.transport.save).toHaveBeenLastCalledWith(1, doc("두 번째 수정"), expect.any(AbortSignal));
  });

  it("응답을 잃은 저장은 GET에서 동일 문서를 확인하면 재전송하지 않는다", async () => {
    const f = fixture(); await f.session.initialize(); f.session.replaceDocument(doc("저장된 원고"));
    f.transport.save.mockRejectedValueOnce(new Error("response lost")); await f.session.flush();
    f.setServer(remote("owner-a", doc("저장된 원고"), 1)); await f.session.retry();
    expect(f.session.getState()).toMatchObject({ status: "synced", dirty: false, baseRevision: 1 });
    expect(f.transport.save).toHaveBeenCalledTimes(1);
  });

  it("임시 blob 이미지는 완료로 보내지 않으며 이미지 수정 후 동기화된다", async () => {
    const f = fixture(); await f.session.initialize(); const plain = doc("참조 캐릭터");
    f.session.replaceDocument({ ...plain, sheets: plain.sheets.map((sheet) => ({ ...sheet, referenceImage: "blob:https://example.test/temporary" })) });
    await f.session.flush(); expect(f.transport.save).not.toHaveBeenCalled();
    expect(f.session.getState()).toMatchObject({ status: "error", issue: "temporary_reference", dirty: true });
    f.session.replaceDocument(plain); await f.session.flush(); expect(f.session.getState().status).toBe("synced");
  });

  it("로컬 저장 실패를 표시하며 재시도에서 해제한다", async () => {
    const f = fixture(null); await f.session.initialize(); f.store.write.mockResolvedValueOnce(false);
    f.session.replaceDocument(doc("저장 공간")); await vi.waitFor(() => expect(f.session.getState().localError).toBe(true));
    await f.session.retry(); expect(f.session.getState().localError).toBe(false);
  });

  it("이전 계정의 늦은 PUT 완료를 동기화 성공으로 반영하지 않는다", async () => {
    const f = fixture(); await f.session.initialize(); f.session.replaceDocument(doc("A 초안"));
    const saving = deferred<CharacterCanonSnapshot>(); f.transport.save.mockReturnValueOnce(saving.promise);
    const pending = f.session.flush(); f.changeAccount(); f.session.dispose(); const count = f.changed.mock.calls.length;
    saving.resolve(remote("owner-a", doc("A 초안"), 1)); await pending;
    expect(f.changed).toHaveBeenCalledTimes(count); expect(f.session.getState().dirty).toBe(true);
  });

  it("A→B→A 재로그인 복원은 옛 A 저장 큐 뒤에서 읽고 새 편집을 마지막에 보관한다", async () => {
    const f = fixture(); await f.session.initialize();
    await vi.waitFor(() => expect(f.cache.has("owner-a")).toBe(true));
    const firstWrite = deferred<boolean>();
    f.store.write.mockImplementationOnce(async (value) => {
      await firstWrite.promise; f.cache.set(value.ownerId, value); return true;
    });
    f.session.replaceDocument(doc("옛 A 첫 편집"));
    f.session.replaceDocument(doc("옛 A 마지막 편집"));
    await vi.waitFor(() => expect(f.store.write).toHaveBeenCalledWith(expect.objectContaining({ document: doc("옛 A 첫 편집") })));
    f.changeAccount(); f.session.dispose();
    const makeSession = (ownerId: string) => {
      const session = new CharacterCanonSyncSession({ ownerId, localStore: f.store,
        transport: { get: async () => { throw new Error("offline"); }, save: f.transport.save },
        isCurrent: () => true, onChange: vi.fn(),
      });
      sessions.push(session); return session;
    };
    const b = makeSession("owner-b"); await b.initialize();
    expect(b.getState().hydrated).toBe(true);
    b.dispose();
    const readsBefore = f.store.read.mock.calls.filter(([owner]) => owner === "owner-a").length;
    const nextA = makeSession("owner-a"); const initializing = nextA.initialize();
    nextA.replaceDocument(doc("새 A 복원 전 편집"));
    await Promise.resolve();
    expect(nextA.getState().hydrated).toBe(false);
    expect(f.store.read.mock.calls.filter(([owner]) => owner === "owner-a")).toHaveLength(readsBefore);
    firstWrite.resolve(true); await initializing;
    expect(nextA.getState().document.sheets.map((sheet) => sheet.name)).toEqual(["옛 A 마지막 편집", "새 A 복원 전 편집"]);
    nextA.replaceDocument(doc("새 A 최종 편집"));
    await vi.waitFor(() => expect(f.cache.get("owner-a")?.document).toEqual(doc("새 A 최종 편집")));
    expect(f.cache.get("owner-b")?.document.sheets ?? []).toHaveLength(0);
  });

  it("복원 전에 편집하고 로그아웃해도 같은 계정 재로그인 전에 초안을 보존한다", async () => {
    const f = fixture(); const reading = deferred<CanonLocalSnapshot>();
    f.store.read.mockReturnValueOnce(reading.promise);
    const initial = f.session.initialize();
    f.session.replaceDocument(doc("즉시 입력")); f.changeAccount(); f.session.dispose();
    const nextA = new CharacterCanonSyncSession({ ownerId: "owner-a", localStore: f.store,
      transport: { get: async () => { throw new Error("offline"); }, save: f.transport.save },
      isCurrent: () => true, onChange: vi.fn(),
    });
    sessions.push(nextA); const returning = nextA.initialize();
    reading.resolve({ ...emptyCanonLocalSnapshot("owner-a"), document: doc("기존 자료") });
    await initial; await returning;
    expect(nextA.getState().document.sheets.map((sheet) => sheet.name)).toEqual(["기존 자료", "즉시 입력"]);
    expect(f.transport.save).not.toHaveBeenCalled();
  });
});
