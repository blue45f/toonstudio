// @vitest-environment node
import { Image, encodePng } from "image-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { persistSession } from "@/platform/auth-session-bridge";
import type { StudioOpfsDirectoryHandleLike } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import {
  deleteStoredBg3dModelV12,
  getStoredBg3dModelByHashV12,
  getStoredBg3dModelV12,
  importVerifiedBg3dModelsAtomicallyV12,
  listBg3dModelLibraryEntriesV12,
  listStoredBg3dModelsV12,
  saveBg3dModelThumbnailV12,
  resolveBg3dModelHashV12,
} from "./bg3d-model-library";
import { loadBg3dTemplatesV12WithLegacyMigration } from "./bg3d-template-library";
import { loadStudioBg3dAssetRightsSources } from "./studio-bg3d-asset-rights-source";
import {
  getStudioBg3dLibrariesAuthority,
  hasUnassignedStudioBg3dAssets,
  STUDIO_BG3D_LIBRARIES_OPFS_ROOT,
  STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE,
  STUDIO_BG3D_LIBRARY_MANIFEST_KEYS,
} from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { loadStudioBg3dModelLibraryModule } from "./studio-bg3d-model-library-loader";
import { createSyntheticGlb } from "./studio-bg3d-skp.test-fixture";

const db = vi.hoisted(() => {
  const rows = new Map<string, string>();
  const key = (namespace: string, slot: string) => JSON.stringify([namespace, slot]);
  const kvGet = vi.fn(async (namespace: string, slot: string) => rows.get(key(namespace, slot)) ?? null);
  const kvSet = vi.fn(async (namespace: string, slot: string, raw: string) => {
    rows.set(key(namespace, slot), raw);
  });
  return { rows, key, kvGet, kvSet };
});
vi.mock("../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => db }));

// 두 계정이 같은 브라우저 루트와 DB를 사용한다. 경로 선택·색인·수명 관리는 실제 OPFS 어댑터에 맡긴다.
const reads: string[] = [];
const files = new Map<string, ArrayBuffer>();
function directory(path = ""): StudioOpfsDirectoryHandleLike {
  return {
    async getDirectoryHandle(name) { return directory(path + name + "/"); },
    async getFileHandle(name, options) {
      const key = path + name;
      if (!files.has(key) && !options?.create) throw new DOMException(key, "NotFoundError");
      return {
        async getFile() {
          reads.push(key);
          const bytes = files.get(key);
          if (!bytes) throw new DOMException(key, "NotFoundError");
          return { size: bytes.byteLength, arrayBuffer: async () => bytes.slice(0) };
        },
        async createWritable() {
          let pending = new ArrayBuffer(0);
          return {
            async write(bytes) { pending = bytes.slice(0); },
            async close() { files.set(key, pending); },
          };
        },
      };
    },
    async removeEntry(name) { files.delete(path + name); },
    async *keys() {
      for (const key of files.keys()) {
        if (key.startsWith(path)) yield key.slice(path.length);
      }
    },
  };
}

function login(userId: string | null) {
  persistSession(userId === null ? null : { user: { id: userId } });
}

function saveModel(commercialUse: boolean) {
  const bytes = createSyntheticGlb({ bin: null, scenes: [{}], nodes: [] });
  const file = new File([bytes.slice()], "찻잔.glb", { type: "model/gltf-binary" });
  return importVerifiedBg3dModelsAtomicallyV12(
    [{ file, rights: { status: "owned", commercialUse } }],
    { executionBackend: "direct", idFactory: () => "model-teacup" },
  );
}

let now = 1_000;
beforeEach(() => {
  login("artist");
  now = 1_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  files.clear();
  reads.length = 0;
  db.rows.clear();
  db.kvSet.mockClear();
  db.kvGet.mockClear();
  vi.stubGlobal("navigator", {
    storage: { getDirectory: async () => directory() },
    locks: { request: async (_name: string, _options: unknown, task: () => Promise<unknown>) => task() },
  });
});

afterEach(() => {
  login(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("한 기기에서 여러 계정이 쓰는 3D 보관함", () => {
  it("여러 모델의 미리보기를 묶어 읽고 다음 목록에서는 실제 색인을 다시 확인한다", async () => {
    const ids = Array.from({ length: 9 }, (_, i) => "model-glass-" + i);
    const previews = ids.map((_, i) => {
      const data = new Uint8Array([i === 8 ? 0 : i, 2, 3, 255]);
      const png = encodePng(new Image(1, 1, { colorModel: "RGBA", data }));
      return "data:image/png;base64," + Buffer.from(png).toString("base64");
    });
    for (const [index, id] of ids.entries()) {
      const bytes = createSyntheticGlb({ bin: null, scenes: [{ name: id }], nodes: [] });
      const file = new File([bytes.slice()], id + ".glb", { type: "model/gltf-binary" });
      await importVerifiedBg3dModelsAtomicallyV12(
        [{ file, rights: { status: "owned", commercialUse: true } }],
        { executionBackend: "direct", idFactory: () => id },
      );
      await saveBg3dModelThumbnailV12(id, previews[index]!);
    }

    reads.length = 0;
    const entries = await listBg3dModelLibraryEntriesV12();
    expect(ids.map(id => entries.find(entry => entry.id === id)?.thumbnail)).toEqual(previews);
    const indexes = reads.filter(key => key.endsWith("/index.json"));
    expect(indexes).toHaveLength(1);
    expect(reads.filter(key => key.includes("/blobs/"))).toHaveLength(8);

    // 한 장은 유실되고 한 장은 같은 크기로 변조됐다. 연결된 GLB는 그대로 남아 있다.
    const blobs = reads.filter(key => key.includes("/blobs/"));
    files.delete(blobs[0]!);
    const damaged = new Uint8Array(files.get(blobs[1]!)!);
    damaged[0] = 0;
    const remaining = await listBg3dModelLibraryEntriesV12();
    const stored = remaining.filter(entry => ids.includes(entry.id));
    expect(stored).toHaveLength(ids.length);
    expect(stored.filter(entry => entry.thumbnail !== null).length).toBeGreaterThanOrEqual(6);
    expect(stored.filter(entry => entry.thumbnail !== null).length).toBeLessThanOrEqual(7);
    for (const entry of stored) expect(entry.canUse).toBe(true);
    const original = await getStoredBg3dModelV12(ids[0]!);
    expect(original?.blob.size).toBeGreaterThan(0);

    // 잠금이 풀린 사이 다른 탭의 저장소가 손상된 경우 이전 색인으로 계속 표시하지 않는다.
    files.delete(indexes[0]!);
    await expect(listBg3dModelLibraryEntriesV12()).rejects.toMatchObject({ code: "corrupt" });
    login("assistant");
    expect((await listBg3dModelLibraryEntriesV12()).some(entry => ids.includes(entry.id))).toBe(false);
  });

  it("원본을 읽는 잠금이 끝나면 이전 읽기 함수로 같은 파일도 다시 열 수 없다", async () => {
    const library = getStudioBg3dLibrariesAuthority();
    const receipt = await library.mutate("models", () => [], async context => {
      const ref = await context.putBlob(new Uint8Array([6]), "image/png");
      return { nextRaw: "미리보기", nextRefs: [ref.hash], result: ref };
    });
    if (!library.withReadSnapshot) throw new Error("읽기 잠금 누락");
    const readLater = await library.withReadSnapshot("models", async context => {
      expect(await context.getBlob(receipt)).toEqual(new Uint8Array([6]));
      return () => context.getBlob(receipt);
    });
    await expect(readLater()).rejects.toMatchObject({ code: "aborted" });
  });

  it("같은 GLB의 권리와 저장 파일을 분리하고 다른 계정에서 삭제 후 만료돼도 원본을 보존한다", async () => {
    const [model] = await saveModel(true);
    if (!model) throw new Error("첫 계정의 GLB 등록 실패");
    const receipt = { hash: model.contentHash, bytes: model.byteSize, mime: model.mime };
    const blobs = () => [...files.keys()].filter(key => key.includes("/blobs/"));
    const first = blobs();
    expect(first).toHaveLength(1);
    login("assistant");
    expect(await listStoredBg3dModelsV12()).toEqual([]);
    await expect(getStudioBg3dLibrariesAuthority().readBlob(receipt)).rejects.toMatchObject({ code: "corrupt" });
    const [other] = await saveModel(false);
    expect(other).toMatchObject({ id: model.id, contentHash: model.contentHash, rights: { commercialUse: false } });
    expect(blobs()).toHaveLength(2);
    now += 301_000;
    await deleteStoredBg3dModelV12(model.id);
    expect(blobs()).toEqual(first);
    login("artist");
    const original = await getStoredBg3dModelV12(model.id);
    expect(original).toMatchObject({ contentHash: model.contentHash, rights: { commercialUse: true } });
    expect(await original?.blob.arrayBuffer()).toEqual(await model.blob.arrayBuffer());
  });

  it("이전 자료의 존재만 알리고 내용을 노출하거나 계정으로 이관하지 않는다", async () => {
    const key = db.key(STUDIO_BG3D_LIBRARIES_SQLITE_NAMESPACE, STUDIO_BG3D_LIBRARY_MANIFEST_KEYS.models);
    const legacy = JSON.stringify({ records: [{ name: "다른 사람의 자료" }] });
    db.rows.set(key, legacy);
    const oldFile = STUDIO_BG3D_LIBRARIES_OPFS_ROOT + "/blobs/keep.glb";
    const bytes = new ArrayBuffer(8);
    files.set(oldFile, bytes);
    const database = await acquireStudioLocalDatabase();
    expect(await hasUnassignedStudioBg3dAssets({ database, isCurrent: () => false })).toBe(false);
    expect(await hasUnassignedStudioBg3dAssets({ database, isCurrent: () => true })).toBe(true);
    expect(await listStoredBg3dModelsV12()).toEqual([]);
    expect(await loadBg3dTemplatesV12WithLegacyMigration()).toMatchObject({
      entries: [], legacyMigration: { importedCount: 0 },
    });
    expect(db.kvSet).not.toHaveBeenCalled();
    await saveModel(true);
    expect(db.rows.get(key)).toBe(legacy);
    expect(files.get(oldFile)).toBe(bytes);
  });

  it("비로그인 자료와 이름이 null인 계정의 모든 목록을 구분한다", async () => {
    login(null);
    const guest = getStudioBg3dLibrariesAuthority();
    const slots = ["models", "templates", "propTemplates", "metadata", "backplates", "materials"] as const;
    for (const slot of slots) {
      await guest.mutate(slot, () => [], async () => ({ nextRaw: slot, nextRefs: [], result: null }));
    }
    login("null");
    for (const slot of slots) expect(await getStudioBg3dLibrariesAuthority().readManifest(slot)).toBeNull();
    login(null);
    for (const slot of slots) expect(await getStudioBg3dLibrariesAuthority().readManifest(slot)).toBe(slot);
    await expect(guest.readManifest("models")).rejects.toMatchObject({ code: "aborted" });
  });

  it("기본 모델 확인과 모듈 로딩 중 계정이 바뀌면 다음 계정의 파일을 읽지 않는다", async () => {
    const hash = "sha256:" + "d".repeat(64);
    const pending = [
      getStoredBg3dModelV12("model-teacup"),
      getStoredBg3dModelByHashV12(hash),
      resolveBg3dModelHashV12(hash),
    ];
    const library = loadStudioBg3dModelLibraryModule();
    login("assistant");
    await Promise.all([
      ...pending.map(read => expect(read).rejects.toMatchObject({ code: "aborted" })),
      expect(library).rejects.toMatchObject({ name: "AbortError" }),
    ]);
    expect(db.kvGet).not.toHaveBeenCalled();
  });

  it("동일 계정 재로그인 전의 늦은 읽기 결과와 커밋 직전의 쓰기를 차단한다", async () => {
    db.kvGet.mockImplementationOnce(async () => {
      login("assistant");
      login("artist");
      return "이전 세션";
    });
    await expect(getStudioBg3dLibrariesAuthority().readManifest("models")).rejects.toMatchObject({ code: "aborted" });
    let checks = 0;
    const pending = getStudioBg3dLibrariesAuthority().mutate("models", () => [], async context => {
      const receipt = await context.putBlob(new Uint8Array([1]), "image/png");
      return {
        nextRaw: "취소한 쓰기", nextRefs: [receipt.hash], result: null,
        assertCurrent() {
          if (++checks === 2) {
            login(null);
            login("artist");
          }
        },
      };
    });
    await expect(pending).rejects.toMatchObject({ code: "aborted" });
    expect(db.kvSet).not.toHaveBeenCalled();
    now += 301_000;
    await getStudioBg3dLibrariesAuthority().mutate("models", () => [], async () => ({
      nextRaw: "다시 저장", nextRefs: [], result: null,
    }));
    expect([...files.keys()].some(key => key.includes("/blobs/"))).toBe(false);
  });

  it("권리와 메타데이터가 서로 다른 세션에서 도착하면 먼저 받은 권리까지 숨긴다", async () => {
    const [model] = await saveModel(true);
    if (!model) throw new Error("첫 계정의 GLB 등록 실패");
    const result = await loadStudioBg3dAssetRightsSources({
      readLibraryRights: async () => new Map([[model.id, model.rights]]),
      readMetadata: async () => {
        login("assistant");
        return [];
      },
    });
    expect(result.failed).toEqual({ library: true, metadata: true });
    expect(result.libraryRightsById.size).toBe(0);
    expect(result.metadataByHash.size).toBe(0);
  });

  it("커밋 후 계정이 바뀌고 응답이 유실돼도 처음 계정에만 한 번 저장하고 결과를 넘기지 않는다", async () => {
    db.kvSet.mockImplementationOnce(async (namespace, slot, value) => {
      db.rows.set(db.key(namespace, slot), value);
      login("assistant");
      throw new Error("저장 응답 유실");
    });
    const pending = getStudioBg3dLibrariesAuthority().mutate("models", () => [], async context => {
      const receipt = await context.putBlob(new Uint8Array([2]), "image/png");
      return { nextRaw: "저장된 원본", nextRefs: [receipt.hash], result: receipt };
    });
    await expect(pending).rejects.toMatchObject({ code: "aborted" });
    expect(db.kvSet).toHaveBeenCalledTimes(1);
    expect(await getStudioBg3dLibrariesAuthority().readManifest("models")).toBeNull();
    login("artist");
    expect(await getStudioBg3dLibrariesAuthority().readManifest("models")).toBe("저장된 원본");
  });
});
