// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCreativeJobStore, type CreativeJob } from "./creative-job-store";
import { creativeRequestFingerprint } from "./creative-provider";
import { creativeJobStorageFixture } from "./test-fixtures/creative-job-storage";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
const scope = JSON.stringify(["legacy-owner", "project", "fal:" + "a".repeat(64)]);
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO3+X2kAAAAASUVORK5CYII=";
function record(completed = false) {
  const job: CreativeJob = { id: "00000000-0000-4000-8000-000000000001", operation: "image-edit", prompt: "원본 보존",
    state: completed ? "completed" : "submission-unknown", artifactCount: completed ? 1 : 0,
    ...(completed ? { providerRequestId: "accepted-request" } : {}), createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
    request: { operation: "image-edit", prompt: "원본 보존", costConfirmed: false,
      references: [{ id: "original", name: "original.png", kind: "image", role: "source", dataUrl: "data:image/png;base64," + png }] } };
  const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
  const artifacts = completed ? [{ kind: "image" as const, name: "retained.png", blob: new Blob([bytes], { type: "image/png" }), sha256: createHash("sha256").update(bytes).digest("hex") }] : [];
  return { version: 1, key: JSON.stringify([scope, job.id]), scope, fingerprint: creativeRequestFingerprint(job.request), job, artifacts };
}
function harness() { const h = creativeJobStorageFixture(); return { ...h, store: createCreativeJobStore(h.options) }; }
afterEach(() => { vi.restoreAllMocks(); });

describe("명시적인 이전 제작 원장 가져오기", () => {
  it("일반 조회는 이전 DB를 열지 않고 가져오기만 정확한 범위를 두 번 확인한다", async () => {
    const h = harness(); const old = record(); h.readLegacy.mockResolvedValue([old]);
    expect(await h.store.list(scope)).toEqual([]); expect(await h.store.isLegacyImportAvailable(scope)).toBe(true);
    expect(h.readLegacy).not.toHaveBeenCalled();
    expect(await h.store.importLegacy(scope)).toEqual({ imported: 1, found: true });
    expect(h.readLegacy).toHaveBeenCalledTimes(2); expect(h.readLegacy.mock.calls.every(([selected]) => selected === scope)).toBe(true);
    expect((await h.store.get(scope, old.job.id)).request).toEqual(old.job.request);
    expect((await h.store.list(scope))[0]?.state).toBe("submission-unknown");
    expect(h.current(scope).value.legacyImported).toBe(true); expect(old.job.request.costConfirmed).toBe(false);
  });

  it("완료 파일을 검증해 CAS로 옮기고 삭제 뒤에는 이전 기록을 되살리지 않는다", async () => {
    const h = harness(); const old = record(true); h.readLegacy.mockResolvedValue([old]);
    await h.store.importLegacy(scope);
    const outputs = await h.store.getArtifacts(scope, old.job.id);
    const first = outputs[0]; if (!first) throw new Error("fixture 누락");
    expect(new Uint8Array(await first.blob.arrayBuffer())).toEqual(Uint8Array.from(atob(png), (character) => character.charCodeAt(0)));
    await h.store.remove(scope, old.job.id); expect(await h.store.list(scope)).toEqual([]);
    expect(await h.store.isLegacyImportAvailable(scope)).toBe(false);
    expect(await h.store.importLegacy(scope)).toEqual({ imported: 0, found: true }); expect(h.readLegacy).toHaveBeenCalledTimes(2);
    expect(old.artifacts[0]?.blob.size).toBeGreaterThan(0);
  });

  it("다른 계정·잘못된 fingerprint·손상된 파일은 일부만 가져오지 않고 모두 보존한다", async () => {
    const h = harness(); const original = record(true); const put = vi.spyOn(h.cas, "put");
    for (const corrupted of [
      { ...original, scope: JSON.stringify(["other-owner", "project", "fal:" + "a".repeat(64)]) },
      { ...original, fingerprint: "0".repeat(64) },
      { ...original, artifacts: original.artifacts.map((artifact) => ({ ...artifact, sha256: "0".repeat(64) })) },
    ]) {
      h.readLegacy.mockResolvedValue([corrupted]); await expect(h.store.importLegacy(scope)).rejects.toThrow();
      expect(h.values.has(h.currentKey(scope))).toBe(false); expect(await h.store.list(scope)).toEqual([]);
    }
    expect(put).not.toHaveBeenCalled();
  });

  it("가져오는 동안 이전 탭이 원본 이름만 바꿔도 현재 포인터를 만들지 않는다", async () => {
    const h = harness(); const original = record(); const changed = record();
    changed.job = { ...changed.job, request: { ...changed.job.request, references: changed.job.request.references.map((reference) => ({ ...reference, name: "changed.png" })) } };
    h.readLegacy.mockResolvedValueOnce([original]).mockResolvedValueOnce([changed]);
    await expect(h.store.importLegacy(scope)).rejects.toMatchObject({ code: "conflict" });
    expect(h.values.has(h.currentKey(scope))).toBe(false); expect(await h.store.list(scope)).toEqual([]);
  });

  it("원본 복사 중 계정 취소가 오면 기존 DB를 건드리지 않고 현재 포인터를 만들지 않는다", async () => {
    const h = harness(); h.readLegacy.mockResolvedValue([record()]); const controller = new AbortController();
    const put = h.cas.put.bind(h.cas);
    vi.spyOn(h.cas, "put").mockImplementationOnce(async (bytes, options) => { const result = await put(bytes, options); controller.abort(); return result; });
    await expect(h.store.importLegacy(scope, Object.assign(() => true, { signal: controller.signal }))).rejects.toMatchObject({ name: "AbortError" });
    expect(h.values.has(h.currentKey(scope))).toBe(false); expect(h.readLegacy).toHaveBeenCalledTimes(1);
  });

  it("가져오기 메타데이터 저장 실패는 다시 시도할 수 있고 파일 삭제를 시도하지 않는다", async () => {
    const h = harness(); h.readLegacy.mockResolvedValue([record(true)]); const remove = vi.spyOn(h.cas, "delete");
    h.kv.compareAndSet.mockRejectedValueOnce(new DOMException("quota", "QuotaExceededError"));
    await expect(h.store.importLegacy(scope)).rejects.toThrow("quota"); expect(await h.store.isLegacyImportAvailable(scope)).toBe(true);
    expect(await h.store.importLegacy(scope)).toEqual({ imported: 1, found: true }); expect(remove).not.toHaveBeenCalled();
  });

  it("두 탭의 동시 가져오기는 한 번만 확정한다", async () => {
    const h = harness(); h.readLegacy.mockResolvedValue([record()]); const second = createCreativeJobStore(h.options);
    const results = await Promise.allSettled([h.store.importLegacy(scope), second.importLegacy(scope)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(results.flatMap((result) => result.status === "fulfilled" ? [result.value.imported] : []).sort()).toEqual([0, 1]);
    expect(await h.store.list(scope)).toHaveLength(1); expect(h.readLegacy).toHaveBeenCalledTimes(2);
  });
});
