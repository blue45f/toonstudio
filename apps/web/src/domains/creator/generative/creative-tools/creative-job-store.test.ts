// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCreativeJobStore, type CreativeJob } from "./creative-job-store";
import type { CreativeArtifact } from "./creative-provider-schema";
import { creativeJobStorageFixture } from "./test-fixtures/creative-job-storage";
import { CREATIVE_JOB_NAMESPACE, creativeJobScopeKey } from "./creative-job-storage-model";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO3+X2kAAAAASUVORK5CYII=";
const scope = JSON.stringify(["owner", "project", "fal:" + "a".repeat(64)]);
const otherScope = JSON.stringify(["other-owner", "project", "fal:" + "a".repeat(64)]);
let sequence = 0;
function id() { return "00000000-0000-4000-8000-" + String(++sequence).padStart(12, "0"); }
function job(): CreativeJob {
  return {
    id: id(), operation: "image-edit", prompt: "원본의 색을 정리",
    request: { operation: "image-edit", prompt: "원본의 색을 정리", costConfirmed: false,
      references: [{ id: "original", name: "original.png", kind: "image", role: "source", dataUrl: "data:image/png;base64," + png }] },
    state: "prepared", createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z", artifactCount: 0,
  };
}
function artifact(): CreativeArtifact {
  return { blob: new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], { type: "image/png" }), name: "result.png", kind: "image" };
}
async function harness() {
  const h = creativeJobStorageFixture();
  const store = createCreativeJobStore(h.options);
  await store.importLegacy(scope); h.readLegacy.mockClear(); h.kv.compareAndSet.mockClear();
  return { ...h, store };
}
async function accepted(h: Awaited<ReturnType<typeof harness>>) {
  const original = job();
  await h.store.prepare(scope, original);
  await h.store.update(scope, original.id, { state: "submission-unknown", updatedAt: original.updatedAt });
  return h.store.update(scope, original.id, { state: "queued", providerRequestId: "request-" + original.id, updatedAt: original.updatedAt });
}
afterEach(() => { vi.restoreAllMocks(); });

describe("창작 작업의 원본과 원자 저장", () => {
  it("목록과 상태 조회는 원본을 읽지 않고 유료 입력을 열 때만 실제 CAS 원본을 검증한다", async () => {
    const h = await harness(); const original = job(); await h.store.prepare(scope, original);
    const read = vi.spyOn(h.cas, "get"); read.mockClear();
    const summaries = await h.store.list(scope);
    expect(summaries[0]).not.toHaveProperty("request"); expect(summaries[0]).not.toHaveProperty("dataUrl");
    expect(await h.store.getSummary(scope, original.id)).toEqual(summaries[0]); expect(read).not.toHaveBeenCalled();
    await h.store.update(scope, original.id, { state: "submission-unknown", updatedAt: original.updatedAt });
    expect(read).not.toHaveBeenCalled();
    expect([...h.values.values()].join("")).not.toContain(png);
    expect((await h.store.get(scope, original.id)).request).toEqual(original.request); expect(read).toHaveBeenCalledWith(expect.any(String), { verify: true });
  });

  it("동일 바이트의 base64 패딩 표기도 보존해 기존 요청 fingerprint를 바꾸지 않는다", async () => {
    const h = await harness(); const original = job();
    const reference = original.request.references[0]; if (!reference) throw new Error("fixture 누락");
    const encoded = reference.dataUrl.replace(/I=$/u, "J=");
    expect(atob(encoded.slice(encoded.indexOf(",") + 1))).toBe(atob(png));
    const captured = { ...original, request: { ...original.request, references: [{ ...reference, dataUrl: encoded }] } };
    await h.store.prepare(scope, captured);
    expect((await h.store.get(scope, original.id)).request.references[0]?.dataUrl).toBe(encoded);
  });

  it("공용 CAS에 일반 바이너리로 먼저 저장한 동일 원본도 검증한 MIME으로 입력과 결과를 복원한다", async () => {
    const h = await harness(); const original = job(); const bytes = new Uint8Array(await artifact().blob.arrayBuffer());
    const shared = await h.cas.put(bytes);
    expect(shared.ref.mime).toBe("application/octet-stream");
    await h.store.prepare(scope, original);
    expect((await h.store.get(scope, original.id)).request).toEqual(original.request);
    await h.store.update(scope, original.id, { state: "submission-unknown", updatedAt: original.updatedAt });
    await h.store.update(scope, original.id, { state: "queued", providerRequestId: "deduped-source", updatedAt: original.updatedAt });
    await h.store.complete(scope, original.id, [artifact()]);
    const record = h.current(scope).value.jobs[0];
    expect(record?.job.request.references[0]?.ref).toEqual({ hash: shared.ref.hash, bytes: bytes.length, mime: "image/png" });
    expect(record?.artifacts[0]?.ref).toEqual({ hash: shared.ref.hash, bytes: bytes.length, mime: "image/png" });
    const [saved] = await h.store.getArtifacts(scope, original.id); if (!saved) throw new Error("fixture 누락");
    expect(saved.blob.type).toBe("image/png"); expect(new Uint8Array(await saved.blob.arrayBuffer())).toEqual(bytes);
    expect((await h.cas.stat(shared.ref.hash))?.mime).toBe("application/octet-stream");
    expect(await h.cas.list()).toHaveLength(1);
  });

  it("put 검증과 pin 사이 실제 sweep이 새 결과를 회수하면 head를 발행하지 않고 이전 원본을 보존한다", async () => {
    const h = await harness(); const queued = await accepted(h); const before = h.current(scope);
    const bytes = new Uint8Array([...new Uint8Array(await artifact().blob.arrayBuffer()), 1]);
    const hash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    const read = vi.spyOn(h.cas, "get"); const originalPin = h.cas.setOwnerRefs.bind(h.cas);
    h.kv.compareAndSet.mockClear();
    vi.spyOn(h.cas, "setOwnerRefs").mockImplementationOnce(async (owner, hashes) => {
      expect(read).toHaveBeenCalledWith(hash, { verify: true });
      const swept = await h.cas.sweep({ graceMs: 0 });
      expect(swept.removed.map((entry) => entry.hash)).toEqual([hash]);
      return originalPin(owner, hashes);
    });
    const output = { ...artifact(), blob: new Blob([bytes], { type: "image/png" }) };
    await expect(h.store.complete(scope, queued.id, [output])).rejects.toMatchObject({ code: "corrupt" });
    expect(h.values.get(h.currentKey(scope))).toBe(before.raw); expect(h.kv.compareAndSet).not.toHaveBeenCalled();
    expect(await h.cas.get(hash, { verify: true })).toBeNull();
    expect((await h.store.get(scope, queued.id)).request.references[0]?.dataUrl).toBe("data:image/png;base64," + png);
    expect((await h.store.getSummary(scope, queued.id)).state).toBe("queued");
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
  });

  it("원자 head 저장의 응답이 유실돼도 읽어 확인한 준비 기록을 실패로 보고하지 않는다", async () => {
    const h = await harness(); const original = job();
    const write = h.kv.compareAndSet.getMockImplementation(); if (!write) throw new Error("fixture 누락");
    let lost = false;
    h.kv.compareAndSet.mockImplementation(async (key, expected, next) => {
      const committed = await write(key, expected, next);
      if (key.startsWith("current:") && !lost) { lost = true; throw new Error("ack lost"); }
      return committed;
    });
    expect((await h.store.prepare(scope, original)).id).toBe(original.id);
    expect(await h.store.list(scope)).toHaveLength(1);
  });

  it("외부 head 경합은 새 결과로 덮지 않고 경쟁 탭의 마지막 포인터를 보존한다", async () => {
    const h = await harness(); const queued = await accepted(h); const earlier = h.current(scope).raw;
    await h.store.update(scope, queued.id, { state: "running", updatedAt: queued.updatedAt });
    const write = h.kv.compareAndSet.getMockImplementation(); if (!write) throw new Error("fixture 누락");
    h.kv.compareAndSet.mockImplementation(async (key, expected, next) => {
      if (key === h.currentKey(scope)) { h.values.set(key, earlier); return false; }
      return write(key, expected, next);
    });
    await expect(h.store.complete(scope, queued.id, [artifact()])).rejects.toMatchObject({ code: "conflict" });
    expect(h.values.get(h.currentKey(scope))).toBe(earlier); expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
  });

  it("커밋 이후 정리 실패는 저장 성공을 유지하며 공유 원본을 강제로 지우지 않는다", async () => {
    const h = await harness(); const queued = await accepted(h); const deleteAsset = vi.spyOn(h.cas, "delete");
    h.kv.delete.mockRejectedValueOnce(new Error("cleanup unavailable"));
    expect((await h.store.complete(scope, queued.id, [artifact()])).state).toBe("completed");
    expect(h.store.cleanupPending(scope)).toBe(true); expect(await h.store.getArtifacts(scope, queued.id)).toHaveLength(1);
    await h.store.remove(scope, queued.id); expect(h.store.cleanupPending(scope)).toBe(false);
    expect(deleteAsset).not.toHaveBeenCalled(); expect(await h.cas.list()).toHaveLength(1);
    expect(await h.store.isLegacyImportAvailable(scope)).toBe(false);
    expect(await h.store.importLegacy(scope)).toEqual({ imported: 0, found: false }); expect(h.readLegacy).not.toHaveBeenCalled();
  });

  it("커밋 확인 뒤 외부 writer가 바꾼 head와 새 원본 pin은 정리하지 않고 성공 결과를 유지한다", async () => {
    const h = await harness(); const queued = await accepted(h);
    const nextBytes = new Uint8Array([...new Uint8Array(await artifact().blob.arrayBuffer()), 1]);
    const additional = await h.cas.put(nextBytes, { mime: "image/png" });
    const owner = CREATIVE_JOB_NAMESPACE + ":" + creativeJobScopeKey(scope);
    const compare = h.kv.compareAndSet.getMockImplementation(); if (!compare) throw new Error("fixture 누락");
    let committed = false; let injected = false; let externalHead = "";
    h.kv.delete.mockClear();
    h.kv.compareAndSet.mockImplementation(async (key, expected, next) => {
      const result = await compare(key, expected, next); if (key === h.currentKey(scope) && result) committed = true; return result;
    });
    h.kv.get.mockImplementation(async (key) => {
      const read = h.values.get(key) ?? null;
      if (key === h.currentKey(scope) && committed && !injected) {
        injected = true; const own = h.current(scope); const revision = "20000000-0000-4000-8000-000000000001";
        const value = { ...own.value, revision, jobs: own.value.jobs.map((record) => ({ ...record,
          artifacts: record.artifacts.map((artifact) => ({ ...artifact, ref: additional.ref })) })) };
        const raw = JSON.stringify(value);
        h.values.set("revision:" + creativeJobScopeKey(scope) + ":" + revision, raw);
        await h.cas.setOwnerRefs(owner, [...await h.cas.ownerRefs(owner), additional.ref.hash]);
        externalHead = JSON.stringify({ ...own.head, revision, previousRevision: own.head.revision, digest: createHash("sha256").update(raw).digest("hex") });
        h.values.set(key, externalHead);
      }
      return read;
    });
    expect((await h.store.complete(scope, queued.id, [artifact()])).state).toBe("completed");
    expect(h.values.get(h.currentKey(scope))).toBe(externalHead);
    expect(await h.cas.ownerRefs(owner)).toContain(additional.ref.hash);
    expect(h.kv.delete).not.toHaveBeenCalled(); expect(h.store.cleanupPending(scope)).toBe(true);
    const outputs = await h.store.getArtifacts(scope, queued.id); const first = outputs[0]; if (!first) throw new Error("fixture 누락");
    expect(new Uint8Array(await first.blob.arrayBuffer())).toEqual(nextBytes);
  });

  it("입력 원본이 손상돼도 메타데이터를 지우지 않고 실제 입력 복원만 거부한다", async () => {
    const h = await harness(); const original = job(); await h.store.prepare(scope, original);
    const ref = h.current(scope).value.jobs[0]?.job.request.references[0]?.ref; if (!ref) throw new Error("fixture 누락");
    const entry = await h.cas.stat(ref.hash); if (!entry) throw new Error("fixture 누락");
    await h.fs.write(entry.path, new Uint8Array([1, 2, 3]));
    expect(await h.store.list(scope)).toHaveLength(1);
    await expect(h.store.get(scope, original.id)).rejects.toThrow();
    expect((await h.store.getSummary(scope, original.id)).state).toBe("prepared");
  });

  it("기존 기록이 많거나 결과 예약 공간이 부족하면 새 원본을 쓰기 전에 접수를 거절한다", async () => {
    const h = await harness(); const queued = await accepted(h); await h.store.complete(scope, queued.id, [artifact()]);
    const saved = h.current(scope).value.jobs[0]; if (!saved) throw new Error("fixture 누락");
    h.rewrite(scope, (value) => { value.jobs = Array.from({ length: 64 }, (_, index) => ({ ...saved,
      job: { ...saved.job, id: "10000000-0000-4000-8000-" + String(index).padStart(12, "0"), providerRequestId: "history-" + index } })); });
    const put = vi.spyOn(h.cas, "put");
    await expect(h.store.prepare(scope, job())).rejects.toThrow("보관 한도"); expect(put).not.toHaveBeenCalled();
    h.rewrite(scope, (value) => { value.jobs = value.jobs.slice(0, 3).map((record) => ({ ...record,
      artifacts: record.artifacts.map((artifact) => ({ ...artifact, ref: { ...artifact.ref, bytes: 128 * 1024 * 1024 } })) })); });
    await expect(h.store.prepare(scope, job())).rejects.toThrow("완료 원본까지"); expect(put).not.toHaveBeenCalled();
  });

  it("다른 저장소 인스턴스에서 원본을 복구하되 비용 확인은 재사용하지 않는다", async () => {
    const h = await harness(); const original = job();
    await h.store.prepare(scope, original);
    const reopened = createCreativeJobStore(h.options);
    const saved = await reopened.get(scope, original.id);
    expect(saved.request.references).toEqual(original.request.references);
    expect(saved.request.costConfirmed).toBe(false);
    await expect(h.store.prepare(otherScope, { ...job(), request: { ...original.request, costConfirmed: true } })).rejects.toThrow();
    expect(await h.store.list(otherScope)).toEqual([]);
    await reopened.close(); await h.store.close();
  });

  it("동시에 접수하는 두 탭에서도 같은 입력을 하나만 준비한다", async () => {
    const h = await harness(); const second = createCreativeJobStore(h.options);
    const outcomes = await Promise.allSettled([h.store.prepare(scope, job()), second.prepare(scope, job())]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(await h.store.list(scope)).toHaveLength(1);
    await second.close(); await h.store.close();
  });

  it("완료 저장의 공간 부족은 파일과 상태를 함께 롤백한다", async () => {
    const h = await harness(); const queued = await accepted(h);
    h.kv.compareAndSet.mockRejectedValueOnce(new DOMException("quota", "QuotaExceededError"));
    await expect(h.store.complete(scope, queued.id, [artifact()])).rejects.toThrow("quota");
    expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    expect((await h.store.get(scope, queued.id)).artifactCount).toBe(0);
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    vi.restoreAllMocks();
    await h.store.complete(scope, queued.id, [artifact()]);
    const saved = await h.store.getArtifacts(scope, queued.id);
    expect(saved).toHaveLength(1);
    const first = saved[0]; if (!first) throw new Error("fixture 누락");
    expect(new Uint8Array(await first.blob.arrayBuffer())).toEqual(new Uint8Array(await artifact().blob.arrayBuffer()));
    await h.store.close();
  });

  it("빈 파일·위장 MIME·작업과 다른 출력은 완료 상태로 등록할 수 없다", async () => {
    const h = await harness(); const queued = await accepted(h);
    for (const output of [
      { blob: new Blob([], { type: "image/png" }), name: "empty.png", kind: "image" as const },
      { blob: new Blob(["<html>error</html>"], { type: "image/png" }), name: "error.png", kind: "image" as const },
      { blob: new Blob([new Uint8Array([26, 69, 223, 163, 1, 2, 3, 4])], { type: "video/webm" }), name: "wrong.webm", kind: "video" as const },
    ]) await expect(h.store.complete(scope, queued.id, [output])).rejects.toThrow();
    await expect(h.store.update(scope, queued.id, { state: "completed", updatedAt: queued.updatedAt })).rejects.toThrow();
    expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    await h.store.close();
  });

  it("늦은 running·cancel 응답은 검증한 완료 원본을 덮지 않는다", async () => {
    const h = await harness(); const queued = await accepted(h);
    await h.store.complete(scope, queued.id, [artifact()]);
    for (const state of ["running", "cancel-requested", "cancelled", "failed"] as const) {
      expect((await h.store.update(scope, queued.id, { state, updatedAt: queued.updatedAt })).state).toBe("completed");
    }
    expect(await h.store.getArtifacts(scope, queued.id)).toHaveLength(1);
    await h.store.close();
  });

  it("확정 취소 뒤 도착한 완료 파일은 새 완료 기록을 만들지 않는다", async () => {
    const h = await harness(); const queued = await accepted(h);
    await h.store.update(scope, queued.id, { state: "cancelled", updatedAt: queued.updatedAt });
    expect((await h.store.complete(scope, queued.id, [artifact()])).state).toBe("cancelled");
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    await h.store.close();
  });

  it("취소 의도·실행 상태·기존 요청 ID를 되돌리지 않는다", async () => {
    const h = await harness(); const queued = await accepted(h);
    await h.store.update(scope, queued.id, { state: "running", updatedAt: queued.updatedAt });
    expect((await h.store.update(scope, queued.id, { state: "queued", updatedAt: queued.updatedAt })).state).toBe("running");
    await h.store.update(scope, queued.id, { state: "cancel-requested", updatedAt: queued.updatedAt });
    expect((await h.store.update(scope, queued.id, { state: "running", updatedAt: queued.updatedAt })).state).toBe("cancel-requested");
    await expect(h.store.update(scope, queued.id, { state: "running", providerRequestId: "different-request", updatedAt: queued.updatedAt })).rejects.toThrow();
    await h.store.close();
  });

  it("취소 의도는 트랜잭션의 최신 준비·접수 상태에 따라 확정하며 미확정 취소를 위조하지 않는다", async () => {
    const h = await harness(); const prepared = job();
    await h.store.prepare(scope, prepared);
    expect((await h.store.cancelIntent(scope, prepared.id)).state).toBe("cancelled");
    const next = job(); await h.store.prepare(scope, next);
    await h.store.update(scope, next.id, { state: "submission-unknown", updatedAt: next.updatedAt });
    await expect(h.store.update(scope, next.id, { state: "cancelled", updatedAt: next.updatedAt })).rejects.toThrow();
    expect((await h.store.cancelIntent(scope, next.id)).state).toBe("cancel-requested");
    await h.store.update(scope, next.id, { state: "queued", providerRequestId: "cancel-receipt", updatedAt: next.updatedAt });
    expect((await h.store.get(scope, next.id)).state).toBe("cancel-requested");
    await h.store.update(scope, next.id, { state: "cancelled", updatedAt: next.updatedAt });
    expect((await h.store.cancelIntent(scope, next.id)).state).toBe("cancelled");
    await h.store.close();
  });

  it("범위가 바뀌거나 다른 계정이면 기존 원장을 수정하지 않는다", async () => {
    const h = await harness(); const queued = await accepted(h);
    await expect(h.store.update(scope, queued.id, { state: "running", updatedAt: queued.updatedAt }, () => false)).rejects.toMatchObject({ name: "AbortError" });
    await expect(h.store.get(otherScope, queued.id)).rejects.toThrow();
    await expect(h.store.complete(otherScope, queued.id, [artifact()])).rejects.toThrow();
    expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    await h.store.close();
  });

  it("손상된 원장을 빈 목록으로 덮어쓰지 않는다", async () => {
    const h = await harness(); await accepted(h);
    const { key } = h.current(scope); const broken = JSON.stringify({ broken: true });
    h.values.set(key, broken);
    await expect(h.store.list(scope)).rejects.toThrow();
    await expect(h.store.prepare(scope, job())).rejects.toThrow();
    expect(h.values.get(key)).toBe(broken);
    await h.store.close();
  });

  it("원본 해시와 파일이 달라지면 내려받기를 거부하고 기록을 남긴다", async () => {
    const h = await harness(); const queued = await accepted(h);
    await h.store.complete(scope, queued.id, [artifact()]);
    h.rewrite(scope, (record) => {
      const artifact = record.jobs[0]?.artifacts[0]; if (!artifact) throw new Error("fixture 누락");
      artifact.ref.hash = "sha256:" + "0".repeat(64);
    });
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    expect((await h.store.get(scope, queued.id)).state).toBe("completed");
    await h.store.close();
  });

  it("트랜잭션 도중 취소 신호가 오면 완료 원본과 상태를 롤백한다", async () => {
    const h = await harness(); const queued = await accepted(h); const controller = new AbortController();
    const original = h.kv.compareAndSet.getMockImplementation(); if (!original) throw new Error("fixture 누락");
    h.kv.compareAndSet.mockImplementationOnce(async (key, expected, next) => {
      const result = await original(key, expected, next); controller.abort(); return result;
    });
    await expect(h.store.complete(scope, queued.id, [artifact()], Object.assign(() => true, { signal: controller.signal }))).rejects.toMatchObject({ name: "AbortError" });
    expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    await h.store.close();
  });

  it("current head CAS가 완료된 직후 취소돼도 검증한 완료 기록과 성공 반환을 보존한다", async () => {
    const h = await harness(); const queued = await accepted(h); const before = h.current(scope).raw;
    const controller = new AbortController(); const write = h.kv.compareAndSet.getMockImplementation();
    if (!write) throw new Error("fixture 누락"); let committedHead: string | null = null;
    h.kv.compareAndSet.mockImplementation(async (key, expected, next) => {
      const committed = await write(key, expected, next);
      if (key === h.currentKey(scope) && committed) { committedHead = next; controller.abort(); }
      return committed;
    });
    await expect(h.store.complete(scope, queued.id, [artifact()], Object.assign(() => true, { signal: controller.signal })))
      .resolves.toMatchObject({ state: "completed", artifactCount: 1 });
    expect(controller.signal.aborted).toBe(true); expect(committedHead).not.toBe(before);
    expect(h.values.get(h.currentKey(scope))).toBe(committedHead);
    expect((await h.store.getSummary(scope, queued.id)).state).toBe("completed");
    const [saved] = await h.store.getArtifacts(scope, queued.id); if (!saved) throw new Error("fixture 누락");
    expect(new Uint8Array(await saved.blob.arrayBuffer())).toEqual(new Uint8Array(await artifact().blob.arrayBuffer()));
  });

  it("확정 종료 작업만 원본과 함께 삭제하며 미확정 작업은 보존한다", async () => {
    const h = await harness(); const queued = await accepted(h);
    await expect(h.store.remove(scope, queued.id)).rejects.toThrow();
    expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    await h.store.complete(scope, queued.id, [artifact()]);
    expect(await h.store.remove(otherScope, queued.id)).toBe(false);
    expect(await h.store.remove(scope, queued.id)).toBe(true);
    expect(await h.store.list(scope)).toEqual([]);
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    expect(await h.store.remove(scope, queued.id)).toBe(false);
    await h.store.close();
  });

  it("설명 텍스트의 UTF-8 원본을 보관하고 손상·공백·한도 초과 텍스트를 거절한다", async () => {
    const h = await harness(); const base = job();
    const original: CreativeJob = { ...base, operation: "visual-prompt", prompt: "",
      request: { ...base.request, operation: "visual-prompt", prompt: "" } };
    await h.store.prepare(scope, original);
    await h.store.update(scope, original.id, { state: "submission-unknown", updatedAt: original.updatedAt });
    await h.store.update(scope, original.id, { state: "queued", providerRequestId: "caption-request", updatedAt: original.updatedAt });
    for (const blob of [new Blob([" \n\t"], { type: "text/plain" }),
      new Blob([new Uint8Array([0xc0, 0x80])], { type: "text/plain" }),
      new Blob(["x".repeat(64 * 1024 + 1)], { type: "text/plain" }),
      new Blob(["<p>설명</p>"], { type: "text/html" })]) {
      await expect(h.store.complete(scope, original.id, [{ blob, name: "caption.txt", kind: "text" }])).rejects.toThrow();
      expect((await h.store.get(scope, original.id)).state).toBe("queued");
    }
    await expect(h.store.complete(scope, original.id, [artifact()])).rejects.toThrow();
    await h.store.complete(scope, original.id, [{ blob: new Blob(["한글 장면 설명 🖼️"], { type: "text/plain" }), name: "caption.txt", kind: "text" }]);
    const saved = await h.store.getArtifacts(scope, original.id);
    expect(saved[0]?.kind).toBe("text");
    expect(await saved[0]?.blob.text()).toBe("한글 장면 설명 🖼️");
    await h.store.close();
  });
});
