import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../brush/studio-brush-library";
import { openProductBrushLibraryRepository } from "../brush/studio-brush-library-sqlite-repository";
import {
  SqliteUnavailableError,
  openStudioLocalDatabase,
  type StudioLocalDatabase,
} from "./local-database";
import {
  acquireStudioLocalDatabase,
  closeStudioLocalDatabaseRuntime,
  inspectStudioLocalDatabaseHealth,
  probeStudioLocalDatabaseRuntime,
  resetFailedStudioLocalDatabaseOwnership,
  retryFailedStudioLocalDatabaseOpen,
} from "./local-database-runtime";
import { requireStudioLocalDatabaseMaintenanceDatabase } from "./local-database-maintenance";
import { readStudioLocalDatabaseReadyGeneration, subscribeStudioLocalDatabaseReady } from "./local-database-readiness";
import { attachStudioLocalDatabaseWorkerHost, type StudioLocalDatabaseWorkerScopeLike } from "./local-database-worker-host";
import type { StudioLocalDatabaseWorkerDatabase } from "./local-database-worker-database";
import type { StudioLocalDatabaseWorkerClientOptions, StudioLocalDatabaseWorkerLike } from "./local-database-worker-client";
import type { StudioLocalDatabaseWorkerRequest, StudioLocalDatabaseWorkerResponse } from "./local-database-worker-protocol";

const productWorker = vi.hoisted(() => ({
  acquire: vi.fn<(options?: StudioLocalDatabaseWorkerClientOptions) => Promise<StudioLocalDatabase>>(),
  close: vi.fn<() => Promise<void>>(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

vi.mock("./local-database-worker-client", () => ({
  acquireStudioLocalDatabaseWorker: productWorker.acquire,
  closeStudioLocalDatabaseWorker: productWorker.close,
}));

afterEach(async () => {
  await closeStudioLocalDatabaseRuntime();
  productWorker.acquire.mockReset();
  productWorker.close.mockReset();
});

describe("studio local database runtime", () => {
  it("publishes only a successfully opened current generation after explicit recovery", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStudioLocalDatabaseReady(listener);
    const failure = new Error("OPFS unavailable");
    productWorker.acquire.mockRejectedValueOnce(failure);
    productWorker.close.mockResolvedValue(undefined);
    try {
      await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
      await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
      expect(productWorker.acquire).toHaveBeenCalledOnce();
      expect(listener).not.toHaveBeenCalled();
      expect(readStudioLocalDatabaseReadyGeneration()).toBeNull();

      await expect(retryFailedStudioLocalDatabaseOpen()).resolves.toBe(true);
      const database = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
      productWorker.acquire.mockResolvedValue(database);
      await expect(acquireStudioLocalDatabase()).resolves.toBe(database);
      await expect(acquireStudioLocalDatabase()).resolves.toBe(database);
      expect(productWorker.acquire).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenCalledOnce();
      const generation = readStudioLocalDatabaseReadyGeneration();
      expect(generation?.database).toBe(database);
      expect(listener).toHaveBeenCalledWith(generation);
      await closeStudioLocalDatabaseRuntime();
      expect(generation?.isCurrent()).toBe(false);
      expect(readStudioLocalDatabaseReadyGeneration()).toBeNull();
      expect(listener).toHaveBeenCalledOnce();
      unsubscribe();
      await acquireStudioLocalDatabase();
      expect(listener).toHaveBeenCalledOnce();
    } finally { unsubscribe(); }
  });

  it("does not publish a late successful opening after its generation has been closed", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStudioLocalDatabaseReady(listener);
    const pending = deferred<StudioLocalDatabase>();
    const old = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    const next = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(next);
    productWorker.close.mockResolvedValue(undefined);
    try {
      const firstOpening = acquireStudioLocalDatabase();
      const closing = closeStudioLocalDatabaseRuntime();
      const nextOpening = acquireStudioLocalDatabase();
      pending.resolve(old);
      await firstOpening;
      await closing;
      await expect(nextOpening).resolves.toBe(next);
      expect(listener).toHaveBeenCalledOnce();
      expect(readStudioLocalDatabaseReadyGeneration()?.database).toBe(next);
    } finally { unsubscribe(); }
  });


  it("routes the Window product authority through one lazy DedicatedWorker proxy", async () => {
    const database = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire.mockResolvedValue(database);
    productWorker.close.mockResolvedValue(undefined);

    const [first, second] = await Promise.all([
      acquireStudioLocalDatabase(),
      acquireStudioLocalDatabase(),
    ]);

    expect(first).toBe(database);
    expect(second).toBe(database);
    expect(productWorker.acquire).toHaveBeenCalledOnce();
    await closeStudioLocalDatabaseRuntime();
    expect(productWorker.close).toHaveBeenCalledOnce();
    expect(database.close).not.toHaveBeenCalled();
  });

  it("serializes a same-tick product acquire, close, and reopen into distinct generations", async () => {
    const firstDatabase = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    const secondDatabase = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire
      .mockResolvedValueOnce(firstDatabase)
      .mockResolvedValueOnce(secondDatabase);
    productWorker.close.mockResolvedValue(undefined);

    const firstOpening = acquireStudioLocalDatabase();
    const firstClosing = closeStudioLocalDatabaseRuntime();
    const secondOpening = acquireStudioLocalDatabase();

    await expect(firstOpening).resolves.toBe(firstDatabase);
    await expect(firstClosing).resolves.toBeUndefined();
    await expect(secondOpening).resolves.toBe(secondDatabase);

    expect(productWorker.acquire).toHaveBeenCalledTimes(2);
    expect(productWorker.close).toHaveBeenCalledOnce();
    expect(firstDatabase.close).not.toHaveBeenCalled();
    expect(secondDatabase.close).not.toHaveBeenCalled();
  });

  it("reports SQLite and OPFS ready only after the product DedicatedWorker opens", async () => {
    const database = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire.mockResolvedValue(database);
    productWorker.close.mockResolvedValue(undefined);

    await expect(probeStudioLocalDatabaseRuntime()).resolves.toEqual({
      wasm: true,
      opfs: true,
    });
    await expect(acquireStudioLocalDatabase()).resolves.toBe(database);

    expect(productWorker.acquire).toHaveBeenCalledOnce();
  });

  it("reports the retained product-runtime failure without retrying behind diagnostics", async () => {
    productWorker.acquire.mockRejectedValue(new Error("DedicatedWorker OPFS unavailable"));
    productWorker.close.mockResolvedValue(undefined);

    await expect(probeStudioLocalDatabaseRuntime()).resolves.toEqual({
      wasm: false,
      opfs: false,
      reason: "DedicatedWorker OPFS unavailable",
    });
    await expect(probeStudioLocalDatabaseRuntime()).resolves.toEqual({
      wasm: false,
      opfs: false,
      reason: "DedicatedWorker OPFS unavailable",
    });

    expect(productWorker.acquire).toHaveBeenCalledOnce();
  });

  it("coalesces concurrent lazy consumers onto one database open", async () => {
    const close = vi.fn(async () => undefined);
    const database = { close } as unknown as StudioLocalDatabase;
    const open = vi.fn(async () => database);

    const [history, tournament, brushLibrary] = await Promise.all([
      acquireStudioLocalDatabase(open),
      acquireStudioLocalDatabase(open),
      acquireStudioLocalDatabase(open),
    ]);

    expect(open).toHaveBeenCalledOnce();
    expect(history).toBe(database);
    expect(tournament).toBe(database);
    expect(brushLibrary).toBe(database);
    await closeStudioLocalDatabaseRuntime();
    expect(close).toHaveBeenCalledOnce();
  });

  it("retains a failed open for the session but permits retry after explicit reset", async () => {
    const failure = new Error("opfs unavailable");
    const firstOpen = vi.fn(async (): Promise<StudioLocalDatabase> => {
      throw failure;
    });
    await expect(acquireStudioLocalDatabase(firstOpen)).rejects.toBe(failure);
    await expect(acquireStudioLocalDatabase(firstOpen)).rejects.toBe(failure);
    expect(firstOpen).toHaveBeenCalledOnce();

    await closeStudioLocalDatabaseRuntime();
    const database = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    await expect(acquireStudioLocalDatabase(async () => database)).resolves.toBe(database);
  });

  it("명시 소유권 재시도는 정상 연결을 닫거나 새 Worker를 열지 않는다", async () => {
    const database = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire.mockResolvedValue(database);
    await expect(resetFailedStudioLocalDatabaseOwnership()).resolves.toBe(false);
    await acquireStudioLocalDatabase();
    await expect(resetFailedStudioLocalDatabaseOwnership()).resolves.toBe(false);
    expect(productWorker.acquire).toHaveBeenCalledOnce();
    expect(productWorker.close).not.toHaveBeenCalled();
    expect(database.close).not.toHaveBeenCalled();
  });

  it("소유권 경합 외의 실패는 재시도로 폐기하지 않는다", async () => {
    const failure = new Error("disk unavailable");
    productWorker.acquire.mockRejectedValue(failure);
    await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
    await expect(resetFailedStudioLocalDatabaseOwnership()).resolves.toBe(false);
    await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
    expect(productWorker.acquire).toHaveBeenCalledOnce();
    expect(productWorker.close).not.toHaveBeenCalled();
  });

  it("사용자의 저장소 다시 열기는 소유권과 무관한 개방 실패도 복구하고 정상 연결은 유지한다", async () => {
    const failure = new Error("disk unavailable");
    const database = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire.mockRejectedValueOnce(failure).mockResolvedValueOnce(database);
    await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
    await expect(resetFailedStudioLocalDatabaseOwnership()).resolves.toBe(false);
    await expect(retryFailedStudioLocalDatabaseOpen()).resolves.toBe(true);
    await expect(acquireStudioLocalDatabase()).resolves.toBe(database);
    await expect(retryFailedStudioLocalDatabaseOpen()).resolves.toBe(false);
    expect(database.close).not.toHaveBeenCalled();
  });

  it("실패한 동일 세대만 한 번 닫고 다음 명시 획득에서만 새 Worker를 연다", async () => {
    const failure = new SqliteUnavailableError("Studio OPFS SQLite is already owned by another page");
    const database = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire.mockRejectedValueOnce(failure).mockResolvedValueOnce(database);
    productWorker.close.mockResolvedValue(undefined);
    await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
    await expect(Promise.all([
      resetFailedStudioLocalDatabaseOwnership(), resetFailedStudioLocalDatabaseOwnership(),
    ])).resolves.toEqual([true, false]);
    expect(productWorker.close).toHaveBeenCalledOnce();
    expect(productWorker.acquire).toHaveBeenCalledOnce();
    await expect(acquireStudioLocalDatabase()).resolves.toBe(database);
    expect(productWorker.acquire).toHaveBeenCalledTimes(2);
    expect(database.close).not.toHaveBeenCalled();
  });

  it("실패를 기다리는 동안 다른 소비자가 교체한 세대는 건드리지 않는다", async () => {
    const pending = deferred<StudioLocalDatabase>();
    const replacement = { close: vi.fn(async () => undefined) } as unknown as StudioLocalDatabase;
    productWorker.acquire.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(replacement);
    productWorker.close.mockResolvedValue(undefined);
    const oldOpening = acquireStudioLocalDatabase();
    const oldFailure = oldOpening.catch(() => undefined);
    const retry = resetFailedStudioLocalDatabaseOwnership();
    const otherClose = closeStudioLocalDatabaseRuntime({ preserveBrushMemorySession: true });
    const nextOpening = acquireStudioLocalDatabase();
    pending.reject(new SqliteUnavailableError("Studio OPFS SQLite is already owned by another page"));
    await Promise.all([oldFailure, otherClose]);
    await expect(retry).resolves.toBe(false);
    await expect(nextOpening).resolves.toBe(replacement);
    expect(productWorker.close).toHaveBeenCalledOnce();
    expect(replacement.close).not.toHaveBeenCalled();
    await expect(acquireStudioLocalDatabase()).resolves.toBe(replacement);
    expect(productWorker.acquire).toHaveBeenCalledTimes(2);
  });

  it("다른 소유자가 유지되면 명시 재시도 한 번 뒤에도 실패를 유지한다", async () => {
    const failure = new SqliteUnavailableError("Studio OPFS SQLite is already owned by another page");
    productWorker.acquire.mockRejectedValue(failure);
    productWorker.close.mockResolvedValue(undefined);
    await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
    await expect(resetFailedStudioLocalDatabaseOwnership()).resolves.toBe(true);
    await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
    await expect(acquireStudioLocalDatabase()).rejects.toBe(failure);
    expect(productWorker.acquire).toHaveBeenCalledTimes(2);
    expect(productWorker.close).toHaveBeenCalledOnce();
  });

  it("캐릭터 저장 응답을 잃은 워커는 명시적으로 복구하고 새 저장만 전송한다", async () => {
    const client = await vi.importActual<typeof import("./local-database-worker-client")>(
      "./local-database-worker-client",
    );
    const requests: StudioLocalDatabaseWorkerRequest[] = [];
    const workers: StudioLocalDatabaseWorkerLike[] = [];
    const workerFactory = (): StudioLocalDatabaseWorkerLike => {
      const worker: StudioLocalDatabaseWorkerLike = {
        onmessage: null, onerror: null, onmessageerror: null, terminate: vi.fn(),
        postMessage(message) {
          requests.push(message);
          queueMicrotask(() => {
            if (workers[0] === worker && message.kind === "call") {
              worker.onerror?.({ message: "저장 응답 유실" });
              return;
            }
            worker.onmessage?.({ data: {
              version: message.version, kind: "success", requestId: message.requestId, value: undefined,
            } });
          });
        },
      };
      workers.push(worker);
      return worker;
    };
    productWorker.acquire.mockImplementation(options =>
      client.acquireStudioLocalDatabaseWorker({ ...options, workerFactory }));
    productWorker.close.mockImplementation(client.closeStudioLocalDatabaseWorker);
    const first = await acquireStudioLocalDatabase();
    const ready = readStudioLocalDatabaseReadyGeneration();
    const oldBrush = await openProductBrushLibraryRepository();
    const namespace = "studio-character-asset-list-v1";
    const oldStore = first.asAsyncKeyValueStore(namespace);
    await expect(oldStore.set("characters", "첫 저장")).rejects.toMatchObject({
      code: "commit-outcome-unknown", method: "kvSet",
    });
    expect(ready?.isCurrent()).toBe(false);
    expect(readStudioLocalDatabaseReadyGeneration()).toBeNull();
    await expect(probeStudioLocalDatabaseRuntime()).resolves.toMatchObject({ opfs: false, wasm: false });
    await expect(resetFailedStudioLocalDatabaseOwnership()).resolves.toBe(false);
    const oldFailure = productWorker.acquire.mock.calls[0][0]?.onTerminalFailure;
    await expect(Promise.all([
      retryFailedStudioLocalDatabaseOpen(), retryFailedStudioLocalDatabaseOpen(),
    ])).resolves.toEqual([true, false]);
    expect(workers).toHaveLength(1);
    const next = await acquireStudioLocalDatabase();
    const current = readStudioLocalDatabaseReadyGeneration();
    expect(current?.database).toBe(next);
    expect(next).not.toBe(first);
    oldFailure?.(new client.StudioLocalDatabaseWorkerClientError("worker-error", "이전 워커"));
    expect(readStudioLocalDatabaseReadyGeneration()).toBe(current);
    await expect(retryFailedStudioLocalDatabaseOpen()).resolves.toBe(false);
    expect(await openProductBrushLibraryRepository()).not.toBe(oldBrush);
    await expect(oldStore.set("characters", "이전 계정")).rejects.toThrow();
    await next.asAsyncKeyValueStore(namespace).set("characters", "새 저장");
    expect(requests.filter(request => request.kind === "call")).toMatchObject([
      { method: "kvSet", args: [namespace, "characters", "첫 저장"] },
      { method: "kvSet", args: [namespace, "characters", "새 저장"] },
    ]);
  });

  it("닫는 중 처음 연 브러시 보관함은 종료와 서로 기다리지 않고 다음 연결을 쓴다", async () => {
    productWorker.acquire.mockRejectedValueOnce(new Error("첫 연결 실패"))
      .mockRejectedValueOnce(new SqliteUnavailableError("OPFS unavailable"));
    await expect(acquireStudioLocalDatabase()).rejects.toThrow("첫 연결 실패");
    const closing = closeStudioLocalDatabaseRuntime({ preserveBrushMemorySession: true });
    const opening = openProductBrushLibraryRepository();
    await closing;
    await expect(opening).resolves.toMatchObject({ authority: "memory-session" });
    expect(productWorker.acquire).toHaveBeenCalledTimes(2);
  });

  it("재시도 도중 계정까지 종료하면 임시 보관함은 다음 계정으로 넘어가지 않는다", async () => {
    productWorker.acquire.mockRejectedValue(new SqliteUnavailableError("OPFS unavailable"));
    const previous = await openProductBrushLibraryRepository();
    const release = deferred<void>();
    productWorker.close.mockReturnValueOnce(release.promise);
    const retry = retryFailedStudioLocalDatabaseOpen();
    await vi.waitFor(() => expect(productWorker.close).toHaveBeenCalledOnce());
    const write = vi.fn();
    const staleDatabase = acquireStudioLocalDatabase().then(write);
    const staleBrush = openProductBrushLibraryRepository().then(write);
    const shutdown = closeStudioLocalDatabaseRuntime();
    const next = openProductBrushLibraryRepository();
    release.resolve();
    await Promise.all([
      retry, shutdown,
      expect(staleDatabase).rejects.toThrow("이미 종료한 로컬 저장소"),
      expect(staleBrush).rejects.toThrow("이미 종료한 로컬 저장소"),
    ]);
    expect(write).not.toHaveBeenCalled();
    expect(await next).not.toBe(previous);
    expect(productWorker.acquire).toHaveBeenCalledTimes(2);
  });

  it("invalidates the brush catalog generation when the shared database session closes", async () => {
    productWorker.acquire.mockRejectedValue(
      new SqliteUnavailableError("Studio OPFS is already owned by another page"),
    );
    productWorker.close.mockResolvedValue(undefined);

    const first = await openProductBrushLibraryRepository();
    await first.repository.put({
      ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
      id: "session-brush",
      name: "첫 세션",
      createdAt: 1,
      updatedAt: 1,
      pinned: false,
      lastUsedAt: null,
    });

    await closeStudioLocalDatabaseRuntime();
    const reopened = await openProductBrushLibraryRepository();

    expect(reopened).not.toBe(first);
    expect(reopened.authority).toBe("memory-session");
    await expect(reopened.repository.getById("session-brush")).resolves.toBeNull();
    expect(productWorker.acquire).toHaveBeenCalledTimes(2);
  });

  it("명시 소유권 재시도는 현재 탭의 미저장 브러시를 보존한다", async () => {
    productWorker.acquire.mockRejectedValue(
      new SqliteUnavailableError("Studio OPFS is already owned by another page"),
    );
    productWorker.close.mockResolvedValue(undefined);

    const first = await openProductBrushLibraryRepository();
    await first.repository.put({
      ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
      id: "retained-session-brush",
      name: "현재 탭 보존 브러시",
      createdAt: 1,
      updatedAt: 1,
      pinned: false,
      lastUsedAt: null,
    });

    await expect(resetFailedStudioLocalDatabaseOwnership()).resolves.toBe(true);
    const reopened = await openProductBrushLibraryRepository();

    expect(reopened).toBe(first);
    await expect(reopened.repository.getById("retained-session-brush")).resolves
      .toMatchObject({ name: "현재 탭 보존 브러시" });
    expect(productWorker.acquire).toHaveBeenCalledOnce();
  });

  it("preserves a pending fallback when another consumer closes the failed DB generation first", async () => {
    const databaseOpening = deferred<StudioLocalDatabase>();
    productWorker.acquire.mockReturnValue(databaseOpening.promise);
    productWorker.close.mockResolvedValue(undefined);

    const otherConsumer = acquireStudioLocalDatabase();
    const closeAfterFailure = otherConsumer.catch(async () => {
      await closeStudioLocalDatabaseRuntime({ preserveBrushMemorySession: true });
    });
    const brushOpening = openProductBrushLibraryRepository();
    const pendingSave = brushOpening.then((product) => product.repository.put({
      ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
      id: "pending-session-brush",
      name: "경합 중 보존 브러시",
      createdAt: 1,
      updatedAt: 1,
      pinned: false,
      lastUsedAt: null,
    }));

    databaseOpening.reject(
      new SqliteUnavailableError("Studio OPFS is already owned by another page"),
    );
    await Promise.all([closeAfterFailure, pendingSave]);

    const reopened = await openProductBrushLibraryRepository();
    await expect(brushOpening).resolves.toBe(reopened);
    await expect(reopened.repository.getById("pending-session-brush")).resolves
      .toMatchObject({ name: "경합 중 보존 브러시" });
    expect(productWorker.acquire).toHaveBeenCalledOnce();
  });

  it("wires inspectStudioLocalDatabaseHealth() and scrubber maintenance through real Worker RPC without in-memory port fallback", async () => {
    const runtimeSource = readFileSync(
      resolve(__dirname, "./local-database-runtime.ts"),
      "utf8",
    );
    expect(runtimeSource).not.toContain("createInMemorySqliteOpfsPort");

    const actualClient = await vi.importActual<typeof import("./local-database-worker-client")>(
      "./local-database-worker-client",
    );
    let listener: ((event: { readonly data: unknown }) => void) | null = null;
    let workerInstance: {
      onmessage: StudioLocalDatabaseWorkerLike["onmessage"];
      onerror: StudioLocalDatabaseWorkerLike["onerror"];
      onmessageerror: StudioLocalDatabaseWorkerLike["onmessageerror"];
      postMessage: (message: StudioLocalDatabaseWorkerRequest) => void;
      terminate: ReturnType<typeof vi.fn<() => void>>;
    } | null = null;
    const scope: StudioLocalDatabaseWorkerScopeLike = {
      postMessage: (message: StudioLocalDatabaseWorkerResponse) => {
        workerInstance?.onmessage?.({ data: structuredClone(message) });
      },
      addEventListener: (_type, next) => {
        listener = next;
      },
      removeEventListener: (_type, target) => {
        if (listener === target) listener = null;
      },
    };
    attachStudioLocalDatabaseWorkerHost(scope, {
      openDatabase: async () =>
        (await openStudioLocalDatabase({ vfs: "memory" })) as unknown as StudioLocalDatabaseWorkerDatabase,
    });
    const proxy = actualClient.createStudioLocalDatabaseWorkerProxy({
      workerFactory: () => {
        workerInstance = {
          onmessage: null,
          onerror: null,
          onmessageerror: null,
          postMessage: (message) => {
            queueMicrotask(() => listener?.({ data: structuredClone(message) }));
          },
          terminate: vi.fn(),
        };
        return workerInstance;
      },
    });
    productWorker.acquire.mockResolvedValue(proxy);
    productWorker.close.mockImplementation(async () => {
      await proxy.close();
    });

    await proxy.kvSet("autosave", "manuscript-page-1", JSON.stringify({ strokeCount: 4 }));
    const health = await inspectStudioLocalDatabaseHealth();

    expect(health.maintenance.quickCheckPassed).toBe(true);
    expect(health.maintenance.quickCheckMessage).toBe("ok");
    expect(health.maintenance.synchronousMode).toBe(2);
    expect(health.maintenance.pageCount).toBeGreaterThan(0);
    expect(health.maintenance.pageSize).toBeGreaterThan(0);
    expect(health.maintenance.kvEntryCount).toBeGreaterThanOrEqual(1);
    expect(health.walStatus.uncleanShutdownDetected).toBe(false);
    expect(health.tickResult.scrubReport?.status).toBe("healthy");
    expect(health.tickResult.decision.reason).toBe("read-only-health-inspection");
    expect(await proxy.kvList("__wal_scrubber_checkpoints__", { limit: 10 })).toHaveLength(0);

    const maintenance = requireStudioLocalDatabaseMaintenanceDatabase(proxy);
    const checkpoint = await maintenance.executeWalCheckpoint("TRUNCATE");
    expect(checkpoint.mode).toBe("TRUNCATE");
    expect(checkpoint.checkpointGeneration).toBe(1);
    const refreshed = await maintenance.inspectMaintenanceHealth();
    expect(refreshed.checkpointGeneration).toBe(1);
    expect(refreshed.synchronousMode).toBe(2);
  });
});
