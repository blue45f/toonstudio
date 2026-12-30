// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createGeneratedVideoProjectRepository } from "../generative/generated-video-project-storage";
import { generatedVideoProjectScopeKey } from "../generative/generated-video-project";
import { clearPlotrMemoryStoreForTest, createEmptyPlotrDocument, loadPlotrDocument, plotrStorageKey, savePlotrDocument, stageNewPlotrDocument } from "../planning/story-beats/story-beat-device-store";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { BACKUP_SCOPE, BACKUP_VIDEO_SOURCE, backupAudio, backupVideo } from "./personal-cloud-backup-test-fixtures";

const storyDisk = vi.hoisted(() => ({ values: new Map<string, string>(), writes: 0, fail: false, corruptReadback: false, hold: null as Promise<void> | null }));
vi.mock("../planning/studio-planning-document-store", () => ({
  withPlanningDocument: async (_namespace: string, key: string, run: (store: StudioAsyncKeyValueStore, raw: string | null) => Promise<unknown>) => run({
    get: async (name) => storyDisk.values.get(name) ?? null,
    set: async (name, raw) => {
      storyDisk.writes += 1; if (storyDisk.hold) await storyDisk.hold;
      if (storyDisk.fail) throw new DOMException("OPFS quota full", "QuotaExceededError");
      storyDisk.values.set(name, storyDisk.corruptReadback ? "corrupt readback bytes" : raw);
    },
    delete: async (name) => { storyDisk.values.delete(name); },
  }, storyDisk.values.get(key) ?? null),
}));
const NativeTextEncoder = globalThis.TextEncoder;
beforeEach(() => {
  storyDisk.values.clear(); storyDisk.writes = 0; storyDisk.fail = false; storyDisk.corruptReadback = false; storyDisk.hold = null;
  sessionStorage.clear(); localStorage.clear(); clearPlotrMemoryStoreForTest();
  vi.stubGlobal("TextEncoder", class {
    readonly encoding = "utf-8";
    encode(input = "") { return Uint8Array.from(new NativeTextEncoder().encode(input)); }
    encodeInto(input: string, destination: Uint8Array) { return new NativeTextEncoder().encodeInto(input, destination); }
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function deferred() { let resolve: () => void = () => undefined; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; }
function videoHarness() {
  const values = new Map<string, string>(); const get = vi.fn(async (key: string) => values.get(key) ?? null);
  const remove = vi.fn(async (key: string) => { values.delete(key); });
  const kv = { get, set: async (key: string, raw: string) => { values.set(key, raw); }, delete: remove };
  const fs = createStudioOpfsMemoryFileSystem(); const cas = createStudioOpfsAssetStore({ fs });
  const repository = createGeneratedVideoProjectRepository({ acquireMetadata: async () => kv, acquireAssets: async () => cas,
    probeVideo: async () => BACKUP_VIDEO_SOURCE, decodeAudio: async (file) => backupAudio(file) });
  return { values, get, remove, cas, repository };
}
async function discard(h: ReturnType<typeof videoHarness>, scope: typeof BACKUP_SCOPE, revision: string) {
  if (!h.repository.discardImport) throw new Error("discard API missing"); await h.repository.discardImport(scope, revision);
}

describe("새 프로젝트 복원 staging의 실제 원본 보존", () => {
  it("없는 원고 키에만 저장하고 rollback은 정확히 새 원문만 회수한다", async () => {
    const existing = createEmptyPlotrDocument("existing"); await savePlotrDocument(existing);
    const previous = storyDisk.values.get(plotrStorageKey("existing"));
    const staged = await stageNewPlotrDocument(createEmptyPlotrDocument("new"), () => true);
    expect((await loadPlotrDocument("new")).projectId).toBe("new");
    await staged.rollback(); expect(storyDisk.values.has(plotrStorageKey("new"))).toBe(false);
    expect(storyDisk.values.get(plotrStorageKey("existing"))).toBe(previous);
    await expect(stageNewPlotrDocument(existing, () => true)).rejects.toThrow(/기존/u);
    expect(storyDisk.values.get(plotrStorageKey("existing"))).toBe(previous);
  });
  it("실제 쓰기 대기 중 계정 변경이면 새 원문을 회수하고 기존 프로젝트는 그대로 둔다", async () => {
    const old = "old untouched bytes"; storyDisk.values.set(plotrStorageKey("existing"), old);
    const gate = deferred(); storyDisk.hold = gate.promise; let current = true;
    const writing = stageNewPlotrDocument(createEmptyPlotrDocument("new"), () => current);
    const rejected = expect(writing).rejects.toThrow(/계정/u);
    await vi.waitFor(() => expect(storyDisk.writes).toBe(1)); current = false; gate.resolve(); await rejected;
    expect(storyDisk.values.has(plotrStorageKey("new"))).toBe(false); expect(storyDisk.values.get(plotrStorageKey("existing"))).toBe(old);
  });
  it("quota·readback 손상은 완료로 표시하지 않고 손상 원문과 새 편집을 지우지 않는다", async () => {
    storyDisk.fail = true; await expect(stageNewPlotrDocument(createEmptyPlotrDocument("quota"), () => true)).rejects.toThrow("OPFS quota full");
    storyDisk.fail = false; storyDisk.corruptReadback = true;
    await expect(stageNewPlotrDocument(createEmptyPlotrDocument("broken"), () => true)).rejects.toThrow(/다시 읽어/u);
    expect(storyDisk.values.get(plotrStorageKey("broken"))).toBe("corrupt readback bytes"); storyDisk.corruptReadback = false;
    const staged = await stageNewPlotrDocument(createEmptyPlotrDocument("new"), () => true);
    await savePlotrDocument({ ...staged.document, rawScript: "새 편집 보존" });
    await expect(staged.rollback()).rejects.toThrow(/기존/u);
    expect((await loadPlotrDocument("new")).rawScript).toBe("새 편집 보존");
  });
  it("새 영상 rollback은 다른 프로젝트가 참조하는 같은 CAS 원본을 삭제하지 않는다", async () => {
    const h = videoHarness(); const value = backupVideo().value;
    const oldScope = { ownerId: "old-account", projectId: "old-project" }; await h.repository.save(oldScope, value, { expectedRevision: null });
    const restored = await h.repository.save(BACKUP_SCOPE, value, { expectedRevision: null }); const before = await h.cas.list();
    await discard(h, BACKUP_SCOPE, restored.revision); await h.cas.sweep({ graceMs: 0 });
    expect(await h.repository.load(BACKUP_SCOPE)).toBeNull(); expect(await h.cas.list()).toHaveLength(before.length);
    expect((await h.repository.load(oldScope))?.value.clips).toHaveLength(2);
  });
  it("추가 편집 세대나 삭제 readback 실패가 있으면 video pointer와 보관 참조를 유지한다", async () => {
    const h = videoHarness(); const first = await h.repository.save(BACKUP_SCOPE, backupVideo().value, { expectedRevision: null });
    const second = await h.repository.save(BACKUP_SCOPE, { ...backupVideo().value, includeAudio: false }, { expectedRevision: first.revision });
    await expect(discard(h, BACKUP_SCOPE, first.revision)).rejects.toMatchObject({ code: "conflict" });
    await expect(discard(h, BACKUP_SCOPE, second.revision)).rejects.toMatchObject({ code: "conflict" });
    expect((await h.repository.load(BACKUP_SCOPE))?.revision).toBe(second.revision);
    const newScope = { ownerId: "new-account", projectId: "new-project" }; const receipt = await h.repository.save(newScope, backupVideo().value, { expectedRevision: null });
    h.remove.mockImplementationOnce(async () => undefined);
    await expect(discard(h, newScope, receipt.revision)).rejects.toMatchObject({ code: "write-unverified" });
    const owner = `studio-generated-video-projects:${generatedVideoProjectScopeKey(newScope)}`;
    expect((await h.cas.ownerRefs(owner)).length).toBeGreaterThan(0); expect((await h.repository.load(newScope))?.revision).toBe(receipt.revision);
  });
});
