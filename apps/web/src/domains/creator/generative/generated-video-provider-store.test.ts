// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import type { GeneratedVideoProviderJob } from "./generated-video-provider";
import { createGeneratedVideoProviderRepository } from "./generated-video-provider-store";

const scope = JSON.stringify(["owner", "project", "fal:unit-key-fingerprint"]);
function job(): GeneratedVideoProviderJob {
  return { id: "11111111-1111-4111-8111-111111111111", scope, engine: "veo", prompt: "카메라 이동", fingerprint: "a".repeat(64), durationSec: 6, generateAudio: false, aspect: "16:9", state: "queued", providerRequestId: "request-one", createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z" };
}
function video(): Blob { return new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])], { type: "video/webm" }); }
function harness() {
  const values = new Map<string, string>(); const set = vi.fn(async (key: string, value: string) => { values.set(key, value); });
  const kv = { get: async (key: string) => values.get(key) ?? null, set, delete: async (key: string) => { values.delete(key); } };
  const fs = createStudioOpfsMemoryFileSystem(); const cas = createStudioOpfsAssetStore({ fs });
  const options = { acquireMetadata: async () => kv, acquireAssets: async () => cas };
  return { values, set, fs, cas, options, repository: createGeneratedVideoProviderRepository(options) };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("영상 공급자 원장의 상태·원본 보존", () => {
  it("다른 탭의 늦은 running/cancel 요청은 완료 상태와 검증된 원본을 제거하지 않는다", async () => {
    const h = harness(); const queued = job(); await h.repository.upsert(scope, queued);
    const artifact = await h.repository.saveArtifact(scope, queued.id, video());
    await h.repository.upsert(scope, { ...queued, state: "completed", artifact });
    const otherTab = createGeneratedVideoProviderRepository(h.options);
    for (const state of ["running", "cancel-requested", "failed"] as const) {
      await Promise.allSettled([otherTab.upsert(scope, { ...queued, state })]);
      expect(await h.repository.list(scope)).toEqual([{ ...queued, state: "completed", artifact }]);
    }
    const [completed] = await h.repository.list(scope); if (!completed) throw new Error("fixture 누락");
    await h.cas.sweep({ graceMs: 0 });
    expect(new Uint8Array(await (await h.repository.loadArtifact(completed)).arrayBuffer())).toEqual(new Uint8Array(await video().arrayBuffer()));
  });

  it("확정 취소와 실행 중 상태는 늦은 대기 응답으로 되돌아가지 않는다", async () => {
    const h = harness(); const queued = job(); await h.repository.upsert(scope, { ...queued, state: "running" });
    await Promise.allSettled([h.repository.upsert(scope, queued)]);
    expect((await h.repository.list(scope))[0]?.state).toBe("running");
    await h.repository.upsert(scope, { ...queued, state: "cancelled" });
    await Promise.allSettled([h.repository.upsert(scope, { ...queued, state: "running" })]);
    expect((await h.repository.list(scope))[0]?.state).toBe("cancelled");
  });

  it("작업 범위·엔진·입력·공급자 요청 ID를 바꿔 기존 원장을 재사용할 수 없다", async () => {
    const h = harness(); const queued = job(); await h.repository.upsert(scope, queued);
    for (const patch of [{ scope: "another-project" }, { engine: "kling" as const }, { fingerprint: "b".repeat(64) }, { providerRequestId: "other-request" }]) {
      await expect(h.repository.upsert(scope, { ...queued, ...patch })).rejects.toThrow();
    }
    expect(await h.repository.list(scope)).toEqual([queued]);
    expect(await h.repository.list(JSON.stringify(["another-owner", "project", "fal:unit-key-fingerprint"]))).toEqual([]);
  });

  it("저장 공간 부족·응답 유실을 구분하고 손상된 원장을 빈 목록으로 덮지 않는다", async () => {
    const h = harness(); const queued = job(); await h.repository.upsert(scope, queued);
    h.set.mockRejectedValueOnce(new DOMException("저장 공간 부족", "QuotaExceededError"));
    await expect(h.repository.upsert(scope, { ...queued, state: "running" })).rejects.toThrow("저장 공간 부족");
    expect(await h.repository.list(scope)).toEqual([queued]);
    h.set.mockImplementationOnce(async (key, value) => { h.values.set(key, value); throw new Error("응답 유실"); });
    await h.repository.upsert(scope, { ...queued, state: "running" });
    expect((await h.repository.list(scope))[0]?.state).toBe("running");
    const key = [...h.values.keys()][0]; if (!key) throw new Error("fixture 누락"); h.values.set(key, "{damaged");
    const count = h.set.mock.calls.length;
    await expect(h.repository.upsert(scope, queued)).rejects.toThrow(); expect(h.set).toHaveBeenCalledTimes(count); expect(h.values.get(key)).toBe("{damaged");
  });

  it("실제 CAS 바이트가 없거나 손상되면 완료 원본을 반환하지 않는다", async () => {
    const h = harness(); const queued = job(); await h.repository.upsert(scope, queued);
    const artifact = await h.repository.saveArtifact(scope, queued.id, video()); const completed = { ...queued, state: "completed" as const, artifact };
    await h.repository.upsert(scope, completed);
    const [stored] = await h.cas.list(); if (!stored) throw new Error("fixture 누락"); await h.fs.remove(stored.path);
    await expect(h.repository.loadArtifact(completed)).rejects.toThrow();
    expect(await h.repository.list(scope)).toEqual([completed]);
  });
});
