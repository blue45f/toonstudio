// @vitest-environment node
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import type { PersonalInferenceArtifact, PersonalInferenceJob } from "../ai/personal-inference-client";
import type { StoryInferenceRequest } from "../ai/personal-story-inference-contract";
import { createPromoImageJobManager, promoImageJobClient } from "./promo-image-job-manager";
import { createPromoJobStorage, type PromoJobAssetStore } from "./promo-image-job-storage";
import { promoImageScenes, promoJobComplete, promoSynopsisScenes, verifyPromoImageBytes, type PromoJobReceipt } from "./promo-image-job-contract";
import { emptyPromoProject, parsePromoProject, promoCaptionEntries, promoTimeline } from "./promo-model";
import { promoCrc32 } from "./promo-zip";
import { parseStudioUploadImageDimensions } from "../studio-upload-image-safety";

vi.mock("@/shared/ai/unified-ai-settings", () => ({
  getUnifiedAiAuxSettings: () => ({ creatorRuntimeBaseUrl: "https://runtime.invalid", creatorRuntimeToken: "test-only", creatorRuntimeOwner: "test" }),
  validateUserAiBaseUrl: (url: string) => url,
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => "owner" }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); setGenerativeAiOn(true); });
const scope = "1".repeat(64);
const source = { ...emptyPromoProject(), title: "해변의 약속", cta: "첫 화 보기", synopsis: "기차에서 만났다. 해변을 찾았다. 편지가 도착했다." };
const lines = "노을 지는 역 | 1막\n바닷가 우체통 | 2막";
const job: PersonalInferenceJob = { id: "3".repeat(32), mode: "storyboard-images", state: "running", stage: "images", progress: 10, error: null, artifacts: [] };
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function chunk(name: string, bytes: Uint8Array): Buffer {
  const data = Buffer.concat([Buffer.from(name), bytes]); const length = Buffer.alloc(4); const crc = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length); crc.writeUInt32BE(promoCrc32(data));
  return Buffer.concat([length, data, crc]);
}
function png(width: number, height: number, tone: number): Uint8Array {
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const stride = width * 3 + 1; const data = Buffer.alloc(stride * height, tone);
  for (let index = 0; index < height; index += 1) data[index * stride] = 0;
  return Uint8Array.from(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(data)), chunk("IEND", Buffer.alloc(0))]));
}
function result(request: StoryInferenceRequest, tamper = false) {
  const files = new Map<string, Uint8Array>();
  const items = request.items.map((value, index) => {
    const bytes = png(value.width, value.height, 80 + index * 45); const name = "cut-" + String(index).padStart(3, "0") + ".png";
    files.set(name, bytes);
    return { ...value, prompt: tamper ? "wrong scene" : value.prompt, seed: request.seed + index, name, sha256: hash(bytes) };
  });
  files.set("storyboard-images.json", new TextEncoder().encode(JSON.stringify({ version: 1, mode: "storyboard-images", model: "cpu-raster-fixture", adapter: "fixture", disclosure: "test", items })));
  const artifacts = [...files].map(([name, bytes]) => ({ name, bytes: bytes.length, mime: name.endsWith(".json") ? "application/json" : "image/png", sha256: hash(bytes) }));
  return { files, completed: { ...job, state: "succeeded" as const, progress: 100, artifacts } };
}
function fixture() {
  const kv = new Map<string, string>(); const blobs = new Map<string, Uint8Array>(); const pins = new Map<string, readonly string[]>();
  const db = {
    kvGet: async (_namespace: string, key: string) => kv.get(key) ?? null,
    kvCompareAndSet: vi.fn(async (_namespace: string, key: string, expected: string | null, next: string | null) => {
      if ((kv.get(key) ?? null) !== expected) return false;
      if (next === null) kv.delete(key); else kv.set(key, next);
      return true;
    }),
  };
  const assets: PromoJobAssetStore = {
    async put(bytes) { const key = "sha256:" + hash(bytes); blobs.set(key, bytes.slice()); return { ref: { hash: key, bytes: bytes.length } }; },
    async get(key, options) { expect(options.verify).toBe(true); return blobs.get(key)?.slice() ?? null; },
    async setOwnerRefs(owner, values) { pins.set(owner, [...values]); return values; },
    async ownerRefs(key) { return pins.get(key) ?? []; },
  };
  const storage = (key = scope) => createPromoJobStorage(key, { database: async () => db, assets: async () => assets });
  const client = {
    ...promoImageJobClient,
    capabilities: vi.fn(async () => ({ enabled: true, engines: { "storyboard-images": { configured: true, model: "fixture", validation: "test" } } })),
    lookup: vi.fn<typeof promoImageJobClient.lookup>(async () => null),
    submit: vi.fn<typeof promoImageJobClient.submit>(async (request, id) => {
      const record: PromoJobReceipt | undefined = JSON.parse(kv.get(scope) ?? "[]")[0];
      expect(record?.id).toBe(id); expect(record?.submission).toBe("prepared"); expect(record?.request).toEqual(request);
      expect([...pins.values()].flat()).toContain(record?.project.hash);
      return job;
    }),
    cancel: vi.fn<typeof promoImageJobClient.cancel>(async () => ({ ...job, state: "cancelled" })),
    download: vi.fn<typeof promoImageJobClient.download>(),
  };
  const open = (signal = new AbortController().signal, current = () => true) => createPromoImageJobManager({ scope, storage: storage(), client, signal, current });
  const load = async () => { const row = (await open().read())[0]; if (!row) throw Error("fixture row missing"); return row; };
  return { kv, db, blobs, pins, live: () => [...pins].filter(([, refs]) => refs.length), assets, storage, client, open, load };
}

describe("홍보 장면 계획·저장·수동 재개", () => {
  it("줄거리에서 원문 문장을 뽑아 검토시키고 10초 최대 컷·자막 길이·빈 설명을 거절한다", () => {
    expect(promoImageScenes(promoSynopsisScenes(source), source).map((row) => row.description)).toEqual(["기차에서 만났다.", "해변을 찾았다.", "편지가 도착했다."]);
    expect(() => promoImageScenes(Array(7).fill("장면").join("\n"), { ...source, seconds: 10 })).toThrow("plan");
    expect(() => promoImageScenes(" | 자막", source)).toThrow("plan");
    expect(() => promoImageScenes("풍경 | " + "길".repeat(121), source)).toThrow("plan");
  });
  it.each([0, 2_147_483_599])("범위를 넘은 난수는 접지 않고 다시 뽑아 유효한 경계 seed %i를 보존한다", async (seed) => {
    const samples = [0xffff_ffff, 4_294_967_200, seed * 2 + 1];
    const random = vi.spyOn(crypto, "getRandomValues").mockImplementation((values) => {
      if (!(values instanceof Uint32Array)) throw new Error("seed 난수 배열이 아니에요.");
      const sample = samples.shift();
      if (sample === undefined) throw new Error("검증용 난수를 모두 사용했어요.");
      values[0] = sample;
      return values;
    });
    const f = fixture();
    const receipt = await f.open().submit(source, lines, true);
    expect(receipt.request.seed).toBe(seed);
    expect(random).toHaveBeenCalledTimes(3);
    expect(f.client.submit.mock.calls[0]?.[0].seed).toBe(seed);
  });
  it("동의·원자적 쓰기·소유자 pin을 검증하지 못하면 생성 요청 자체를 보내지 않는다", async () => {
    const f = fixture();
    await expect(f.open().submit(source, lines, false)).rejects.toMatchObject({ code: "consent" });
    expect(f.client.capabilities).not.toHaveBeenCalled();
    f.db.kvCompareAndSet.mockResolvedValueOnce(false);
    await expect(f.open().submit(source, lines, true)).rejects.toMatchObject({ code: "conflict" });
    expect(f.live()).toHaveLength(0);
    vi.spyOn(f.assets, "ownerRefs").mockResolvedValueOnce([]);
    await expect(f.open().submit(source, lines, true)).rejects.toMatchObject({ code: "storage" });
    expect(f.client.submit).not.toHaveBeenCalled(); expect(f.live()).toHaveLength(0);
  });
  it("응답을 잃은 뒤 재시작·상태 조회는 POST 없이 동일 요청 키를 확인하고 명시 재시도도 서버에 있으면 조회로 끝낸다", async () => {
    const f = fixture(); f.client.submit.mockRejectedValueOnce(Error("connection lost"));
    await expect(f.open().submit(source, lines, true)).rejects.toMatchObject({ code: "unknown" });
    const saved = await f.load(); expect(saved.submission).toBe("prepared");
    expect(f.client.lookup).not.toHaveBeenCalled();
    await expect(f.open().refresh(saved)).rejects.toMatchObject({ code: "missing" });
    expect(f.client.lookup.mock.calls[0]?.[0]).toBe(saved.id);
    await expect(f.open().submit(source, lines, true)).rejects.toMatchObject({ code: "blocked" });
    f.client.lookup.mockResolvedValueOnce(job);
    const found = await f.open().retry(saved, true);
    expect(found.job?.id).toBe(job.id); expect(f.client.submit).toHaveBeenCalledTimes(1);
    await expect(f.open().retry(found, true)).rejects.toMatchObject({ code: "blocked" });
  });
  it("생성 없이 보류 종료는 명시적 GET null에서만 잠금을 풀며 원래 요청 키·프로젝트를 보존한다", async () => {
    const f = fixture(); f.client.submit.mockRejectedValueOnce(Error("connection lost"));
    await expect(f.open().submit(source, lines, true)).rejects.toMatchObject({ code: "unknown" });
    const saved = await f.load();
    f.client.lookup.mockRejectedValueOnce(Error("offline"));
    await expect(f.open().park(saved)).rejects.toThrow("offline");
    expect((await f.load()).submission).toBe("prepared");
    const parked = await f.open().park(saved);
    expect(parked.submission).toBe("parked"); expect(parked.id).toBe(saved.id);
    expect(parked.project).toEqual(saved.project); expect(f.client.submit).toHaveBeenCalledTimes(1);
    const second = await f.open().submit(source, "다른 장면", true);
    expect(second.id).not.toBe(parked.id); expect(await f.open().read()).toHaveLength(2);
    f.client.lookup.mockResolvedValueOnce({ ...job, id: "b".repeat(32) });
    expect((await f.open().refresh(parked)).job?.id).toBe("b".repeat(32));
    expect(f.client.submit).toHaveBeenCalledTimes(2);
  });
  it("명시 재시도는 키 조회 결과가 비어 있을 때만 기존 본문과 키를 그대로 다시 전송한다", async () => {
    const f = fixture(); f.client.submit.mockRejectedValueOnce(Error("lost"));
    await expect(f.open().submit(source, lines, true)).rejects.toMatchObject({ code: "unknown" });
    const saved = await f.load();
    await expect(f.open().retry(saved, false)).rejects.toMatchObject({ code: "consent" });
    await f.open().retry(saved, true);
    expect(f.client.lookup).toHaveBeenCalledTimes(1);
    expect(f.client.submit).toHaveBeenCalledTimes(2);
    expect(f.client.submit.mock.calls[0]?.slice(0, 2)).toEqual(f.client.submit.mock.calls[1]?.slice(0, 2));
    expect(f.client.lookup.mock.invocationCallOrder[0]).toBeLessThan(f.client.submit.mock.invocationCallOrder[1] ?? 0);
  });
  it("실제 클라이언트의 접수 확인은 GET /jobs/by-key 단 한 번만 호출한다", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ job: null })); vi.stubGlobal("fetch", fetch);
    const key = crypto.randomUUID();
    expect(await promoImageJobClient.lookup(key, new AbortController().signal)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://runtime.invalid/jobs/by-key/" + key);
    expect(init?.method ?? "GET").toBe("GET"); expect(init?.body).toBeUndefined();
  });
  it("다른 작업 ID와 오래된 revision은 서버 취소·덮어쓰기로 이어지지 않는다", async () => {
    const f = fixture(); const first = await f.open().submit(source, lines, true);
    f.client.lookup.mockResolvedValueOnce({ ...job, id: "9".repeat(32) });
    await expect(f.open().cancel(first)).rejects.toMatchObject({ code: "result" }); expect(f.client.cancel).not.toHaveBeenCalled();
    f.client.lookup.mockResolvedValueOnce(job); const second = await f.open().refresh(first);
    await expect(f.open().refresh(first)).rejects.toMatchObject({ code: "conflict" });
    expect((await f.load()).revision).toBe(second.revision);
    const other = await f.storage("9".repeat(64)).read(new AbortController().signal); expect(other).toEqual([]);
    f.client.lookup.mockResolvedValueOnce(job); const stopped = await f.open().cancel(second);
    expect(stopped.job?.state).toBe("cancelled"); await f.open().forget(stopped); expect(f.live()).toHaveLength(0);
  });
  it("한 탭만 동일 revision을 바꾸며 경쟁에서 진 쪽은 승자의 OPFS pin을 지우지 않는다", async () => {
    const f = fixture(); const row = await f.open().submit(source, lines, true);
    const update = () => f.storage().commit(row, { ...row, job: { ...job, progress: 50 } }, new AbortController().signal);
    const results = await Promise.allSettled([update(), update()]);
    expect(results.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
    expect(f.pins.size).toBe(1); expect(f.live()[0]?.[0]).toContain((await f.load()).pin);
  });
  it("계정·원고가 바뀌거나 취소되면 늦은 응답을 커밋하지 않으며 재개용 키를 유지한다", async () => {
    const f = fixture(); let current = true;
    f.client.submit.mockImplementationOnce(async () => { current = false; return job; });
    await expect(f.open(new AbortController().signal, () => current).submit(source, lines, true)).rejects.toMatchObject({ code: "changed" });
    const saved = await f.load(); expect(saved.job).toBeNull();
    const controller = new AbortController(); f.client.lookup.mockImplementationOnce(async () => { controller.abort(); return job; });
    await expect(f.open(controller.signal).refresh(saved)).rejects.toMatchObject({ name: "AbortError" });
    expect((await f.load()).revision).toBe(saved.revision);
  });
  it("manifest와 첫 PNG 저장 후 중단되면 재접속 때 빠진 PNG만 받고 이후 네트워크 없이 검토한다", async () => {
    const f = fixture(); const accepted = await f.open().submit(source, lines, true); const { files, completed } = result(accepted.request);
    f.client.lookup.mockResolvedValue(completed); const done = await f.open().refresh(accepted); let interrupted = false;
    f.client.download.mockImplementation(async (_job, artifact: PersonalInferenceArtifact) => {
      if (artifact.name === "cut-001.png" && !interrupted) { interrupted = true; throw Error("offline"); }
      const data = files.get(artifact.name); if (!data) throw Error("missing output");
      return new Blob([data.slice().buffer], { type: artifact.mime });
    });
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async (blob: Blob) => ({ ...parseStudioUploadImageDimensions(await blob.arrayBuffer()), close }));
    await expect(f.open().collect(done)).rejects.toThrow("offline");
    const partial = await f.load(); expect(partial.files.map((item) => item.name)).toEqual(["storyboard-images.json", "cut-000.png"]);
    const complete = await f.open().collect(partial); expect(promoJobComplete(complete)).toBe(true);
    expect(f.client.download.mock.calls.map((call) => call[1].name)).toEqual(["storyboard-images.json", "cut-000.png", "cut-001.png", "cut-001.png"]);
    expect(f.live()).toHaveLength(1); expect(f.live()[0]?.[1]).toHaveLength(4);
    const edited = { ...source, title: "다른 원고" };
    await expect(f.open().preview(complete, edited, "generated")).rejects.toMatchObject({ code: "changed" });
    const restored = await f.open().preview(complete, edited, "source"); expect(restored).toEqual(parsePromoProject(source));
    const next = await f.open().preview(complete, restored, "generated");
    expect(next.panels.map((item) => item.caption)).toEqual(["1막", "2막"]); expect(next.title).toBe(source.title); expect(next.cta).toBe(source.cta);
    expect(promoTimeline(next)).toHaveLength(2); expect(promoCaptionEntries(next).length).toBeGreaterThanOrEqual(2);
    expect(f.client.download).toHaveBeenCalledTimes(4); expect(f.client.submit).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(5);
    const first = complete.files[1]; if (!first) throw Error("missing file");
    f.blobs.set(first.asset.hash, new Uint8Array(first.asset.bytes));
    await expect(f.open().preview(complete, restored, "generated")).rejects.toMatchObject({ code: "corrupt" });
    expect(source.panels).toEqual([]);
  });
  it("키와 해시가 맞아도 생성 프롬프트가 다른 manifest는 고정하지 않는다", async () => {
    const f = fixture(); const receipt = await f.open().submit(source, lines, true);
    const { files, completed } = result(receipt.request, true);
    f.client.lookup.mockResolvedValueOnce(completed); const accepted = await f.open().refresh(receipt);
    f.client.download.mockImplementation(async (_job, entry) => new Blob([files.get(entry.name)?.slice().buffer ?? new ArrayBuffer(0)], { type: entry.mime }));
    await expect(f.open().collect(accepted)).rejects.toMatchObject({ code: "result" });
    expect((await f.load()).files).toEqual([]); expect(f.client.download).toHaveBeenCalledTimes(1);
  });
  it("PNG 헤더가 다르면 디코드 전에 거절하고 해독 결과가 다르면 bitmap을 닫는다", async () => {
    const close = vi.fn(); const bitmap = vi.fn(async () => ({ width: 2000, height: 2000, close })); vi.stubGlobal("createImageBitmap", bitmap);
    const bytes = png(576, 1024, 90); const signal = new AbortController().signal;
    await expect(verifyPromoImageBytes(bytes, 1024, 576, signal)).rejects.toMatchObject({ code: "result" });
    expect(bitmap).not.toHaveBeenCalled();
    await expect(verifyPromoImageBytes(bytes, 576, 1024, signal)).rejects.toMatchObject({ code: "result" });
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("생성형 AI를 꺼 두었을 때의 홍보 장면", () => {
  it("준비 기록을 남기지 않아 다시 켰을 때 새 작업을 막지 않는다", async () => {
    const f = fixture(); setGenerativeAiOn(false);
    await expect(f.open().submit(source, lines, true)).rejects.toThrow(GenerativeAiOffError);
    expect(f.client.capabilities).not.toHaveBeenCalled(); expect(f.client.submit).not.toHaveBeenCalled();
    expect(await f.open().read()).toEqual([]); expect(f.live()).toHaveLength(0);
    setGenerativeAiOn(true); expect((await f.open().submit(source, lines, true)).submission).toBe("accepted");
  });
  it("기록한 뒤 보내기 전에 끄면 «준비»로 남겨 두지 않는다", async () => {
    const f = fixture(); const write = f.db.kvCompareAndSet.getMockImplementation(); if (!write) throw new Error("fixture");
    f.db.kvCompareAndSet.mockImplementationOnce(async (...args) => { const done = await write(...args); setGenerativeAiOn(false); return done; });
    await expect(f.open().submit(source, lines, true)).rejects.toThrow(GenerativeAiOffError);
    expect(f.client.submit).not.toHaveBeenCalled(); expect((await f.load()).submission).toBe("rejected");
    setGenerativeAiOn(true); expect((await f.open().submit(source, lines, true)).submission).toBe("accepted");
  });
  it("재전송은 막지만 접수된 작업의 확인과 취소는 꺼도 된다", async () => {
    const f = fixture(); f.client.submit.mockRejectedValueOnce(Error("connection lost"));
    await expect(f.open().submit(source, lines, true)).rejects.toMatchObject({ code: "unknown" }); const saved = await f.load();
    setGenerativeAiOn(false); await expect(f.open().retry(saved, true)).rejects.toThrow(GenerativeAiOffError);
    expect(await f.load()).toEqual(saved); expect(f.client.submit).toHaveBeenCalledOnce();
    f.client.lookup.mockResolvedValue(job); const found = await f.open().refresh(saved); expect(found.job?.id).toBe(job.id);
    expect((await f.open().cancel(found)).job?.state).toBe("cancelled");
  });
});
