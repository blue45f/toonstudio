import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeAutosaveJournal, payload, session } from "../live/studio-autosave-opfs-test-fixtures";
import { serializeStudioAutosave, studioLifecycleAutosaveSidecarKey } from "../studio-autosave";
import {
  reconcileStudioAutosaveWithOpfsPrimary,
  type StudioAutosaveOpfsSession,
  type StudioAutosaveReconciliation,
} from "../storage/autosave-opfs-session";
import type { StudioAutosaveSqlitePort } from "../storage/autosave-sqlite-store";
import {
  createStudioAutosaveDiscoveryFence,
  discoverStudioAutosaveRecovery,
  studioAutosaveRecoveryBlockedReason,
  StudioAutosaveDiscoverySupersededError,
} from "./autosave-discovery";

const key = "toonstudio-studio-autosave:v12:guest:work:synthetic-document";
const saved = payload("2026-12-09T04:00:00.000Z", "retained-stroke");
const emptySqlite = (): StudioAutosaveSqlitePort => ({
  read: vi.fn(async () => null), write: vi.fn(async () => {}), clear: vi.fn(async () => {}),
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture() {
  const controller = new AbortController();
  const sessionPromise = Promise.resolve<StudioAutosaveOpfsSession | null>(null);
  const sqlitePromise = Promise.resolve<StudioAutosaveSqlitePort | null>(null);
  const ticket = { authScopeKey: null, workId: null, accessGeneration: 0, documentGeneration: 0 };
  const current = {
    key, session: sessionPromise, sqlite: sqlitePromise,
    access: { ...ticket, mounted: true, aborted: false, locked: false },
    leaseDocumentKey: key, saving: false, drawing: false, pendingStroke: false,
  };
  const fence = createStudioAutosaveDiscoveryFence({ key, session: sessionPromise, sqlite: sqlitePromise, ticket }, () => current);
  const options = {
    key,
    storage: { getItem: vi.fn<(candidate: string) => string | null>(() => null), setItem: vi.fn(), removeItem: vi.fn() },
    session: sessionPromise, sqlite: sqlitePromise,
    signal: controller.signal, isCurrent: fence.isCurrent,
    onDelayed: vi.fn(), loadReconcile: async () => reconcileStudioAutosaveWithOpfsPrimary,
  };
  return { controller, current, options, fence };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("최초 로컬 원고의 실제 저장소 읽기", () => {
  it("1.2초를 넘긴 OPFS 준비를 빈 SQLite 결과로 대체하지 않고 늦은 저장본을 찾는다", async () => {
    vi.useFakeTimers();
    const f = fixture(), opening = deferred<StudioAutosaveOpfsSession | null>();
    const target = session(new FakeAutosaveJournal(), key);
    await target.write(saved);
    const received = vi.fn();
    const result = discoverStudioAutosaveRecovery({ ...f.options, session: opening.promise, sqlite: Promise.resolve(emptySqlite()) });
    void result.then(received);
    await vi.advanceTimersByTimeAsync(1200);
    expect(f.options.onDelayed).toHaveBeenCalledExactlyOnceWith("authority");
    expect(received).not.toHaveBeenCalled();
    opening.resolve(target);
    expect((await result).candidate?.payload.pagesList).toEqual(saved.pagesList);
    expect(received).toHaveBeenCalledOnce();
    expect(f.options.storage.setItem).not.toHaveBeenCalled();
  });

  it("reconciliation 시작을 3.5초 늦춰도 한 조회의 실제 결과를 받고 timeout=null을 발표하지 않는다", async () => {
    vi.useFakeTimers();
    const f = fixture(), target = session(new FakeAutosaveJournal(), key);
    await target.write(saved);
    const reconcile = vi.fn((input: Parameters<typeof reconcileStudioAutosaveWithOpfsPrimary>[0]) => (
      new Promise<StudioAutosaveReconciliation>((resolve, reject) => {
        setTimeout(() => { void reconcileStudioAutosaveWithOpfsPrimary(input).then(resolve, reject); }, 3500);
      })
    ));
    const received = vi.fn();
    const result = discoverStudioAutosaveRecovery({ ...f.options, session: Promise.resolve(target), loadReconcile: async () => reconcile });
    void result.then(received);
    await vi.advanceTimersByTimeAsync(1500);
    expect(f.options.onDelayed).toHaveBeenCalledExactlyOnceWith("reconciliation");
    expect(received).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await result).candidate?.payload.pagesList).toEqual(saved.pagesList);
    expect(reconcile).toHaveBeenCalledOnce();
    expect(reconcile.mock.calls[0]?.[0]).toMatchObject({ readOnly: true, allowLegacy: false, signal: f.controller.signal });
  });

  it.each(["opfs", "sqlite"] as const)("%s가 실제 거절돼도 반대 정본의 저장된 원고는 복구 후보로 쓴다", async failed => {
    const f = fixture(), target = session(new FakeAutosaveJournal(), key);
    await target.write(saved);
    const sqlite: StudioAutosaveSqlitePort = {
      ...emptySqlite(), read: async () => ({ state: "snapshot", savedAt: saved.savedAt, payload: saved }),
    };
    const result = await discoverStudioAutosaveRecovery({
      ...f.options,
      session: failed === "opfs" ? Promise.reject(new Error("OPFS open failed")) : Promise.resolve(target),
      sqlite: failed === "sqlite" ? Promise.reject(new Error("SQLite open failed")) : Promise.resolve(sqlite),
    });
    expect(result.candidate?.payload.pagesList).toEqual(saved.pagesList);
    expect(result.authority).toBe(failed === "opfs" ? "sqlite-fallback" : "opfs-journal");
    expect(result.durability).toBe("durable");
  });

  it.each(["opfs", "sqlite"] as const)("%s 준비가 거절되고 다른 정본이 비었으면 완전한 빈 원고로 승격하지 않는다", async failed => {
    const f = fixture();
    const result = await discoverStudioAutosaveRecovery({
      ...f.options,
      session: failed === "opfs" ? Promise.reject(new Error("OPFS open failed")) : Promise.resolve(session(new FakeAutosaveJournal(), key)),
      sqlite: failed === "sqlite" ? Promise.reject(new Error("SQLite open failed")) : Promise.resolve(emptySqlite()),
    });
    expect(result.candidate).toBeNull();
    expect(result.authority).not.toBeNull();
    expect(result.emptyReadIncomplete).toBe(true);
  });

  it("실제로 지원하지 않는 null authority와 정상 반대 저장소의 빈 결과는 새 원고를 허용한다", async () => {
    const f = fixture();
    const result = await discoverStudioAutosaveRecovery({ ...f.options, sqlite: Promise.resolve(emptySqlite()) });
    expect(result.candidate).toBeNull();
    expect(result.authority).toBe("sqlite-fallback");
    expect(result.emptyReadIncomplete).toBeFalsy();
    expect(f.options.onDelayed).not.toHaveBeenCalled();
  });

  it("어느 내구 저장소도 없으면 빈 원고를 확인한 것으로 표시하지 않는다", async () => {
    const result = await discoverStudioAutosaveRecovery(fixture().options);
    expect(result.candidate).toBeNull();
    expect(result.authority).toBeNull();
  });

  it("생성된 authority의 읽기 실패도 emptyReadIncomplete를 유지한다", async () => {
    const f = fixture(), target = session(new FakeAutosaveJournal(), key);
    await target.write(saved);
    vi.spyOn(target, "readLatest").mockRejectedValueOnce(new Error("read failed"));
    const result = await discoverStudioAutosaveRecovery({ ...f.options, session: Promise.resolve(target), sqlite: Promise.resolve(emptySqlite()) });
    expect(result.candidate).toBeNull();
    expect(result.emptyReadIncomplete).toBe(true);
  });

  it("현재 문서의 compatibility sidecar는 JSON 백업 전용 후보로 보존한다", async () => {
    const f = fixture(), sidecar = studioLifecycleAutosaveSidecarKey(key);
    f.options.storage.getItem.mockImplementation(candidate => candidate === sidecar ? serializeStudioAutosave(saved) : null);
    const result = await discoverStudioAutosaveRecovery(f.options);
    expect(result.candidate?.key).toBe(sidecar);
    expect(result.candidate?.authority).toBe("browser-storage-compatibility");
    expect(studioAutosaveRecoveryBlockedReason(result.candidate, null, null)).toBe("legacy-unversioned");
    expect(f.options.storage.removeItem).not.toHaveBeenCalled();
  });
});

describe("늦은 저장본 결과의 문서·편집·권한 경계", () => {
  it.each([
    "document", "session", "sqlite", "lease", "generation", "access", "locked", "unmounted", "save", "stroke", "pending",
  ] as const)("%s가 바뀐 뒤 도착한 후보는 현재 원고에 발표하지 않는다", async change => {
    const f = fixture(), reading = deferred<StudioAutosaveReconciliation>(), published = vi.fn();
    const result = discoverStudioAutosaveRecovery({ ...f.options, loadReconcile: async () => () => reading.promise });
    const completion = result.then(published, cause => cause);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    if (change === "document") f.current.key = "other-local-document";
    if (change === "session") f.current.session = Promise.resolve(null);
    if (change === "sqlite") f.current.sqlite = Promise.resolve(null);
    if (change === "lease") f.current.leaseDocumentKey = "other-local-document";
    if (change === "generation") f.current.access.documentGeneration += 1;
    if (change === "access") f.current.access.accessGeneration += 1;
    if (change === "locked") f.current.access.locked = true;
    if (change === "unmounted") f.current.access.mounted = false;
    if (change === "save") f.current.saving = true;
    if (change === "stroke") f.current.drawing = true;
    if (change === "pending") f.current.pendingStroke = true;
    reading.resolve({
      candidate: { key, authority: "opfs-journal", savedAt: saved.savedAt, sequence: 1, revision: 1, payload: saved },
      compatibilityCandidate: null, authority: "opfs-journal", durability: "durable", migratedToOpfs: false,
    });
    expect(await completion).toBeInstanceOf(StudioAutosaveDiscoverySupersededError);
    expect(published).not.toHaveBeenCalled();
  });

  it.each(["authority", "reconciliation"] as const)("%s 도중 cleanup은 즉시 종료하고 늦은 결과·기한 안내를 전달하지 않는다", async phase => {
    vi.useFakeTimers();
    const f = fixture(), opening = deferred<StudioAutosaveOpfsSession | null>(), reading = deferred<StudioAutosaveReconciliation>();
    const published = vi.fn();
    const result = discoverStudioAutosaveRecovery({
      ...f.options, session: phase === "authority" ? opening.promise : f.options.session,
      loadReconcile: async () => () => reading.promise,
    });
    const completion = result.then(published, cause => cause);
    await vi.advanceTimersByTimeAsync(0);
    f.controller.abort();
    expect(await completion).toMatchObject({ name: "AbortError" });
    opening.resolve(null);
    reading.resolve({ candidate: null, compatibilityCandidate: null, authority: "opfs-journal", durability: "none", migratedToOpfs: false });
    await vi.advanceTimersByTimeAsync(4000);
    expect(published).not.toHaveBeenCalled();
    expect(f.options.onDelayed).not.toHaveBeenCalled();
  });

  it.each(["opfs-journal", "browser-storage-compatibility"] as const)("%s라도 다른 문서 키의 후보는 거절한다", async authority => {
    const f = fixture();
    const result: StudioAutosaveReconciliation = {
      candidate: { key: "another-document", authority, savedAt: saved.savedAt, sequence: null, revision: null, payload: saved },
      compatibilityCandidate: null, authority, durability: authority === "opfs-journal" ? "durable" : "compatibility-only", migratedToOpfs: false,
    };
    await expect(discoverStudioAutosaveRecovery({ ...f.options, loadReconcile: async () => async () => result }))
      .rejects.toBeInstanceOf(StudioAutosaveDiscoverySupersededError);
  });

  it("공동 문서의 work/revision 불일치와 compatibility 복구 제한은 유지한다", () => {
    const candidate = { key, authority: "opfs-journal" as const, savedAt: saved.savedAt, sequence: 1, revision: 1, payload: saved };
    expect(studioAutosaveRecoveryBlockedReason(candidate, "work-a", { revision: 4 })).toBe("legacy-unversioned");
    expect(studioAutosaveRecoveryBlockedReason({ ...candidate, payload: { ...saved, sourceWorkId: "work-b", sourceRevision: 4 } }, "work-a", { revision: 4 })).toBe("work-mismatch");
    expect(studioAutosaveRecoveryBlockedReason({ ...candidate, payload: { ...saved, sourceWorkId: "work-a", sourceRevision: 3 } }, "work-a", { revision: 4 })).toBe("revision-mismatch");
    expect(studioAutosaveRecoveryBlockedReason({ ...candidate, payload: { ...saved, sourceWorkId: "work-a", sourceRevision: 4 } }, "work-a", { revision: 4 })).toBeNull();
  });
});
