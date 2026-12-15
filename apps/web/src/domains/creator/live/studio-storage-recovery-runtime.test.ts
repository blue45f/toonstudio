import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getStudioReliabilityStatusSnapshot,
  resetStudioReliabilityStatus,
} from "../studio-reliability-status-store";
import {
  configureStudioStorageRecovery,
  isStudioStorageQuotaPressure,
  noteStudioSaveSucceeded,
  reclaimStudioStorage,
  reportStudioAutosaveFailure,
  reportStudioSaveAuthorityDegraded,
  resetStudioStorageRecoveryRuntime,
} from "../storage/storage-recovery-runtime";

import type { StudioOpfsRecoveryRuntime } from "../studio-opfs-recovery-runtime";

function quotaError(): Error {
  const error = new Error("write failed");
  error.name = "QuotaExceededError";
  return error;
}

interface FakeRuntime {
  cleanupQuota: ReturnType<typeof vi.fn>;
  installPageHideFlush: ReturnType<typeof vi.fn>;
}

function createFakeRuntime(
  cleanup: () => Promise<{ removedPaths: string[]; freedBytes: number }>,
): FakeRuntime {
  return {
    cleanupQuota: vi.fn(cleanup),
    installPageHideFlush: vi.fn(() => () => undefined),
  };
}

function install(runtime: FakeRuntime | null): void {
  configureStudioStorageRecovery({
    createRuntime: async () => runtime as unknown as StudioOpfsRecoveryRuntime | null,
    pageHideTarget: null,
    now: () => 42,
  });
}

afterEach(() => {
  resetStudioStorageRecoveryRuntime();
  resetStudioReliabilityStatus();
});

describe("studio storage recovery runtime — no silent save failure", () => {
  it("classifies quota pressure across name, code, and message shapes", () => {
    expect(isStudioStorageQuotaPressure(quotaError())).toBe(true);
    expect(isStudioStorageQuotaPressure({ code: 22 })).toBe(true);
    expect(isStudioStorageQuotaPressure({ code: 1014 })).toBe(true);
    expect(isStudioStorageQuotaPressure(new Error("The quota has been exceeded"))).toBe(
      true,
    );
    expect(isStudioStorageQuotaPressure(new Error("network down"))).toBe(false);
  });

  it("does not treat a follower-tab lease as a failed save", async () => {
    install(createFakeRuntime(async () => ({ removedPaths: [], freedBytes: 0 })));
    const { StudioAutosaveDocumentBusyError } = await import("../storage/autosave-opfs-session");

    await reportStudioAutosaveFailure(new StudioAutosaveDocumentBusyError());
    reportStudioSaveAuthorityDegraded(new StudioAutosaveDocumentBusyError());

    const snapshot = getStudioReliabilityStatusSnapshot();
    expect(snapshot.save).toBeNull();
  });

  it("surfaces an ordinary autosave failure to the user instead of only the console", async () => {
    install(createFakeRuntime(async () => ({ removedPaths: [], freedBytes: 0 })));

    await reportStudioAutosaveFailure(new Error("disk unplugged"));

    const snapshot = getStudioReliabilityStatusSnapshot();
    expect(snapshot.save?.level).toBe("failed");
    expect(snapshot.save?.title).toBe("임시저장하지 못했어요");
    expect(snapshot.save?.detail).toContain("disk unplugged");
    // 쿼터가 아니면 Safe Mode 로 내려가지 않는다 — 품질 저하는 원인이 있을 때만.
    expect(snapshot.safeMode.active).toBe(false);
  });

  it("unwraps Promise.any AggregateError so SQLITE_CORRUPT is visible", async () => {
    install(createFakeRuntime(async () => ({ removedPaths: [], freedBytes: 0 })));

    await reportStudioAutosaveFailure(
      new AggregateError(
        [new Error("SQLITE_CORRUPT: database disk image is malformed")],
        "All promises were rejected",
      ),
    );

    const snapshot = getStudioReliabilityStatusSnapshot();
    expect(snapshot.save?.detail).toContain("SQLITE_CORRUPT");
    expect(snapshot.save?.detail).not.toContain("All promises were rejected");
  });

  it("does not treat a two-tab Promise.any rejection as a save failure", async () => {
    install(createFakeRuntime(async () => ({ removedPaths: [], freedBytes: 0 })));

    await reportStudioAutosaveFailure(
      new AggregateError(
        [
          Object.assign(new Error("OPFS 복구 저널 writer lease가 만료되었거나 교체됐어요."), {
            code: "LEASE_LOST",
          }),
          new Error("SQLite autosave authority is unavailable"),
        ],
        "All promises were rejected",
      ),
    );

    expect(getStudioReliabilityStatusSnapshot().save).toBeNull();
  });

  it("runs the previously dead cleanupQuota on quota pressure and reports the reclaim", async () => {
    const runtime = createFakeRuntime(async () => ({
      removedPaths: ["a", "b"],
      freedBytes: 2_400_000,
    }));
    install(runtime);

    await reportStudioAutosaveFailure(quotaError());

    expect(runtime.cleanupQuota).toHaveBeenCalledTimes(1);
    const snapshot = getStudioReliabilityStatusSnapshot();
    expect(snapshot.save?.level).toBe("failed");
    expect(snapshot.storage?.level).toBe("ok");
    expect(snapshot.storage?.title).toContain("2.4MB");
    // 회수에 성공했으므로 저장소 사유는 해소된다.
    expect(snapshot.safeMode.active).toBe(false);
  });

  it("stays in safe mode when there is nothing left to reclaim", async () => {
    install(createFakeRuntime(async () => ({ removedPaths: [], freedBytes: 0 })));

    await reportStudioAutosaveFailure(quotaError());

    const snapshot = getStudioReliabilityStatusSnapshot();
    expect(snapshot.storage?.level).toBe("failed");
    expect(snapshot.storage?.title).toContain("정리할 수 있는");
    expect(snapshot.safeMode.active).toBe(true);
    expect(snapshot.safeMode.reasons).toContain("storage-pressure");
    expect(snapshot.safeMode.quality.livingInkSuspended).toBe(true);
    // 저장소 압박은 GPU 레인을 끄지 않는다 — 원인에 맞는 저하만 건다.
    expect(snapshot.safeMode.quality.gpuLanesDisabled).toBe(false);
  });

  it("reports a failed reclaim rather than swallowing it", async () => {
    const runtime = createFakeRuntime(async () => {
      throw new Error("lease lost");
    });
    install(runtime);

    await reclaimStudioStorage();

    expect(getStudioReliabilityStatusSnapshot().storage?.title).toContain(
      "되찾지 못했어요",
    );
    expect(getStudioReliabilityStatusSnapshot().storage?.detail).toContain("lease lost");
  });

  it("says so when no durable recovery backend exists at all", async () => {
    install(null);

    await reclaimStudioStorage();

    expect(getStudioReliabilityStatusSnapshot().storage?.level).toBe("failed");
    expect(getStudioReliabilityStatusSnapshot().storage?.title).toContain(
      "되찾을 수 없어요",
    );
  });

  it("reports a durable-authority demotion that used to be swallowed by an empty catch", () => {
    install(null);

    reportStudioSaveAuthorityDegraded(new Error("origin lock unavailable"));

    const snapshot = getStudioReliabilityStatusSnapshot();
    expect(snapshot.save?.level).toBe("degraded");
    expect(snapshot.save?.title).toContain("안전한 임시저장 경로");
    expect(snapshot.save?.detail).toContain("origin lock unavailable");
    expect(snapshot.save?.detail).toContain("탭 메모리");
  });

  it("clears the save channel once a durable save succeeds again", async () => {
    install(null);
    await reportStudioAutosaveFailure(new Error("transient"));
    expect(getStudioReliabilityStatusSnapshot().save).not.toBeNull();

    noteStudioSaveSucceeded("opfs-journal");
    expect(getStudioReliabilityStatusSnapshot().save).toBeNull();
  });

  it("treats OPFS-backed SQLite as durable", () => {
    install(null);
    reportStudioSaveAuthorityDegraded(new Error("OPFS journal unavailable"));

    noteStudioSaveSucceeded("sqlite-fallback");

    expect(getStudioReliabilityStatusSnapshot().save).toBeNull();
  });

  it("installs a pagehide flush so a closing tab still lands its recovery record", async () => {
    const runtime = createFakeRuntime(async () => ({ removedPaths: [], freedBytes: 0 }));
    const target = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    configureStudioStorageRecovery({
      createRuntime: async () => runtime as unknown as StudioOpfsRecoveryRuntime,
      pageHideTarget: target,
      now: () => 1,
    });

    await reclaimStudioStorage();

    expect(runtime.installPageHideFlush).toHaveBeenCalledTimes(1);
    expect(runtime.installPageHideFlush.mock.calls[0]?.[0]).toBe(target);
  });

  it("recognizes wrapped StudioAutosaveDurabilityError and SQLite worker quota errors", async () => {
    const { StudioAutosaveDurabilityError } = await import("../storage/autosave-opfs-error");
    const opfsQuota = new DOMException(
      "FileSystemWritableFileStream::write() failed",
      "QuotaExceededError",
    );
    const workerQuota = Object.assign(
      new Error("sqlite3 result code 13: database or disk is full"),
      {
        name: "StudioLocalDatabaseWorkerRemoteError",
        remoteName: "QuotaExceededError",
        code: 22,
      },
    );
    const wrapped = new StudioAutosaveDurabilityError(
      new AggregateError([opfsQuota, workerQuota], "All promises were rejected"),
    );

    expect(isStudioStorageQuotaPressure(opfsQuota)).toBe(true);
    expect(isStudioStorageQuotaPressure(workerQuota)).toBe(true);
    expect(isStudioStorageQuotaPressure(wrapped)).toBe(true);

    install(createFakeRuntime(async () => ({ removedPaths: [], freedBytes: 0 })));
    await reportStudioAutosaveFailure(wrapped);

    const snapshot = getStudioReliabilityStatusSnapshot();
    expect(snapshot.save?.title).toBe("저장 공간이 부족해 임시저장하지 못했어요");
    expect(snapshot.safeMode.reasons).toContain("storage-pressure");
  });

  it("acquires and releases writer lease on reclaim and clears storage-pressure once save succeeds", async () => {
    let writerHeld = false;
    const acquireWriter = vi.fn(async () => {
      writerHeld = true;
      return { ownerId: "reclaim", epoch: 1, acquiredAt: 1, expiresAt: 100 };
    });
    const releaseWriter = vi.fn(async () => {
      writerHeld = false;
    });
    const runtime = {
      status: () => ({ writer: writerHeld ? { ownerId: "reclaim" } : null }),
      acquireWriter,
      releaseWriter,
      cleanupQuota: vi.fn(async () => {
        if (!writerHeld) throw new Error("WRITER_REQUIRED");
        return { removedPaths: [], freedBytes: 0 };
      }),
      installPageHideFlush: vi.fn(() => () => undefined),
    };
    configureStudioStorageRecovery({
      createRuntime: async () => runtime as unknown as StudioOpfsRecoveryRuntime,
      pageHideTarget: null,
      now: () => 50,
    });

    await reportStudioAutosaveFailure(quotaError());
    expect(acquireWriter).toHaveBeenCalledTimes(1);
    expect(releaseWriter).toHaveBeenCalledTimes(1);
    expect(getStudioReliabilityStatusSnapshot().safeMode.reasons).toContain("storage-pressure");
    expect(getStudioReliabilityStatusSnapshot().storage?.level).toBe("failed");

    noteStudioSaveSucceeded("opfs-journal");
    const afterSuccess = getStudioReliabilityStatusSnapshot();
    expect(afterSuccess.save).toBeNull();
    expect(afterSuccess.storage).toBeNull();
    expect(afterSuccess.safeMode.active).toBe(false);
  });
});
