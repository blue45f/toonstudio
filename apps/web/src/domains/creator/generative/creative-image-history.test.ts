import { beforeEach, describe, expect, it, vi } from "vitest";

import { scenarioTestDatabase } from "../motion-webtoon/__tests__/scenario-device-database";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import type { CreativeImageResult } from "./creative-image-engine";
import {
  CREATIVE_IMAGE_HISTORY_LIMITS,
  CREATIVE_IMAGE_HISTORY_NAMESPACE,
  CreativeImageHistoryConflictError,
  createCreativeImageHistoryStore,
  type CreativeImageScope,
} from "./creative-image-history";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNoaGj4DwAFhAKAjM1mJgAAAABJRU5ErkJggg==";
const OTHER_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNYxeDyHwAENAHuKmjE9gAAAABJRU5ErkJggg==";
const scope: CreativeImageScope = { ownerId: "actor-a", projectId: "project-a" };
const key = (value = scope) => JSON.stringify([value.ownerId, value.projectId]);
const owner = (value = scope) => CREATIVE_IMAGE_HISTORY_NAMESPACE + ":" + key(value);
const raw = (value = scope) => scenarioTestDatabase().kvGet(CREATIVE_IMAGE_HISTORY_NAMESPACE, key(value));

let files = createStudioOpfsMemoryFileSystem();
let assets = createStudioOpfsAssetStore({ fs: files });
let storageLocks = new Map<string, Promise<unknown>>();

function result(overrides: Partial<CreativeImageResult> = {}): CreativeImageResult {
  return {
    id: crypto.randomUUID(), dataUrl: PNG, prompt: "비 오는 골목\n차가운 조명",
    userPrompt: "비 오는 골목",
    operation: "generate", model: "image-model", createdAt: 100, width: 1, height: 1,
    sourceId: "reference-cut", ...overrides,
  };
}

function store() {
  return createCreativeImageHistoryStore({
    acquireDatabase: async () => scenarioTestDatabase(),
    acquireAssets: async () => assets,
    runExclusive: async (_key, work) => work(),
  });
}

function lockedStore() {
  return createCreativeImageHistoryStore({
    acquireDatabase: async () => scenarioTestDatabase(),
    acquireAssets: async () => assets,
    runExclusive: <T>(lockKey: string, work: () => Promise<T>): Promise<T> => {
      const next = (storageLocks.get(lockKey) ?? Promise.resolve()).then(work, work);
      storageLocks.set(lockKey, next.catch(() => undefined));
      return next;
    },
  });
}

beforeEach(() => {
  storageLocks = new Map();
  files = createStudioOpfsMemoryFileSystem();
  assets = createStudioOpfsAssetStore({ fs: files });
});

describe("생성 기록의 SQLite 정본과 OPFS 이미지 보존", () => {
  it("빈 기록은 OPFS를 열지 않는다", async () => {
    const openAssets = vi.fn(async () => assets);
    const history = createCreativeImageHistoryStore({ acquireDatabase: async () => scenarioTestDatabase(), acquireAssets: openAssets });
    expect(await history.list(scope)).toEqual([]);
    expect(openAssets).not.toHaveBeenCalled();
  });

  it("재개한 저장소가 바이트·메타데이터·출처를 복원하고 SQLite에는 이미지 본문을 넣지 않는다", async () => {
    const source = result();
    await store().save(scope, source);
    expect(await store().list(scope)).toEqual([source]);
    const manifest = await raw();
    expect(manifest).toContain('"contentHash":"sha256:');
    expect(manifest).not.toContain("data:image");
    expect(manifest).not.toContain('"dataUrl"');
    expect(await assets.ownerRefs(owner())).toHaveLength(1);
  });

  it("계정·프로젝트와 구분자가 포함된 튜플을 서로 분리한다", async () => {
    const source = result();
    await store().save(scope, source);
    expect(await store().list({ ...scope, ownerId: "actor-b" })).toEqual([]);
    expect(await store().list({ ...scope, projectId: "project-b" })).toEqual([]);
    const first = { ownerId: "a:b", projectId: "c" };
    const second = { ownerId: "a", projectId: "b:c" };
    await store().save(first, source);
    expect(await store().list(second)).toEqual([]);
    expect(await store().list(first)).toEqual([source]);
  });

  it("manifest 범위 위조를 거절하고 손상된 본문을 덮어쓰지 않는다", async () => {
    await store().save(scope, result());
    const prior = await raw();
    if (!prior) throw new Error("manifest required");
    const forged = JSON.stringify({ ...JSON.parse(prior), scope: { ...scope, ownerId: "actor-b" } });
    await scenarioTestDatabase().kvSet(CREATIVE_IMAGE_HISTORY_NAMESPACE, key(), forged);
    await expect(store().list(scope)).rejects.toThrow(/범위/u);
    await expect(store().save(scope, result())).rejects.toThrow(/범위/u);
    expect(await raw()).toBe(forged);
  });

  it("같은 길이의 OPFS 바이트 변조를 실제 SHA-256 검증으로 찾는다", async () => {
    await store().save(scope, result());
    const [path] = await files.list("blobs/");
    if (!path) throw new Error("blob required");
    const bytes = await files.read(path);
    if (!bytes) throw new Error("bytes required");
    const damaged = bytes.slice();
    damaged[damaged.length - 1] = damaged[damaged.length - 1] ^ 1;
    await files.write(path, damaged);
    await expect(store().list(scope)).rejects.toThrow(/원본|손상/u);
  });

  it("사라진 OPFS 이미지를 빈 기록으로 숨기지 않는다", async () => {
    await store().save(scope, result());
    const [path] = await files.list("blobs/");
    if (!path) throw new Error("blob required");
    await files.remove(path);
    await expect(store().list(scope)).rejects.toThrow(/없거나 손상/u);
    expect(await raw()).not.toBeNull();
  });

  it("같은 UUID·메타데이터·바이트의 재시도는 중복 기록을 만들지 않는다", async () => {
    const source = result();
    await store().save(scope, source);
    const before = await raw();
    const writes = files.counts.write;
    await store().save(scope, source);
    expect(await raw()).toBe(before);
    expect(files.counts.write).toBe(writes);
    expect(await store().list(scope)).toEqual([source]);
  });

  it.each([{ dataUrl: OTHER_PNG }, { prompt: "다른 지시" }, { sourceId: "different-source" }])(
    "이미 저장한 UUID의 내용 변경 %j를 거절한다", async (change) => {
      const source = result();
      await store().save(scope, source);
      const before = await raw();
      await expect(store().save(scope, { ...source, ...change })).rejects.toBeInstanceOf(CreativeImageHistoryConflictError);
      expect(await raw()).toBe(before);
      expect(await store().list(scope)).toEqual([source]);
      expect(files.counts.remove).toBe(0);
    },
  );

  it("두 인스턴스가 같은 원문을 읽어도 CAS 재시도가 두 결과를 모두 보존한다", async () => {
    const database = scenarioTestDatabase();
    const get = database.kvGet.bind(database);
    let release: (() => void) | undefined;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    let reads = 0;
    vi.spyOn(database, "kvGet").mockImplementation(async (...args) => {
      const snapshot = await get(...args);
      reads += 1;
      if (reads <= 2) {
        if (reads === 2) release?.();
        await barrier;
      }
      return snapshot;
    });
    const cas = vi.spyOn(database, "kvCompareAndSet");
    const first = result({ createdAt: 100 });
    const second = result({ dataUrl: OTHER_PNG, createdAt: 200 });
    await Promise.all([store().save(scope, first), store().save(scope, second)]);
    expect(await store().list(scope)).toEqual([second, first]);
    expect(cas.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(await assets.ownerRefs(owner())).toHaveLength(2);
    expect(files.counts.remove).toBe(0);
  });

  it("연속 CAS 거절은 기존 기록과 저장된 새 바이트를 보존하고 실패를 알린다", async () => {
    const original = result();
    await store().save(scope, original);
    const before = await raw();
    vi.spyOn(scenarioTestDatabase(), "kvCompareAndSet").mockResolvedValue(false);
    await expect(store().save(scope, result({ dataUrl: OTHER_PNG }))).rejects.toBeInstanceOf(CreativeImageHistoryConflictError);
    expect(await raw()).toBe(before);
    expect(await store().list(scope)).toEqual([original]);
    expect(await assets.ownerRefs(owner())).toHaveLength(2);
    expect(files.counts.remove).toBe(0);
  });

  it.each([false, true])("저장 ACK 유실(commit=%s) 뒤 재시도가 이미지를 잃지 않는다", async (committed) => {
    const first = result();
    const second = result({ dataUrl: OTHER_PNG, createdAt: 200 });
    await store().save(scope, first);
    const database = scenarioTestDatabase();
    const cas = database.kvCompareAndSet.bind(database);
    vi.spyOn(database, "kvCompareAndSet").mockImplementationOnce(async (...args) => {
      if (committed) await cas(...args);
      throw new Error("저장 응답 유실");
    });
    await expect(store().save(scope, second)).rejects.toThrow("저장 응답 유실");
    expect(await assets.ownerRefs(owner())).toHaveLength(2);
    expect(await store().list(scope)).toEqual(committed ? [second, first] : [first]);
    await store().save(scope, second);
    expect(await store().list(scope)).toEqual([second, first]);
    expect(files.counts.remove).toBe(0);
  });

  it("OPFS 쓰기와 참조 보호 실패는 SQLite 확정 전에 전파한다", async () => {
    const first = result();
    await store().save(scope, first);
    const before = await raw();
    vi.spyOn(assets, "put").mockRejectedValueOnce(new DOMException("공간 부족", "QuotaExceededError"));
    await expect(store().save(scope, result({ dataUrl: OTHER_PNG }))).rejects.toThrow("공간 부족");
    expect(await raw()).toBe(before);
    vi.spyOn(assets, "setOwnerRefs").mockRejectedValueOnce(new Error("참조 저장 실패"));
    await expect(store().save(scope, result({ dataUrl: OTHER_PNG }))).rejects.toThrow("참조 저장 실패");
    expect(await raw()).toBe(before);
    expect(await store().list(scope)).toEqual([first]);
    expect(files.counts.remove).toBe(0);
  });

  it("SQLite 개방 실패를 메모리 저장 성공으로 바꾸지 않는다", async () => {
    const history = createCreativeImageHistoryStore({
      acquireDatabase: async () => { throw new Error("SQLite unavailable"); },
      acquireAssets: async () => assets,
      runExclusive: async (_key, work) => work(),
    });
    await expect(history.list(scope)).rejects.toThrow("SQLite unavailable");
    await expect(history.save(scope, result())).rejects.toThrow("SQLite unavailable");
    expect(files.counts.write).toBe(0);
  });

  it("기록 한도 초과 때 기존 16개를 자동 삭제하지 않는다", async () => {
    const history = store();
    for (let index = 0; index < CREATIVE_IMAGE_HISTORY_LIMITS.maxResults; index += 1) {
      await history.save(scope, result({ createdAt: index }));
    }
    const before = await raw();
    const writes = files.counts.write;
    await expect(history.save(scope, result())).rejects.toThrow(/16개/u);
    expect(await raw()).toBe(before);
    expect(await history.list(scope)).toHaveLength(16);
    expect(files.counts.write).toBe(writes);
    expect(files.counts.remove).toBe(0);
  });

  it.each([
    { id: "not-a-uuid" }, { width: 2 }, { height: 8193 },
    { dataUrl: "https://example.com/generated.png" },
    { dataUrl: PNG.replace("image/png", "image/webp") },
    { createdAt: Number.NaN },
  ])("잘못된 결과 %j를 저장 전에 거절한다", async (change) => {
    await expect(store().save(scope, result(change))).rejects.toThrow();
    expect(await raw()).toBeNull();
    expect(files.counts.write).toBe(0);
  });

  it("빈 값·제어 문자·과도한 범위 식별자를 거절한다", async () => {
    for (const ownerId of ["", " actor-a", "actor\u0000a", "a".repeat(161)]) {
      await expect(store().save({ ownerId, projectId: "p" }, result())).rejects.toThrow();
    }
    expect(files.counts.write).toBe(0);
  });

  it("호출 뒤 바뀐 계정·프로젝트·결과 객체를 저장 스냅샷에 섞지 않는다", async () => {
    const requestedScope = { ...scope };
    const source = { ...result() };
    const expected = { ...source };
    const saving = store().save(requestedScope, source);
    requestedScope.ownerId = "actor-b";
    requestedScope.projectId = "project-b";
    source.prompt = "다음 작업";
    source.dataUrl = OTHER_PNG;
    await saving;
    expect(await store().list(scope)).toEqual([expected]);
    expect(await store().list(requestedScope)).toEqual([]);
  });
  it("선택한 기록만 삭제하며 다른 계정과 같은 바이트를 쓰는 결과를 보존한다", async () => {
    const history = lockedStore();
    const first = result();
    const second = result({ createdAt: 200 });
    const otherScope = { ...scope, ownerId: "actor-b" };
    await history.save(scope, first);
    await history.save(scope, second);
    await history.save(otherScope, first);
    await history.remove(scope, first.id);
    expect(await history.list(scope)).toEqual([second]);
    expect(await history.list(otherScope)).toEqual([first]);
    expect(await assets.ownerRefs(owner())).toHaveLength(1);
    expect(await assets.ownerRefs(owner(otherScope))).toHaveLength(1);
    expect(files.counts.remove).toBe(0);
  });

  it("없는 UUID 삭제는 멱등이며 잘못된 식별자는 거절한다", async () => {
    const history = lockedStore();
    await history.remove(scope, crypto.randomUUID());
    expect(await raw()).toBeNull();
    await expect(history.remove(scope, "not-a-uuid")).rejects.toThrow();
    const source = result();
    await history.save(scope, source);
    await history.remove(scope, source.id);
    const after = await raw();
    await history.remove(scope, source.id);
    expect(await raw()).toBe(after);
    expect(await assets.ownerRefs(owner())).toEqual([]);
    expect(files.counts.remove).toBe(0);
  });

  it("동시에 삭제·추가해도 다른 결과와 새 이미지 참조를 잃지 않는다", async () => {
    const first = result();
    const second = result({ dataUrl: OTHER_PNG, createdAt: 200 });
    const third = result({ createdAt: 300 });
    await lockedStore().save(scope, first);
    await lockedStore().save(scope, second);
    await Promise.all([
      lockedStore().remove(scope, first.id),
      lockedStore().save(scope, third),
    ]);
    expect(await lockedStore().list(scope)).toEqual([third, second]);
    expect(await assets.ownerRefs(owner())).toHaveLength(2);
    expect(files.counts.remove).toBe(0);
  });

  it("삭제 CAS 거절은 목록과 이미지 참조를 변경하지 않는다", async () => {
    const source = result();
    await lockedStore().save(scope, source);
    const before = await raw();
    const refs = await assets.ownerRefs(owner());
    vi.spyOn(scenarioTestDatabase(), "kvCompareAndSet").mockResolvedValue(false);
    await expect(lockedStore().remove(scope, source.id)).rejects.toBeInstanceOf(CreativeImageHistoryConflictError);
    expect(await raw()).toBe(before);
    expect(await assets.ownerRefs(owner())).toEqual(refs);
    expect(await lockedStore().list(scope)).toEqual([source]);
    expect(files.counts.remove).toBe(0);
  });

  it("확정한 목록 삭제 뒤 참조 정리 실패는 안전한 여분 참조로 남긴다", async () => {
    const first = result();
    const second = result({ dataUrl: OTHER_PNG });
    await lockedStore().save(scope, first);
    await lockedStore().save(scope, second);
    vi.spyOn(assets, "setOwnerRefs").mockRejectedValueOnce(new Error("참조 정리 실패"));
    await expect(lockedStore().remove(scope, first.id)).resolves.toBeUndefined();
    expect(await lockedStore().list(scope)).toEqual([second]);
    expect(await assets.ownerRefs(owner())).toHaveLength(2);
    expect(files.counts.remove).toBe(0);
  });

  it("가득 찬 기록에서 사용자가 고른 결과를 삭제하면 보관 대기 이미지를 저장할 수 있다", async () => {
    const history = lockedStore();
    const sources = Array.from({ length: CREATIVE_IMAGE_HISTORY_LIMITS.maxResults }, (_, index) => result({ createdAt: index }));
    for (const source of sources) await history.save(scope, source);
    const pending = result({ dataUrl: OTHER_PNG, createdAt: 999 });
    await expect(history.save(scope, pending)).rejects.toThrow(/16개/u);
    const removed = sources[0];
    if (!removed) throw new Error("result required");
    await history.remove(scope, removed.id);
    await history.save(scope, pending);
    const remaining = await history.list(scope);
    expect(remaining).toHaveLength(16);
    expect(remaining).toContainEqual(pending);
    expect(remaining).not.toContainEqual(removed);
    expect(remaining).toEqual(expect.arrayContaining(sources.slice(1)));
    expect(files.counts.remove).toBe(0);
  });

});
