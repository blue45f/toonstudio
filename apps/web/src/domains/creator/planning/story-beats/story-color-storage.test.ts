import { afterEach, describe, expect, it, vi } from "vitest";
import { createStoryColorStorage, storyColorScopeKey } from "./story-color-storage";
import { colorTestArtifact, colorTestInput, colorTestJob, colorTestPrepared, colorTestResult, colorTestSnapshot, colorTestStorage, COLOR_TEST_SCOPE } from "./story-color-test-fixtures";
import { storyColorHash } from "./story-color-source";

afterEach(() => vi.restoreAllMocks());
describe("채색 원본·완료 레이어의 실제 CAS 보관", () => {
  it("원본과 여섯 참조·완료 PNG를 CAS로 보관하고 새 repository에서 같은 bytes로 읽는다", async () => {
    const h = colorTestStorage(), input = await colorTestInput();
    const snapshot = colorTestSnapshot({ ...input, palettes: input.palettes.map(palette => palette.label === "A" ? { ...palette, reference: input.source } : palette) });
    const job = { ...colorTestJob(snapshot), phase: "complete" as const, result: colorTestResult(snapshot) };
    const saved = await h.storage.save(COLOR_TEST_SCOPE, job, null); const restored = (await createStoryColorStorage(h.options).load(COLOR_TEST_SCOPE))[0];
    if (!restored?.result) throw new Error("기기 완료 결과 누락");
    expect(saved).toMatchObject({ revision: 1, persisted: true }); expect(restored.snapshot.source.sha256).toBe(snapshot.source.sha256);
    expect(new Uint8Array(await restored.snapshot.source.blob.arrayBuffer())).toEqual(new Uint8Array(await input.source.blob.arrayBuffer()));
    expect(restored.result.layers.map(layer => layer.role)).toEqual(job.result.layers.map(layer => layer.role));
    expect(storyColorHash(new Uint8Array(await restored.result.composite.arrayBuffer()))).toBe(storyColorHash(new Uint8Array(await job.result.composite.arrayBuffer())));
    const metadata = h.values.get(storyColorScopeKey(COLOR_TEST_SCOPE)); expect(metadata).not.toContain("data:image"); expect(metadata).not.toContain("base64");
    await h.cas.sweep({ graceMs: 0 }); expect((await h.storage.load(COLOR_TEST_SCOPE))[0]?.result).toBeTruthy();
  });
  it("AI 원본·동일 멱등 요청은 CAS에 기록하고 다음 접속은 접수 여부를 바꾸지 않는다", async () => {
    const h = colorTestStorage(), snapshot = colorTestSnapshot(await colorTestInput("ai")); const request = colorTestPrepared(snapshot);
    const first = await h.storage.save(COLOR_TEST_SCOPE, { ...colorTestJob(snapshot), phase: "uncertain", request }, null);
    const read = (await createStoryColorStorage(h.options).load(COLOR_TEST_SCOPE))[0]; expect(read?.request).toEqual(request); expect(read?.phase).toBe("uncertain"); expect(read?.remoteJobId).toBeNull();
    const artifact = await colorTestArtifact(snapshot), result = colorTestResult(snapshot, artifact.sha256);
    const complete = await h.storage.save(COLOR_TEST_SCOPE, { ...first, phase: "complete", remoteJobId: artifact.receipt.jobId, artifact, result }, first.revision);
    const restored = (await h.storage.load(COLOR_TEST_SCOPE))[0]; expect(restored?.artifact?.receipt).toEqual(artifact.receipt); expect(restored?.result?.provenance.origin).toBe("ai-generated"); expect(complete.revision).toBe(2);
  });
  it("다른 계정·작품 원장을 받아 덮어쓰거나 읽지 않는다", async () => {
    const h = colorTestStorage(), job = colorTestJob(colorTestSnapshot(await colorTestInput())); await h.storage.save(COLOR_TEST_SCOPE, job, null);
    const other = { ownerId: "other-owner", projectId: COLOR_TEST_SCOPE.projectId }; expect(await h.storage.load(other)).toEqual([]);
    await expect(h.storage.save(other, job, null)).rejects.toThrow(/현재 계정/u);
    const sourceKey = storyColorScopeKey(COLOR_TEST_SCOPE), otherKey = storyColorScopeKey(other), raw = h.values.get(sourceKey); if (!raw) throw new Error("원장 누락"); h.values.set(otherKey, raw);
    await expect(h.storage.load(other)).rejects.toThrow(/다른 계정/u); expect(h.values.get(otherKey)).toBe(raw);
    expect(storyColorScopeKey({ ownerId: "a:b", projectId: "c" })).not.toBe(storyColorScopeKey({ ownerId: "a", projectId: "b:c" }));
  });
  it("CAS·SQLite 저장 실패와 오래된 revision은 기존 원본·포인터를 보존한다", async () => {
    const h = colorTestStorage(), job = colorTestJob(colorTestSnapshot(await colorTestInput())); const first = await h.storage.save(COLOR_TEST_SCOPE, job, null), key = storyColorScopeKey(COLOR_TEST_SCOPE), before = h.values.get(key);
    const complete = { ...first, phase: "complete" as const, result: colorTestResult(first.snapshot) };
    vi.spyOn(h.cas, "put").mockRejectedValueOnce(new DOMException("CAS quota fixture", "QuotaExceededError"));
    await expect(h.storage.save(COLOR_TEST_SCOPE, complete, first.revision)).rejects.toThrow("CAS quota fixture"); expect(h.values.get(key)).toBe(before);
    vi.spyOn(h.kv, "set").mockRejectedValueOnce(new DOMException("SQLite quota fixture", "QuotaExceededError"));
    await expect(h.storage.save(COLOR_TEST_SCOPE, complete, first.revision)).rejects.toThrow("SQLite quota fixture"); expect(h.values.get(key)).toBe(before);
    const saved = await h.storage.save(COLOR_TEST_SCOPE, complete, first.revision);
    await expect(h.storage.save(COLOR_TEST_SCOPE, complete, first.revision)).rejects.toThrow(/다른 화면/u);
    expect((await h.storage.load(COLOR_TEST_SCOPE))[0]?.revision).toBe(saved.revision);
  });
  it("기록 뒤 응답만 사라진 쓰기는 재읽기로 확인하고 새 revision을 중복하지 않는다", async () => {
    const h = colorTestStorage(), job = colorTestJob(colorTestSnapshot(await colorTestInput()));
    vi.spyOn(h.kv, "set").mockImplementationOnce(async (key, raw) => { h.values.set(key, raw); throw new Error("reply lost"); });
    const saved = await h.storage.save(COLOR_TEST_SCOPE, job, null); expect(saved.revision).toBe(1); expect((await h.storage.load(COLOR_TEST_SCOPE))).toHaveLength(1);
  });
  it("손상된 head 쓰기는 격리하고 이전 원장과 원본을 복원한다", async () => {
    const h = colorTestStorage(), first = await h.storage.save(COLOR_TEST_SCOPE, colorTestJob(colorTestSnapshot(await colorTestInput())), null), key = storyColorScopeKey(COLOR_TEST_SCOPE), original = h.values.get(key);
    vi.spyOn(h.kv, "set").mockImplementationOnce(async (name) => { h.values.set(name, "corrupt-response-bytes"); });
    await expect(h.storage.save(COLOR_TEST_SCOPE, { ...first, result: colorTestResult(first.snapshot), phase: "complete" }, first.revision)).rejects.toThrow(/이전 저장 지점/u);
    expect(h.values.get(key)).toBe(original); expect([...h.values.values()].some(value => value.includes("corrupt-response-bytes"))).toBe(true); expect((await h.storage.load(COLOR_TEST_SCOPE))[0]?.snapshot.source.sha256).toBe(first.snapshot.source.sha256);
  });
  it("CAS 쓰기 중 취소·guard false는 요청 원장 게시 전에 멈춘다", async () => {
    for (const kind of ["abort", "scope"] as const) {
      const h = colorTestStorage(), controller = new AbortController(), job = colorTestJob(colorTestSnapshot(await colorTestInput())); let current = true; const put = h.cas.put.bind(h.cas);
      vi.spyOn(h.cas, "put").mockImplementationOnce(async (...args) => { const value = await put(...args); if (kind === "abort") controller.abort(); else current = false; return value; });
      await expect(h.storage.save(COLOR_TEST_SCOPE, job, null, controller.signal, () => current)).rejects.toMatchObject({ name: "AbortError" }); expect(h.values.has(storyColorScopeKey(COLOR_TEST_SCOPE))).toBe(false);
    }
  });
  it("동시에 완료된 세 이미지의 저장을 직렬화하여 모두 보관한다", async () => {
    const h = colorTestStorage(); const jobs = await Promise.all(Array.from({ length: 3 }, async () => { const snapshot = colorTestSnapshot(await colorTestInput()); return { ...colorTestJob(snapshot), phase: "complete" as const, result: colorTestResult(snapshot) }; }));
    await Promise.all(jobs.map(job => h.storage.save(COLOR_TEST_SCOPE, job, null)));
    const restored = await h.storage.load(COLOR_TEST_SCOPE); expect(restored.map(job => job.snapshot.id).sort()).toEqual(jobs.map(job => job.snapshot.id).sort()); expect(restored.every(job => job.phase === "complete" && job.result && job.persisted)).toBe(true);
  });
  it("미확인 AI 요청은 같은 원본으로 새 요청을 만들거나 기록을 지우지 못한다", async () => {
    const h = colorTestStorage(), snapshot = colorTestSnapshot(await colorTestInput("ai")); const job = { ...colorTestJob(snapshot), phase: "uncertain" as const, request: colorTestPrepared(snapshot) };
    const saved = await h.storage.save(COLOR_TEST_SCOPE, job, null); const next = colorTestSnapshot(snapshot);
    await expect(h.storage.save(COLOR_TEST_SCOPE, { ...colorTestJob(next), request: colorTestPrepared(next) }, null)).rejects.toThrow(/미확인/u);
    await expect(h.storage.remove(COLOR_TEST_SCOPE, saved.snapshot.id, saved.revision, true)).rejects.toThrow(/미확인/u);
  });
  it("실제 이미지 없는 완료·PNG 위조·AI 출처 누락은 완료 저장을 거절한다", async () => {
    const h = colorTestStorage(), snapshot = colorTestSnapshot(await colorTestInput()); const job = colorTestJob(snapshot), result = colorTestResult(snapshot);
    await expect(h.storage.save(COLOR_TEST_SCOPE, { ...job, phase: "complete" }, null)).rejects.toThrow(/실제 이미지/u);
    const fakePng = new Blob(["not a png"], { type: "image/png" });
    await expect(h.storage.save(COLOR_TEST_SCOPE, { ...job, phase: "complete", result: { ...result, composite: fakePng, bytes: result.bytes - result.composite.size + fakePng.size } }, null)).rejects.toThrow();
    const known = { ...snapshot, source: { ...snapshot.source, provenance: { schemaVersion: 1 as const, origin: "ai-generated" as const, sourceSha256: snapshot.source.sha256 } } };
    await expect(h.storage.save(COLOR_TEST_SCOPE, { ...job, snapshot: known, phase: "complete", result }, null)).rejects.toThrow(/출처/u); expect(h.values.has(storyColorScopeKey(COLOR_TEST_SCOPE))).toBe(false);
  });
  it("다운로드 확인 후 자기 참조만 해제하고 다른 작품의 같은 원본은 보존한다", async () => {
    const h = colorTestStorage(), snapshot = colorTestSnapshot(await colorTestInput()); const job = { ...colorTestJob(snapshot), phase: "complete" as const, result: colorTestResult(snapshot) }, saved = await h.storage.save(COLOR_TEST_SCOPE, job, null);
    const other = { ownerId: COLOR_TEST_SCOPE.ownerId, projectId: "other-project" }, otherSnapshot = { ...snapshot, scope: other };
    await h.storage.save(other, { ...job, snapshot: otherSnapshot }, null);
    await expect(h.storage.remove(COLOR_TEST_SCOPE, saved.snapshot.id, saved.revision, false)).rejects.toThrow(/확인/u);
    await h.storage.remove(COLOR_TEST_SCOPE, saved.snapshot.id, saved.revision, true); await h.cas.sweep({ graceMs: 0 });
    expect(await h.storage.load(COLOR_TEST_SCOPE)).toEqual([]); expect((await h.storage.load(other))[0]?.result).toBeTruthy();
  });
});
