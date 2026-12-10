import { afterEach, describe, expect, it, vi } from "vitest";

import { withLayeredStageStorageLock } from "./layered-stage-storage-authority";
import { workbenchStorageKey } from "./layered-stage-storage-and-psd";

function gate() {
  let release: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release() { if (!release) throw new Error("missing resolver"); release(); } };
}

/** 같은 이름만 직렬화하는 Web Locks 계약으로 두 저장 형식의 writer를 실행한다. */
function lockManager() {
  const queues = new Map<string, Promise<unknown>>();
  return {
    request<T>(name: string, work: () => Promise<T>): Promise<T> {
      const next = (queues.get(name) ?? Promise.resolve()).catch(() => undefined).then(work);
      queues.set(name, next.catch(() => undefined));
      return next;
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("레이어 원고 저장 형식 사이의 문서 잠금", () => {
  it.each(["studio-layered-artwork:", "toonstudio:layered-stage:"])(
    "%s writer가 같은 문서에 쓰는 동안 이관을 기다리되 다른 계정은 진행한다", async (prefix) => {
      const locks = lockManager();
      vi.stubGlobal("navigator", { locks });
      const key = workbenchStorageKey("account-a", "same-document");
      const entered = gate();
      const release = gate();
      const historical = locks.request(`${prefix}${key}`, async () => {
        entered.release();
        await release.promise;
      });
      await entered.promise;
      const migrate = vi.fn(async () => "migrated");
      const pending = withLayeredStageStorageLock(key, migrate);
      try {
        await expect(withLayeredStageStorageLock(workbenchStorageKey("account-b", "same-document"), async () => "other-account"))
          .resolves.toBe("other-account");
        expect(migrate).not.toHaveBeenCalled();
      } finally { release.release(); }
      await historical;
      await expect(pending).resolves.toBe("migrated");
      expect(migrate).toHaveBeenCalledOnce();
    },
  );

  it("이관이 실패해도 두 형식의 문서 잠금을 풀어 다음 복구를 허용한다", async () => {
    const locks = lockManager();
    vi.stubGlobal("navigator", { locks });
    const key = workbenchStorageKey("account-a", "same-document");
    await expect(withLayeredStageStorageLock(key, async () => { throw new Error("preservation failed"); }))
      .rejects.toThrow("preservation failed");
    await expect(locks.request(`studio-layered-artwork:${key}`, async () => "legacy"))
      .resolves.toBe("legacy");
    await expect(withLayeredStageStorageLock(key, async () => "retried"))
      .resolves.toBe("retried");
  });

  it("문서 잠금을 지원하지 않으면 이관 쓰기를 시작하지 않는다", async () => {
    vi.stubGlobal("navigator", {});
    const work = vi.fn(async () => "unexpected");
    await expect(withLayeredStageStorageLock(workbenchStorageKey("account-a"), work)).rejects.toThrow(/잠금/u);
    expect(work).not.toHaveBeenCalled();
  });
});
