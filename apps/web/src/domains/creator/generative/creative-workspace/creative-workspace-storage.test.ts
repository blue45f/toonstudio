import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import {
  creativeBytesDataUrl, creativeImageBytes, creativeScopeKey, parseCreativeWorkspace,
  type CreativeScope, type CreativeWorkspace,
} from "./creative-workspace-model";
import { createCreativeWorkspaceRepository } from "./creative-workspace-storage";

const SCOPE = { ownerId: "account-a", projectId: "project-a" };
const OTHER_SCOPE = { ownerId: "account-b", projectId: "project-a" };
const FIXTURE_REVISION = "11111111-1111-4111-8111-111111111111";
const CREATED_AT = "2026-01-01T00:00:00.000Z";
const key = (scope = SCOPE) => "current:" + creativeScopeKey(scope);
const recordKey = (revision: string, scope = SCOPE) => "revision:" + creativeScopeKey(scope) + ":" + revision;
const owner = (scope = SCOPE) => "studio-creative-workspace:" + creativeScopeKey(scope);

// CRC와 압축 데이터를 갖춘 1×1 PNG: 서로 다른 원본을 실제 CAS로 검증한다.
function solidPng(red: number): Uint8Array<ArrayBuffer> {
  const chunk = (name: string, data: Uint8Array): Uint8Array<ArrayBuffer> => {
    const result = new Uint8Array(data.length + 12);
    const view = new DataView(result.buffer);
    view.setUint32(0, data.length);
    result.set(Array.from(name, (letter) => letter.charCodeAt(0)), 4);
    result.set(data, 8);
    let crc = 0xffffffff;
    for (const byte of result.subarray(4, 8 + data.length)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
    return result;
  };
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, 1);
  view.setUint32(4, 1);
  header[8] = 8;
  header[9] = 6;
  const parts = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", header),
    chunk("IDAT", deflateSync(Uint8Array.of(0, red, 30, 90, 255))), chunk("IEND", new Uint8Array()),
  ];
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}

function board(shade = 10): CreativeWorkspace {
  return {
    schemaVersion: 1, title: "작업 " + shade,
    assets: [{
      id: "asset-" + shade, name: "original-" + shade + ".png",
      dataUrl: creativeBytesDataUrl(solidPng(shade), "image/png"), width: 1, height: 1,
      createdAt: CREATED_AT, favorite: false, prompt: "원본 출처", provider: "local",
    }],
    items: [{
      id: "item-" + shade, kind: "image", assetId: "asset-" + shade,
      x: 20, y: 20, width: 160, height: 160, text: "검토", color: "#91b6ed",
      comments: [{ id: "comment-" + shade, text: "보존할 댓글", createdAt: CREATED_AT }],
    }],
  };
}

function fixture(value = board(), scope = SCOPE, revision = FIXTURE_REVISION) {
  return {
    schemaVersion: 1, scope, revision, savedAt: CREATED_AT, title: value.title, items: value.items,
    assets: value.assets.map(({ dataUrl, ...metadata }) => {
      const image = creativeImageBytes(dataUrl);
      return { ...metadata, ref: {
        hash: "sha256:" + createHash("sha256").update(image.bytes).digest("hex"),
        bytes: image.bytes.length, mime: image.mime,
      } };
    }),
  };
}

function harness() {
  const values = new Map<string, string>();
  const kv = {
    get: vi.fn(async (entry: string) => values.get(entry) ?? null),
    set: vi.fn(async (entry: string, value: string) => { values.set(entry, value); }),
    delete: vi.fn(async (entry: string) => { values.delete(entry); }),
  };
  const fs = createStudioOpfsMemoryFileSystem();
  const cas = createStudioOpfsAssetStore({
    fs, compressionScope: {},
    digest: async (bytes) => Uint8Array.from(createHash("sha256").update(bytes).digest()).buffer,
  });
  const lockKeys: string[] = [];
  const tails = new Map<string, Promise<unknown>>();
  const exclusive = <T>(scopeKey: string, task: () => Promise<T>): Promise<T> => {
    lockKeys.push(scopeKey);
    const pending = (tails.get(scopeKey) ?? Promise.resolve()).then(task, task);
    tails.set(scopeKey, pending.catch(() => undefined));
    return pending;
  };
  const repository = createCreativeWorkspaceRepository({ metadata: async () => kv, assets: async () => cas, exclusive });
  const seed = (record: unknown, scope: CreativeScope = SCOPE, revision = FIXTURE_REVISION) => {
    values.set(recordKey(revision, scope), JSON.stringify(record));
    values.set(key(scope), JSON.stringify({ scope, revision }));
  };
  return { values, kv, fs, cas, repository, lockKeys, seed };
}

describe("creative-workspace-storage 범위와 정본", () => {
  it("없는 범위는 빈 저장본으로 응답하고 다른 범위를 읽지 않는다", async () => {
    const h = harness();
    expect(await h.repository.load(SCOPE)).toBeNull();
    expect(h.values.size).toBe(0);
    expect(h.kv.get).toHaveBeenCalledWith(key());
    expect(h.lockKeys).toEqual([creativeScopeKey(SCOPE)]);
  });

  it("계정·프로젝트별 메타데이터를 분리하고 CAS 원본과 댓글을 왕복한다", async () => {
    const h = harness();
    const a = board(10);
    const b = board(20);
    const project = { ...SCOPE, projectId: "project-b" };
    const first = await h.repository.save(SCOPE, a, null);
    await h.repository.save(OTHER_SCOPE, b, null);
    await h.repository.save(project, { ...a, title: "다른 프로젝트" }, null);
    expect(await h.repository.load(SCOPE)).toMatchObject({ ...first, value: a });
    expect((await h.repository.load(OTHER_SCOPE))?.value).toEqual(b);
    expect((await h.repository.load(project))?.value.title).toBe("다른 프로젝트");
    expect([...h.values.values()].join("")).not.toContain("data:image/");
    expect(await h.cas.list()).toHaveLength(2);
    expect(new Set(h.lockKeys)).toEqual(new Set([SCOPE, OTHER_SCOPE, project].map(creativeScopeKey)));
    expect(await h.cas.get(fixture(a).assets[0].ref.hash, { verify: true })).toEqual(solidPng(10));
  });

  it("저장 시작 시 입력을 복사하여 비동기 저장 중 원본 변경이 섞이지 않는다", async () => {
    const h = harness();
    const value = board();
    const expected = parseCreativeWorkspace(value);
    const put = h.cas.put.bind(h.cas);
    vi.spyOn(h.cas, "put").mockImplementationOnce(async (bytes, options) => {
      value.title = "뒤늦은 변경";
      value.assets[0].name = "changed.png";
      value.items[0].comments[0].text = "changed";
      return put(bytes, options);
    });
    await h.repository.save(SCOPE, value, null);
    expect((await h.repository.load(SCOPE))?.value).toEqual(expected);
  });

  it("로드한 객체 수정은 다음 로드 및 CAS 원본에 영향을 주지 않는다", async () => {
    const h = harness();
    const value = board();
    await h.repository.save(SCOPE, value, null);
    const loaded = await h.repository.load(SCOPE);
    if (!loaded) throw new Error("저장본 누락");
    loaded.value.assets[0].name = "수정";
    loaded.value.items[0].comments[0].text = "수정";
    expect((await h.repository.load(SCOPE))?.value).toEqual(value);
    expect(await h.cas.get(fixture(value).assets[0].ref.hash, { verify: true })).toEqual(solidPng(10));
  });

  it("기존 revision과 다른 저장 요청은 원본 쓰기 전에 충돌로 거부한다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(), null);
    const put = vi.spyOn(h.cas, "put");
    const before = new Map(h.values);
    await expect(h.repository.save(SCOPE, board(20), null)).rejects.toMatchObject({ code: "conflict" });
    await expect(h.repository.save(SCOPE, board(20), FIXTURE_REVISION)).rejects.toMatchObject({ code: "conflict" });
    expect(put).not.toHaveBeenCalled();
    expect(h.values).toEqual(before);
    expect((await h.repository.load(SCOPE))?.revision).toBe(first.revision);
  });

  it("같은 범위의 동시 최초 저장은 하나만 커밋한다", async () => {
    const h = harness();
    const results = await Promise.allSettled([
      h.repository.save(SCOPE, board(10), null),
      h.repository.save(SCOPE, board(20), null),
    ]);
    expect(results[0].status).toBe("fulfilled");
    expect(results[1]).toMatchObject({ status: "rejected", reason: { code: "conflict" } });
    expect((await h.repository.load(SCOPE))?.value).toEqual(board(10));
    expect(await h.cas.list()).toHaveLength(1);
  });

  it("새 record를 쓴 뒤 포인터가 변경되면 경쟁 저장본을 덮어쓰지 않는다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(10), null);
    const second = await h.repository.save(SCOPE, board(20), first.revision);
    const competing = JSON.stringify({ scope: SCOPE, revision: first.revision });
    h.kv.set.mockImplementation(async (entry, value) => {
      h.values.set(entry, value);
      if (entry.startsWith("revision:")) h.values.set(key(), competing);
    });
    await expect(h.repository.save(SCOPE, board(30), second.revision)).rejects.toMatchObject({ code: "conflict" });
    expect(h.values.get(key())).toBe(competing);
    expect((await h.repository.load(SCOPE))?.value).toEqual(board(10));
  });

  it("잘못된 입력은 저장소 쓰기 전에 거부한다", async () => {
    const h = harness();
    const value = board();
    value.assets[0].width = 2;
    const put = vi.spyOn(h.cas, "put");
    await expect(h.repository.save(SCOPE, value, null)).rejects.toThrow();
    expect(h.kv.set).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
});

describe("creative-workspace-storage 손상과 무결성", () => {
  it.each(["pointer", "record"] as const)("다른 범위의 %s를 현재 계정에 적용하지 않는다", async (target) => {
    const h = harness();
    h.seed(fixture());
    if (target === "pointer") h.values.set(key(), JSON.stringify({ scope: OTHER_SCOPE, revision: FIXTURE_REVISION }));
    else h.values.set(recordKey(FIXTURE_REVISION), JSON.stringify(fixture(board(), OTHER_SCOPE)));
    const get = vi.spyOn(h.cas, "get");
    await expect(h.repository.load(SCOPE)).rejects.toMatchObject({ code: "corrupt" });
    expect(get).not.toHaveBeenCalled();
  });

  it.each(["missing", "changed"] as const)("원본이 %s 상태이면 읽기·덮어쓰기를 중단하고 포인터를 보존한다", async (damage) => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(), null);
    const entry = (await h.cas.list())[0];
    if (!entry) throw new Error("CAS 원본 누락");
    if (damage === "missing") await h.fs.remove(entry.path);
    else {
      const changed = solidPng(10);
      changed[changed.length - 1] ^= 1;
      await h.fs.write(entry.path, changed);
    }
    const before = h.values.get(key());
    const put = vi.spyOn(h.cas, "put");
    const get = vi.spyOn(h.cas, "get");
    await expect(h.repository.load(SCOPE)).rejects.toThrow();
    await expect(h.repository.save(SCOPE, board(20), first.revision)).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledWith(entry.hash, { verify: true });
    expect(h.values.get(key())).toBe(before);
  });

  it.each(["bytes", "mime", "dimensions"] as const)("저장 메타데이터의 %s와 원본이 다르면 복원하지 않는다", async (field) => {
    const h = harness();
    const saved = await h.repository.save(SCOPE, board(), null);
    const stored = fixture(board(), SCOPE, saved.revision);
    if (field === "bytes") stored.assets[0].ref.bytes += 1;
    if (field === "mime") stored.assets[0].ref.mime = "image/jpeg";
    if (field === "dimensions") stored.assets[0].width = 2;
    h.values.set(recordKey(saved.revision), JSON.stringify(stored));
    await expect(h.repository.load(SCOPE)).rejects.toThrow();
  });

  it.each(["budget", "asset-ids", "item-ids", "ref-type"] as const)("비정상 %s record는 CAS를 읽기 전에 거부한다", async (reason) => {
    const h = harness();
    const stored = fixture();
    let malformed: unknown = stored;
    if (reason === "budget") malformed = { ...stored, assets: Array.from({ length: 5 }, (_, index) => ({
      ...stored.assets[0], id: "a-" + index, ref: { ...stored.assets[0].ref, bytes: 12 * 1024 * 1024 },
    })) };
    if (reason === "asset-ids") malformed = { ...stored, assets: [stored.assets[0], stored.assets[0]] };
    if (reason === "item-ids") malformed = { ...stored, items: [stored.items[0], stored.items[0]] };
    if (reason === "ref-type") malformed = { ...stored, assets: [{ ...stored.assets[0], ref: { ...stored.assets[0].ref, bytes: "70" } }] };
    h.seed(malformed);
    const get = vi.spyOn(h.cas, "get");
    await expect(h.repository.load(SCOPE)).rejects.toMatchObject({ code: "corrupt" });
    expect(get).not.toHaveBeenCalled();
  });

  it.each(["bytes", "mime", "same-length-content"] as const)("CAS가 잘못된 %s 결과를 돌려주면 커밋하지 않는다", async (damage) => {
    const h = harness();
    const put = h.cas.put.bind(h.cas);
    if (damage !== "same-length-content") vi.spyOn(h.cas, "put").mockImplementation(async (bytes, options) => {
      const result = await put(bytes, options);
      return { ...result, ref: {
        ...result.ref, ...(damage === "bytes" ? { bytes: result.ref.bytes + 1 } : { mime: "image/jpeg" }),
      } };
    });
    else {
      const get = h.cas.get.bind(h.cas);
      vi.spyOn(h.cas, "get").mockImplementation(async (hash, options) => {
        const bytes = await get(hash, options);
        if (bytes) bytes[bytes.length - 1] ^= 1;
        return bytes;
      });
    }
    await expect(h.repository.save(SCOPE, board(), null)).rejects.toMatchObject({ code: "corrupt" });
    expect(h.values.has(key())).toBe(false);
  });

  it("이전 포인터가 있더라도 손상된 최신 record 대신 조용히 복원하지 않는다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(10), null);
    const second = await h.repository.save(SCOPE, board(20), first.revision);
    h.values.set(recordKey(second.revision), "{");
    await expect(h.repository.load(SCOPE)).rejects.toMatchObject({ code: "corrupt" });
    expect(h.values.has(recordKey(first.revision))).toBe(true);
    expect(h.values.get(key())).toContain(second.revision);
  });
});

describe("creative-workspace-storage 부분 저장과 취소", () => {
  it("배치 중 두 번째 원본 쓰기가 실패해도 기존 포인터와 원본을 보존한다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(10), null);
    const before = h.values.get(key());
    const next = board(20);
    next.assets.push(...board(30).assets);
    const put = h.cas.put.bind(h.cas);
    let calls = 0;
    vi.spyOn(h.cas, "put").mockImplementation(async (bytes, options) => {
      calls += 1;
      if (calls === 2) throw new Error("disk full");
      return put(bytes, options);
    });
    await expect(h.repository.save(SCOPE, next, first.revision)).rejects.toThrow("disk full");
    expect(h.values.get(key())).toBe(before);
    await h.cas.sweep({ graceMs: 0 });
    expect((await h.repository.load(SCOPE))?.value).toEqual(board(10));
    expect(await h.cas.list()).toHaveLength(1);
  });

  it("새 revision 쓰기가 실패하면 기존 저장본이 계속 현재로 남는다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(10), null);
    const before = h.values.get(key());
    h.kv.set.mockImplementation(async () => { throw new Error("metadata unavailable"); });
    await expect(h.repository.save(SCOPE, board(20), first.revision)).rejects.toThrow("metadata unavailable");
    expect(h.values.get(key())).toBe(before);
    await h.cas.sweep({ graceMs: 0 });
    expect((await h.repository.load(SCOPE))?.value).toEqual(board(10));
  });

  it("메타데이터 쓰기 확인 응답을 잃어도 실제 읽기 결과가 같으면 저장을 인정한다", async () => {
    const h = harness();
    h.kv.set.mockImplementation(async (entry, value) => {
      h.values.set(entry, value);
      throw new Error("ack lost");
    });
    const receipt = await h.repository.save(SCOPE, board(), null);
    expect((await h.repository.load(SCOPE))?.revision).toBe(receipt.revision);
    expect((await h.repository.load(SCOPE))?.value).toEqual(board());
  });

  it("저장됐다는 응답만 있고 읽기로 확인되지 않는 revision은 커밋하지 않는다", async () => {
    const h = harness();
    h.kv.set.mockResolvedValue(undefined);
    await expect(h.repository.save(SCOPE, board(), null)).rejects.toMatchObject({ code: "unverified" });
    expect(h.values.has(key())).toBe(false);
  });

  it("보관 pin을 다시 읽어 확인할 수 없으면 현재 포인터를 만들지 않는다", async () => {
    const h = harness();
    vi.spyOn(h.cas, "setOwnerRefs").mockResolvedValue([]);
    await expect(h.repository.save(SCOPE, board(), null)).rejects.toMatchObject({ code: "unverified" });
    expect(h.values.has(key())).toBe(false);
  });

  it("이미 취소된 요청은 메타데이터와 원본을 쓰지 않는다", async () => {
    const h = harness();
    const controller = new AbortController();
    controller.abort();
    const put = vi.spyOn(h.cas, "put");
    await expect(h.repository.save(SCOPE, board(), null, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await expect(h.repository.load(SCOPE, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(put).not.toHaveBeenCalled();
    expect(h.kv.set).not.toHaveBeenCalled();
  });

  it("원본 쓰기 직후 취소하면 기존 저장본을 유지하고 새 원본은 회수할 수 있다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(10), null);
    const controller = new AbortController();
    const put = h.cas.put.bind(h.cas);
    vi.spyOn(h.cas, "put").mockImplementation(async (bytes, options) => {
      const result = await put(bytes, options);
      controller.abort();
      return result;
    });
    await expect(h.repository.save(SCOPE, board(20), first.revision, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await h.cas.sweep({ graceMs: 0 });
    expect((await h.repository.load(SCOPE))?.value).toEqual(board(10));
    expect(await h.cas.list()).toHaveLength(1);
  });

  it("현재 포인터가 커밋된 뒤의 취소를 실패로 보고해 저장 성공을 숨기지 않는다", async () => {
    const h = harness();
    const controller = new AbortController();
    h.kv.set.mockImplementation(async (entry, value) => {
      h.values.set(entry, value);
      if (entry === key()) controller.abort();
    });
    const receipt = await h.repository.save(SCOPE, board(), null, controller.signal);
    expect(controller.signal.aborted).toBe(true);
    expect((await h.repository.load(SCOPE))?.revision).toBe(receipt.revision);
  });
});

describe("creative-workspace-storage 보관 pin과 GC", () => {
  it("현재 및 직전 revision 원본만 유지하고 더 오래된 원본을 안전하게 회수한다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(10), null);
    const second = await h.repository.save(SCOPE, board(20), first.revision);
    await h.cas.sweep({ graceMs: 0 });
    expect(await h.cas.list()).toHaveLength(2);
    const third = await h.repository.save(SCOPE, board(30), second.revision);
    expect(new Set(await h.cas.ownerRefs(owner()))).toEqual(new Set([
      fixture(board(20)).assets[0].ref.hash, fixture(board(30)).assets[0].ref.hash,
    ]));
    expect(h.values.has(recordKey(first.revision))).toBe(false);
    expect(h.values.has(recordKey(second.revision))).toBe(true);
    const swept = await h.cas.sweep({ graceMs: 0 });
    expect(swept.removed.map((entry) => entry.hash)).toEqual([fixture(board(10)).assets[0].ref.hash]);
    expect(await h.cas.get(fixture(board(20)).assets[0].ref.hash, { verify: true })).toEqual(solidPng(20));
    expect(await h.repository.load(SCOPE)).toMatchObject({ revision: third.revision, value: board(30) });
  });

  it("다른 계정이 같은 원본을 보관 중이면 오래된 원본도 GC에서 살아남는다", async () => {
    const h = harness();
    await h.repository.save(OTHER_SCOPE, board(10), null);
    const first = await h.repository.save(SCOPE, board(10), null);
    const second = await h.repository.save(SCOPE, board(20), first.revision);
    await h.repository.save(SCOPE, board(30), second.revision);
    const swept = await h.cas.sweep({ graceMs: 0 });
    expect(swept.removed).toEqual([]);
    expect((await h.repository.load(OTHER_SCOPE))?.value).toEqual(board(10));
    expect(await h.cas.list()).toHaveLength(3);
  });

  it("커밋 후 pin 정리 실패는 복구 가능한 저장 성공으로 알린다", async () => {
    const h = harness();
    const first = await h.repository.save(SCOPE, board(10), null);
    const setOwnerRefs = h.cas.setOwnerRefs.bind(h.cas);
    let calls = 0;
    vi.spyOn(h.cas, "setOwnerRefs").mockImplementation(async (name, hashes) => {
      calls += 1;
      if (calls === 2) throw new Error("cleanup unavailable");
      return setOwnerRefs(name, hashes);
    });
    const receipt = await h.repository.save(SCOPE, board(20), first.revision);
    expect(receipt.cleanupPending).toBe(true);
    await h.cas.sweep({ graceMs: 0 });
    expect((await h.repository.load(SCOPE))?.value).toEqual(board(20));
    expect(await h.cas.get(fixture(board(10)).assets[0].ref.hash, { verify: true })).toEqual(solidPng(10));
  });
});

