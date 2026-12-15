// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as databaseRuntime from "../../workspace/local-database-runtime";
import { createCreativeJobManager, creativeJobScope } from "./creative-job-manager";
import { createCreativeJobStore, type CreativeJob } from "./creative-job-store";
import { creativeRequestFingerprint } from "./creative-provider-request";
import { creativeJobStorageFixture } from "./test-fixtures/creative-job-storage";

const auth = vi.hoisted(() => ({ generation: 0 }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("../../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => auth.generation,
  studioComicAuthScopeIsCurrent: (generation: number) => generation === auth.generation,
}));
beforeEach(() => { auth.generation = 0; });
afterEach(() => { vi.restoreAllMocks(); });
const scope = creativeJobScope("writer", "work", "unit-key");
let sequence = 0;
function job(prompt = "보존할 원본"): CreativeJob {
  return { id: "00000000-0000-4000-8000-" + String(++sequence).padStart(12, "0"), operation: "image-generate", prompt,
    request: { operation: "image-generate", prompt, references: [], costConfirmed: false }, state: "prepared", artifactCount: 0,
    createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
}
function legacy(source = job("이전 IDB 원본")) {
  const original = { ...source, state: "submission-unknown" as const };
  return { version: 1, key: JSON.stringify([scope, original.id]), scope, fingerprint: creativeRequestFingerprint(original.request), job: original, artifacts: [] };
}
function harness() {
  const fixture = creativeJobStorageFixture(); const store = createCreativeJobStore(fixture.options);
  const submit = vi.fn(async () => "new-provider-request"); const poll = vi.fn(async () => "running" as const);
  const cancelProvider = vi.fn(async () => "cancel-requested" as const); const download = vi.fn(async () => []);
  const manager = createCreativeJobManager({ ownerId: "writer", projectId: "work", key: () => "unit-key", store, submit, poll, cancelProvider, download });
  return { fixture, store, manager, submit, poll, cancelProvider, download };
}
async function previousCurrent(h: ReturnType<typeof harness>) {
  await h.store.importLegacy(scope);
  const current = job("이미 있는 SQLite 원본");
  await h.store.prepare(scope, current);
  await h.store.update(scope, current.id, { state: "submission-unknown", updatedAt: current.updatedAt });
  // main의 이전 형식과 똑같이 확인 필드가 없는 기존 원장을 재현한다.
  h.fixture.rewrite(scope, (value) => { delete value.legacyChecked; delete value.legacySourceSignature; value.legacyImported = false; });
  h.fixture.readLegacy.mockClear(); return current;
}

describe("유료 접수 전 이전 원장의 명시적 확인", () => {
  it("확인 전과 손상된 이전 원장에서는 공급자를 호출하지 않고 미확정 작업 복원 뒤에도 재접수하지 않는다", async () => {
    const h = harness(); const original = legacy();
    h.fixture.readLegacy.mockResolvedValue([original]);
    await h.manager.initialize();
    expect(h.manager.getSnapshot()).toMatchObject({ ready: true, legacyImportAvailable: true });
    expect(h.fixture.readLegacy).not.toHaveBeenCalled();
    expect(await h.manager.start({ ...job().request, costConfirmed: true })).toBeNull();
    await expect(h.store.prepare(scope, job())).rejects.toMatchObject({ code: "legacy-check-required" });
    expect(h.fixture.values.has(h.fixture.currentKey(scope))).toBe(false);
    h.fixture.readLegacy.mockResolvedValueOnce([{ ...original, fingerprint: "0".repeat(64) }]);
    await expect(h.manager.importLegacy()).rejects.toThrow();
    expect(await h.manager.start({ ...job().request, costConfirmed: true })).toBeNull();
    expect(await h.manager.importLegacy()).toBe(1);
    expect((await h.store.get(scope, original.job.id)).state).toBe("submission-unknown");
    expect(await h.manager.start({ ...job("다른 입력").request, costConfirmed: true })).toBeNull();
    for (const provider of [h.submit, h.poll, h.cancelProvider, h.download]) expect(provider).not.toHaveBeenCalled();
    expect(original.job.state).toBe("submission-unknown"); h.manager.dispose();
  });

  it("빈 이전 원장 확인도 영수증을 남기고 다시 열거나 확인해도 자동으로 IDB를 읽지 않는다", async () => {
    const h = harness(); await h.manager.initialize();
    expect(await h.manager.importLegacy()).toBe(0);
    const checked = h.fixture.current(scope);
    expect(checked.value).toMatchObject({ legacyChecked: true, legacyImported: false, jobs: [] });
    expect(checked.value.legacySourceSignature).toMatch(/^[a-f0-9]{64}$/u);
    expect(h.fixture.readLegacy).toHaveBeenCalledTimes(2);
    expect(await h.manager.importLegacy()).toBe(0);
    await h.manager.initialize();
    expect(h.fixture.current(scope).raw).toBe(checked.raw); expect(h.fixture.readLegacy).toHaveBeenCalledTimes(2);
    expect(h.manager.getSnapshot().legacyImportAvailable).toBe(false);
    expect(await h.manager.start({ ...job().request, costConfirmed: true })).not.toBeNull();
    expect(h.submit).toHaveBeenCalledOnce(); h.manager.dispose();
  });

  it.each(["head-cas", "legacy-change"] as const)("%s 실패는 확인 영수증을 남기거나 유료 접수를 허용하지 않는다", async (failure) => {
    const h = harness(); const original = legacy();
    if (failure === "head-cas") {
      h.fixture.readLegacy.mockResolvedValue([original]);
      const write = h.fixture.kv.compareAndSet.getMockImplementation(); if (!write) throw new Error("fixture 누락");
      h.fixture.kv.compareAndSet.mockImplementation(async (key, expected, next) => key === h.fixture.currentKey(scope) ? false : write(key, expected, next));
    } else h.fixture.readLegacy.mockResolvedValueOnce(null).mockResolvedValueOnce([original]);
    await h.manager.initialize();
    await expect(h.manager.importLegacy()).rejects.toThrow();
    expect(h.fixture.values.has(h.fixture.currentKey(scope))).toBe(false);
    expect(await h.store.isLegacyImportAvailable(scope)).toBe(true);
    expect(await h.manager.start({ ...job().request, costConfirmed: true })).toBeNull();
    expect(h.submit).not.toHaveBeenCalled(); expect(original.job.state).toBe("submission-unknown"); h.manager.dispose();
  });

  it("기존 current와 이전 IDB의 미확정 작업을 둘 다 회수하고 일반 새 접수·재이관을 차단한다", async () => {
    const h = harness(); const current = await previousCurrent(h); const old = legacy();
    const before = h.fixture.current(scope); const previousRaw = h.fixture.values.get(before.key);
    const rawOriginal = JSON.stringify(old); h.fixture.readLegacy.mockResolvedValue([old]);
    await h.manager.initialize();
    expect(h.manager.getSnapshot().jobs).toHaveLength(1); expect(h.manager.getSnapshot().legacyImportAvailable).toBe(true);
    expect(await h.manager.start({ ...job("새 작업").request, costConfirmed: true })).toBeNull();
    expect(await h.manager.importLegacy()).toBe(1);
    const jobs = await h.store.list(scope);
    expect(new Set(jobs.map((entry) => entry.id))).toEqual(new Set([current.id, old.job.id]));
    expect(jobs.every((entry) => entry.state === "submission-unknown")).toBe(true);
    expect((await h.store.get(scope, current.id)).request).toEqual(current.request);
    expect((await h.store.get(scope, old.job.id)).request).toEqual(old.job.request);
    expect(h.fixture.values.get(before.key)).toBe(previousRaw); expect(JSON.stringify(old)).toBe(rawOriginal);
    const merged = h.fixture.current(scope).raw;
    expect(await h.manager.importLegacy()).toBe(0); expect(h.fixture.current(scope).raw).toBe(merged);
    expect(h.fixture.readLegacy).toHaveBeenCalledTimes(2);
    await expect(h.store.prepare(scope, job("그 다음 작업"))).rejects.toThrow("진행 중");
    expect(await h.manager.start({ ...job("그 다음 작업").request, costConfirmed: true })).toBeNull();
    for (const provider of [h.submit, h.poll, h.cancelProvider, h.download]) expect(provider).not.toHaveBeenCalled();
    // provenance 없는 일반 active 두 개는 여전히 손상 원장이다.
    h.fixture.rewrite(scope, (value) => { for (const record of value.jobs) delete record.legacyRecoverySignature; });
    await expect(h.store.list(scope)).rejects.toMatchObject({ code: "corrupt" }); h.manager.dispose();
  });

  it.each(["job", "provider"] as const)("%s ID가 충돌하면 두 원본과 현재 포인터를 보존한다", async (collision) => {
    const h = harness(); const current = await previousCurrent(h);
    if (collision === "provider") await h.store.update(scope, current.id, { state: "queued", providerRequestId: "shared-request", updatedAt: current.updatedAt });
    const source = collision === "job" ? { ...job("충돌한 다른 입력"), id: current.id } : job("다른 원본");
    const old = legacy(source);
    const imported = collision === "provider" ? { ...old, job: { ...old.job, state: "queued", providerRequestId: "shared-request" } } : old;
    h.fixture.readLegacy.mockResolvedValue([imported]);
    const before = h.fixture.current(scope).raw; const rawOriginal = JSON.stringify(imported); const put = vi.spyOn(h.fixture.cas, "put");
    await expect(h.store.importLegacy(scope)).rejects.toThrow("ID가 충돌");
    expect(h.fixture.current(scope).raw).toBe(before); expect(JSON.stringify(imported)).toBe(rawOriginal);
    expect(put).not.toHaveBeenCalled(); expect(await h.store.isLegacyImportAvailable(scope)).toBe(true);
    expect((await h.store.get(scope, current.id)).request).toEqual(current.request);
    await expect(h.store.prepare(scope, job())).rejects.toMatchObject({ code: "legacy-check-required" });
    h.manager.dispose();
  });

  it("기존 버전에서 이관한 원장은 확인 필드가 없어도 읽을 수 있고 원본을 중복 이관하지 않는다", async () => {
    const h = harness(); const old = legacy(); h.fixture.readLegacy.mockResolvedValue([old]);
    await h.store.importLegacy(scope);
    h.fixture.rewrite(scope, (value) => { delete value.legacyChecked; delete value.legacySourceSignature; for (const record of value.jobs) delete record.legacyRecoverySignature; });
    const before = h.fixture.current(scope).raw; h.fixture.readLegacy.mockClear();
    expect(await h.store.isLegacyImportAvailable(scope)).toBe(false);
    expect((await h.store.get(scope, old.job.id)).request).toEqual(old.job.request);
    expect(await h.store.importLegacy(scope)).toEqual({ imported: 0, found: true });
    expect(h.fixture.current(scope).raw).toBe(before); expect(h.fixture.readLegacy).not.toHaveBeenCalled(); h.manager.dispose();
  });

  it("계정 인증 세대가 확인 중 바뀌면 같은 키로 돌아와도 이전 결과를 어느 원장에도 확정하지 않는다", async () => {
    const h = harness(); const delayed = Promise.withResolvers<unknown[] | null>(); h.fixture.readLegacy.mockReturnValue(delayed.promise);
    await h.manager.initialize(); const importing = h.manager.importLegacy(); const rejected = expect(importing).rejects.toThrow();
    await vi.waitFor(() => expect(h.fixture.readLegacy).toHaveBeenCalledOnce());
    auth.generation += 1; auth.generation += 1; delayed.resolve([legacy()]); await rejected;
    expect(h.fixture.values.has(h.fixture.currentKey(scope))).toBe(false);
    expect(await h.manager.start({ ...job().request, costConfirmed: true })).toBeNull(); expect(h.submit).not.toHaveBeenCalled();
    expect(h.manager.getSnapshot().ready).toBe(false); h.manager.dispose();
  });

  it("현재 64개 원장을 자동 축출하지 않고 이전 원본 확인을 다시 시도할 수 있게 남긴다", async () => {
    const h = harness(); const current = await previousCurrent(h);
    await h.store.update(scope, current.id, { state: "failed", updatedAt: current.updatedAt });
    h.fixture.rewrite(scope, (value) => {
      const original = value.jobs[0]; if (!original) throw new Error("fixture 누락");
      value.jobs = Array.from({ length: 64 }, () => ({ ...original, job: { ...original.job, id: job().id } }));
    });
    const old = legacy(); const before = h.fixture.current(scope).raw; h.fixture.readLegacy.mockResolvedValue([old]);
    await expect(h.store.importLegacy(scope)).rejects.toThrow("보관 한도");
    expect(h.fixture.current(scope).raw).toBe(before); expect(await h.store.list(scope)).toHaveLength(64);
    expect(await h.store.isLegacyImportAvailable(scope)).toBe(true); expect(old.job.state).toBe("submission-unknown"); h.manager.dispose();
  });

  it("캐시된 개방 실패는 명시 재시도로만 풀고 재시도만으로 이전 확인이나 접수를 수행하지 않는다", async () => {
    const h = harness(); let retried = false;
    const retry = vi.spyOn(databaseRuntime, "retryFailedStudioLocalDatabaseOpen").mockImplementation(async () => { retried = true; return true; });
    const read = h.fixture.kv.get.getMockImplementation(); if (!read) throw new Error("fixture 누락");
    h.fixture.kv.get.mockImplementation(async (key) => { if (!retried) throw new Error("cached open failure"); return read(key); });
    await h.manager.initialize(); expect(h.manager.getSnapshot().ready).toBe(false); expect(retry).not.toHaveBeenCalled();
    await h.manager.retryInitialize();
    expect(retry).toHaveBeenCalledOnce(); expect(h.manager.getSnapshot()).toMatchObject({ ready: true, legacyImportAvailable: true });
    expect(h.fixture.readLegacy).not.toHaveBeenCalled(); expect(h.submit).not.toHaveBeenCalled(); h.manager.dispose();
  });
});
