// @vitest-environment node
import { IDBFactory, IDBObjectStore as MemoryObjectStore } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCreativeJobStore, type CreativeJob } from "./creative-job-store";
import type { CreativeArtifact } from "./creative-provider-schema";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO3+X2kAAAAASUVORK5CYII=";
const scope = JSON.stringify(["owner", "project", "fal:unit-fingerprint"]);
const otherScope = JSON.stringify(["other-owner", "project", "fal:unit-fingerprint"]);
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
function harness() {
  const factory = new IDBFactory();
  const options = { indexedDB: factory, databaseName: "creative-store-test-" + ++sequence };
  return { factory, options, store: createCreativeJobStore(options) };
}
async function accepted(h: ReturnType<typeof harness>) {
  const original = job();
  await h.store.prepare(scope, original);
  await h.store.update(scope, original.id, { state: "submission-unknown", updatedAt: original.updatedAt });
  return h.store.update(scope, original.id, { state: "queued", providerRequestId: "request-" + original.id, updatedAt: original.updatedAt });
}
async function rawRecord(h: ReturnType<typeof harness>, key: string, replacement?: unknown): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = h.factory.open(h.options.databaseName, 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("jobs", replacement === undefined ? "readonly" : "readwrite");
    const table = transaction.objectStore("jobs");
    const request = replacement === undefined ? table.get(key) : table.put(replacement);
    let result: unknown;
    request.onsuccess = () => { result = request.result; };
    transaction.oncomplete = () => { db.close(); resolve(result); };
    transaction.onabort = () => { db.close(); reject(transaction.error); };
  });
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
afterEach(() => { vi.restoreAllMocks(); });

describe("창작 작업의 원본과 원자 저장", () => {
  it("다른 저장소 인스턴스에서 원본을 복구하되 비용 확인은 재사용하지 않는다", async () => {
    const h = harness(); const original = job();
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
    const h = harness(); const second = createCreativeJobStore(h.options);
    const outcomes = await Promise.allSettled([h.store.prepare(scope, job()), second.prepare(scope, job())]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(await h.store.list(scope)).toHaveLength(1);
    await second.close(); await h.store.close();
  });

  it("완료 저장의 공간 부족은 파일과 상태를 함께 롤백한다", async () => {
    const h = harness(); const queued = await accepted(h);
    vi.spyOn(MemoryObjectStore.prototype, "put").mockImplementationOnce(() => { throw new DOMException("quota", "QuotaExceededError"); });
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
    const h = harness(); const queued = await accepted(h);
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
    const h = harness(); const queued = await accepted(h);
    await h.store.complete(scope, queued.id, [artifact()]);
    for (const state of ["running", "cancel-requested", "cancelled", "failed"] as const) {
      expect((await h.store.update(scope, queued.id, { state, updatedAt: queued.updatedAt })).state).toBe("completed");
    }
    expect(await h.store.getArtifacts(scope, queued.id)).toHaveLength(1);
    await h.store.close();
  });

  it("확정 취소 뒤 도착한 완료 파일은 새 완료 기록을 만들지 않는다", async () => {
    const h = harness(); const queued = await accepted(h);
    await h.store.update(scope, queued.id, { state: "cancelled", updatedAt: queued.updatedAt });
    expect((await h.store.complete(scope, queued.id, [artifact()])).state).toBe("cancelled");
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    await h.store.close();
  });

  it("취소 의도·실행 상태·기존 요청 ID를 되돌리지 않는다", async () => {
    const h = harness(); const queued = await accepted(h);
    await h.store.update(scope, queued.id, { state: "running", updatedAt: queued.updatedAt });
    expect((await h.store.update(scope, queued.id, { state: "queued", updatedAt: queued.updatedAt })).state).toBe("running");
    await h.store.update(scope, queued.id, { state: "cancel-requested", updatedAt: queued.updatedAt });
    expect((await h.store.update(scope, queued.id, { state: "running", updatedAt: queued.updatedAt })).state).toBe("cancel-requested");
    await expect(h.store.update(scope, queued.id, { state: "running", providerRequestId: "different-request", updatedAt: queued.updatedAt })).rejects.toThrow();
    await h.store.close();
  });

  it("취소 의도는 트랜잭션의 최신 준비·접수 상태에 따라 확정하며 미확정 취소를 위조하지 않는다", async () => {
    const h = harness(); const prepared = job();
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
    const h = harness(); const queued = await accepted(h);
    await expect(h.store.update(scope, queued.id, { state: "running", updatedAt: queued.updatedAt }, () => false)).rejects.toMatchObject({ name: "AbortError" });
    await expect(h.store.get(otherScope, queued.id)).rejects.toThrow();
    await expect(h.store.complete(otherScope, queued.id, [artifact()])).rejects.toThrow();
    expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    await h.store.close();
  });

  it("손상된 원장을 빈 목록으로 덮어쓰지 않는다", async () => {
    const h = harness(); const queued = await accepted(h);
    const key = JSON.stringify([scope, queued.id]);
    await rawRecord(h, key, { key, scope, broken: true });
    await expect(h.store.list(scope)).rejects.toThrow();
    await expect(h.store.prepare(scope, job())).rejects.toThrow();
    expect(await rawRecord(h, key)).toEqual({ key, scope, broken: true });
    await h.store.close();
  });

  it("원본 해시와 파일이 달라지면 내려받기를 거부하고 기록을 남긴다", async () => {
    const h = harness(); const queued = await accepted(h);
    await h.store.complete(scope, queued.id, [artifact()]);
    const key = JSON.stringify([scope, queued.id]); const record = await rawRecord(h, key);
    if (!object(record) || !Array.isArray(record.artifacts) || !object(record.artifacts[0])) throw new Error("fixture 누락");
    await rawRecord(h, key, { ...record, artifacts: [{ ...record.artifacts[0], sha256: "0".repeat(64) }] });
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    expect((await h.store.get(scope, queued.id)).state).toBe("completed");
    await h.store.close();
  });

  it("트랜잭션 도중 취소 신호가 오면 완료 원본과 상태를 롤백한다", async () => {
    const h = harness(); const queued = await accepted(h); const controller = new AbortController();
    const original = MemoryObjectStore.prototype.put;
    vi.spyOn(MemoryObjectStore.prototype, "put").mockImplementationOnce(function (this: InstanceType<typeof MemoryObjectStore>, value: unknown, key?: IDBValidKey) {
      const request = original.call(this, value, key);
      request.addEventListener("success", () => controller.abort(), { once: true });
      return request;
    });
    await expect(h.store.complete(scope, queued.id, [artifact()], Object.assign(() => true, { signal: controller.signal }))).rejects.toMatchObject({ name: "AbortError" });
    expect((await h.store.get(scope, queued.id)).state).toBe("queued");
    await expect(h.store.getArtifacts(scope, queued.id)).rejects.toThrow();
    await h.store.close();
  });

  it("확정 종료 작업만 원본과 함께 삭제하며 미확정 작업은 보존한다", async () => {
    const h = harness(); const queued = await accepted(h);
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
    const h = harness(); const base = job();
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
