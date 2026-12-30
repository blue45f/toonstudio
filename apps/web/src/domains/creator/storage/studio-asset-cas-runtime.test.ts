import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioProductAssetCasStore,
  STUDIO_ASSET_CAS_INDEX_LOCK_NAME,
  type StudioAssetCasLockManager,
} from "./studio-asset-cas-runtime";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createStudioOpfsAssetStore } from "./opfs-asset-store";

import type { StudioOpfsFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";

function locksFixture() {
  const tails = new Map<string, Promise<void>>();
  const requests: string[] = [];
  const waiters = new Set<{ name: string; count: number; resolve: () => void }>();
  const count = (name: string) => requests.filter((value) => value === name).length;
  const manager: StudioAssetCasLockManager = {
    request<T>(name: string, _options: { readonly mode: "exclusive" }, task: () => Promise<T>): Promise<T> {
      requests.push(name);
      const previous = tails.get(name) ?? Promise.resolve();
      const result = previous.then(task, task);
      tails.set(name, result.then(() => undefined, () => undefined));
      for (const waiter of waiters) {
        if (count(waiter.name) < waiter.count) continue;
        waiters.delete(waiter);
        waiter.resolve();
      }
      return result;
    },
  };
  return {
    manager,
    requests,
    count,
    waitForRequests(name: string, expected: number): Promise<void> {
      if (count(name) >= expected) return Promise.resolve();
      return new Promise((resolve) => waiters.add({ name, count: expected, resolve }));
    },
  };
}

function pausedIndexFileSystem() {
  const disk = createStudioOpfsMemoryFileSystem();
  type Pause = { entered: ReturnType<typeof Promise.withResolvers<void>>; resume: ReturnType<typeof Promise.withResolvers<void>> };
  let pending: Pause | null = null;
  const fs: StudioOpfsFileSystem = {
    ...disk,
    async write(path, bytes) {
      const pause = path === "index.json" ? pending : null;
      if (pause) {
        pending = null;
        pause.entered.resolve();
        await pause.resume.promise;
      }
      await disk.write(path, bytes);
    },
  };
  return {
    fs,
    disk,
    pauseNextIndexWrite() {
      const pause: Pause = { entered: Promise.withResolvers<void>(), resume: Promise.withResolvers<void>() };
      pending = pause;
      return pause;
    },
  };
}

const bytes = (value: string) => new TextEncoder().encode(value);
const exclusive = { mode: "exclusive" } as const;
const missingHash = `sha256:${"0".repeat(64)}`;

afterEach(() => vi.unstubAllGlobals());

describe("공유 OPFS CAS의 제품 잠금과 최신 색인 읽기", () => {
  it.each(["색인 누락", "파일 누락", "파일 잘림"] as const)("%s 상태의 새 참조를 거부하고 이전 색인을 보존한다", async (fault) => {
    const fs = createStudioOpfsMemoryFileSystem();
    const { manager } = locksFixture();
    const store = createStudioProductAssetCasStore({ fs, lockManager: manager });
    const previous = await store.put(bytes("이전 원고"));
    const incoming = await store.put(bytes("새 원고의 픽셀"));
    await store.setOwnerRefs("document", [previous.ref.hash]);
    if (fault === "파일 누락") await fs.remove(incoming.entry.path);
    if (fault === "파일 잘림") await fs.write(incoming.entry.path, Uint8Array.of(1));
    const invalid = fault === "색인 누락" ? missingHash : incoming.ref.hash;
    const before = fs.snapshot();

    await expect(store.setOwnerRefs("document", [previous.ref.hash, invalid])).rejects.toMatchObject({ code: "INTEGRITY_FAILED" });
    expect(await store.ownerRefs("document")).toEqual([previous.ref.hash]);
    expect(fs.snapshot()).toEqual(before);
  });

  it("이미 보호 중인 누락 참조는 같은 문서와 지정한 복구 사본에서만 이어받는다", async () => {
    const fs = createStudioOpfsMemoryFileSystem();
    await createStudioOpfsAssetStore({ fs }).setOwnerRefs("legacy-document", [missingHash]);
    const store = createStudioProductAssetCasStore({ fs, lockManager: locksFixture().manager });
    await expect(store.setOwnerRefs("unrelated", [missingHash])).rejects.toMatchObject({ code: "INTEGRITY_FAILED" });
    const next = await store.put(bytes("새 원본"));
    await store.setOwnerRefs("legacy-document", [missingHash, next.ref.hash]);
    await store.setOwnerRefs("recovery", [missingHash, next.ref.hash], { retainFromOwner: "legacy-document" });
    expect(await store.ownerRefs("recovery")).toEqual([missingHash, next.ref.hash]);
    await store.setOwnerRefs("legacy-document", []);
    expect(await store.ownerRefs("recovery")).toEqual([missingHash, next.ref.hash]);
  });

  it("파일 확인과 참조 저장 사이에 다른 인스턴스의 회수가 끼어들지 못한다", async () => {
    const disk = createStudioOpfsMemoryFileSystem();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let observedPath: string | undefined;
    const fs: StudioOpfsFileSystem = {
      ...disk,
      async size(path) {
        if (path === observedPath) {
          observedPath = undefined;
          entered.resolve();
          await resume.promise;
        }
        return disk.size(path);
      },
    };
    const locks = locksFixture();
    const first = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    const second = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    const saved = await first.put(bytes("회수 경계의 원본"));
    observedPath = saved.entry.path;
    const requested = locks.count(STUDIO_ASSET_CAS_INDEX_LOCK_NAME);
    const pin = first.setOwnerRefs("document", [saved.ref.hash]);
    const checkedBeforePublish = await Promise.race([entered.promise.then(() => true), pin.then(() => false)]);
    try {
      expect(checkedBeforePublish).toBe(true);
      const sweep = second.sweep({ graceMs: 0 });
      await locks.waitForRequests(STUDIO_ASSET_CAS_INDEX_LOCK_NAME, requested + 2);
      resume.resolve();
      await pin;
      expect((await sweep).removed).toEqual([]);
      expect(await second.get(saved.ref.hash, { verify: true })).toEqual(bytes("회수 경계의 원본"));
    } finally {
      resume.resolve();
    }
  });

  it("이미 읽은 인스턴스도 다른 탭이 추가하거나 삭제한 바이트와 원장을 즉시 확인한다", async () => {
    const fs = createStudioOpfsMemoryFileSystem();
    const { manager } = locksFixture();
    vi.stubGlobal("navigator", { locks: manager });
    const first = createStudioProductAssetCasStore({ fs });
    const second = createStudioProductAssetCasStore({ fs });
    expect(await second.list()).toEqual([]);

    const payload = bytes("다른 탭에서 저장한 픽셀");
    const saved = await first.put(payload, { mime: "application/octet-stream" });
    expect(await second.get(saved.ref.hash, { verify: true })).toEqual(payload);
    expect(await second.has(saved.ref.hash)).toBe(true);
    expect(await second.stat(saved.ref.hash)).toEqual(saved.entry);
    expect(await second.list()).toEqual([saved.entry]);

    await first.delete(saved.ref.hash);
    expect(await second.get(saved.ref.hash)).toBeNull();
    expect(await second.has(saved.ref.hash)).toBe(false);
    expect(await second.stat(saved.ref.hash)).toBeNull();
    expect(await second.list()).toEqual([]);
  });

  it("두 독립 인스턴스의 겹친 blob 발행이 서로의 색인 항목을 덮지 않는다", async () => {
    const { fs, pauseNextIndexWrite } = pausedIndexFileSystem();
    const locks = locksFixture();
    const first = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    const second = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    const pause = pauseNextIndexWrite();
    const firstWrite = first.put(bytes("첫 원고 RGBA"));
    await pause.entered.promise;
    const secondWrite = second.put(bytes("다른 원고 RGBA"));
    try {
      // 잠금이 빠진 구현도 두 번째 쓰기를 끝내도록 한다. 이후 실제 색인 손실로 실패해야 한다.
      await Promise.race([
        locks.waitForRequests(STUDIO_ASSET_CAS_INDEX_LOCK_NAME, 2),
        secondWrite.then(() => undefined),
      ]);
    } finally {
      pause.resume.resolve();
    }
    const [a, b] = await Promise.all([firstWrite, secondWrite]);
    const reopened = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    expect(await reopened.get(a.ref.hash, { verify: true })).toEqual(bytes("첫 원고 RGBA"));
    expect(await reopened.get(b.ref.hash, { verify: true })).toEqual(bytes("다른 원고 RGBA"));
    expect((await reopened.list()).map((entry) => entry.hash).sort()).toEqual([a.ref.hash, b.ref.hash].sort());
  });

  it("서로 다른 문서의 겹친 owner 갱신과 한 문서의 정리가 다른 원고를 보존한다", async () => {
    const { fs, pauseNextIndexWrite } = pausedIndexFileSystem();
    const locks = locksFixture();
    const first = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    const second = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    const a = await first.put(bytes("보관할 첫 문서"));
    const b = await second.put(bytes("보관할 두 번째 문서"));
    const requested = locks.count(STUDIO_ASSET_CAS_INDEX_LOCK_NAME);
    const pause = pauseNextIndexWrite();
    const protectFirst = first.setOwnerRefs("workbench:document-a", [a.ref.hash]);
    await pause.entered.promise;
    const protectSecond = second.setOwnerRefs("workbench:document-b", [b.ref.hash]);
    try {
      await Promise.race([
        locks.waitForRequests(STUDIO_ASSET_CAS_INDEX_LOCK_NAME, requested + 2),
        protectSecond.then(() => undefined),
      ]);
    } finally {
      pause.resume.resolve();
    }
    await Promise.all([protectFirst, protectSecond]);
    expect(await second.ownerRefs("workbench:document-a")).toEqual([a.ref.hash]);
    expect(await first.ownerRefs("workbench:document-b")).toEqual([b.ref.hash]);
    await first.setOwnerRefs("workbench:document-a", []);
    const swept = await first.sweep({ graceMs: 0 });
    expect(swept.removed.map((entry) => entry.hash)).toEqual([a.ref.hash]);
    expect(await second.get(b.ref.hash, { verify: true })).toEqual(bytes("보관할 두 번째 문서"));
  });

  it.each([
    "toonstudio-studio-asset-library-v12",
    "toonstudio-studio-custom-font-library-v12",
    "workbench:scoped-document-lock",
  ])("상위 %s 잠금 안에서도 raw CAS 저장과 참조 보호를 완료한다", async (outerLock) => {
    const fs = createStudioOpfsMemoryFileSystem();
    const locks = locksFixture();
    const store = createStudioProductAssetCasStore({ fs, lockManager: locks.manager });
    const ref = await locks.manager.request(outerLock, exclusive, async () => {
      const saved = await store.put(bytes("중첩된 저장"));
      await store.setOwnerRefs("nested-document", [saved.ref.hash]);
      return saved.ref;
    });
    expect(await store.get(ref.hash, { verify: true })).toEqual(bytes("중첩된 저장"));
    expect(await store.ownerRefs("nested-document")).toEqual([ref.hash]);
    expect(locks.requests).toEqual([outerLock, STUDIO_ASSET_CAS_INDEX_LOCK_NAME, STUDIO_ASSET_CAS_INDEX_LOCK_NAME]);
  });

  it("잠금이 없으면 기존 자료 읽기만 허용하고 모든 변경은 파일 접근 전에 거절한다", async () => {
    const fs = createStudioOpfsMemoryFileSystem();
    const { manager } = locksFixture();
    const writer = createStudioProductAssetCasStore({ fs, lockManager: manager });
    const saved = await writer.put(bytes("기존 원본"));
    vi.stubGlobal("navigator", {});
    const readOnly = createStudioProductAssetCasStore({ fs });
    expect(await readOnly.get(saved.ref.hash, { verify: true })).toEqual(bytes("기존 원본"));
    const before = { ...fs.counts };
    for (const mutate of [
      () => readOnly.put(bytes("거절할 원본")),
      () => readOnly.setOwnerRefs("blocked-owner", [saved.ref.hash]),
      () => readOnly.delete(saved.ref.hash),
      () => readOnly.sweep({ graceMs: 0 }),
      () => readOnly.rebuildIndex(),
    ]) {
      await expect(mutate()).rejects.toMatchObject({ code: "unavailable", subcode: "webLocksUnavailable" });
    }
    expect(fs.counts).toEqual(before);
    expect(await writer.get(saved.ref.hash, { verify: true })).toEqual(bytes("기존 원본"));
  });

  it("잠금 진입 거절을 보존하고 파일을 쓰지 않는다", async () => {
    const fs = createStudioOpfsMemoryFileSystem();
    const denial = new DOMException("Lock request denied", "SecurityError");
    const lockManager: StudioAssetCasLockManager = { request: () => Promise.reject(denial) };
    const store = createStudioProductAssetCasStore({ fs, lockManager });
    await expect(store.put(bytes("저장하지 않을 원본"))).rejects.toMatchObject({
      code: "unavailable", subcode: "webLocksUnavailable", cause: denial,
    });
    expect(fs.counts).toEqual({ read: 0, write: 0, remove: 0, list: 0 });
  });

  it("실제 저장 실패는 원래 오류로 반환하고 다음 인스턴스의 저장을 막지 않는다", async () => {
    const disk = createStudioOpfsMemoryFileSystem();
    const failure = new DOMException("Storage full", "QuotaExceededError");
    let failNext = true;
    const fs: StudioOpfsFileSystem = {
      ...disk,
      async write(path, value) {
        if (failNext) { failNext = false; throw failure; }
        await disk.write(path, value);
      },
    };
    const { manager } = locksFixture();
    const first = createStudioProductAssetCasStore({ fs, lockManager: manager });
    const second = createStudioProductAssetCasStore({ fs, lockManager: manager });
    await expect(first.put(bytes("실패할 저장"))).rejects.toBe(failure);
    const saved = await second.put(bytes("다음 정상 저장"));
    expect(await first.get(saved.ref.hash, { verify: true })).toEqual(bytes("다음 정상 저장"));
  });
});
