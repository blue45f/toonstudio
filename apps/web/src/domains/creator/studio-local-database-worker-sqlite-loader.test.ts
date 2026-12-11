import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { loadStudioLocalDatabaseWorkerSqlite } from "./studio-local-database-worker-sqlite-loader";

import type { StudioSqliteApiHandle } from "./studio-local-database";

describe("Studio local database Worker sqlite-wasm loader", () => {
  it("disables only unused proxy VFS installers while preserving SAH-pool authority", async () => {
    const globalObject: { sqlite3ApiConfig?: unknown } = {};
    const api = {} as StudioSqliteApiHandle;
    const initializer = vi.fn(async () => {
      expect(globalObject.sqlite3ApiConfig).toEqual({
        disable: {
          vfs: {
            opfs: true,
            "opfs-vfs": true,
            "opfs-wl": true,
          },
        },
        wasmfsOpfsDir: false,
      });
      expect(globalObject.sqlite3ApiConfig).not.toMatchObject({
        disable: { vfs: { "opfs-sahpool": true } },
      });
      return api;
    });

    await expect(loadStudioLocalDatabaseWorkerSqlite({
      globalObject,
      loadWasmUrl: async () => "/assets/sqlite3-test.wasm",
      loadModule: async () => ({ default: initializer }),
    })).resolves.toBe(api);

    expect(initializer).toHaveBeenCalledOnce();
    expect(globalObject).not.toHaveProperty("sqlite3ApiConfig");
  });

  it.each([
    "/@fs/shared-dependencies/sqlite3.wasm",
    "/toonstudio/assets/sqlite3-6dca8fb1.wasm",
  ])("passes the Vite-resolved asset URL %s to the actual bootstrap", async (wasmUrl) => {
    const globalObject: { sqlite3ApiConfig?: unknown } = {};
    const api = {} as StudioSqliteApiHandle;
    const initializer = vi.fn(async (
      { locateFile }: { readonly locateFile: (filename: string) => string },
    ) => {
      expect(locateFile("sqlite3.wasm")).toBe(wasmUrl);
      return api;
    });

    await expect(loadStudioLocalDatabaseWorkerSqlite({
      globalObject,
      loadWasmUrl: async () => wasmUrl,
      loadModule: async () => ({ default: initializer }),
    })).resolves.toBe(api);

    expect(initializer).toHaveBeenCalledOnce();
    expect(globalObject).not.toHaveProperty("sqlite3ApiConfig");
  });

  it("rejects an unexpected bootstrap asset and releases bootstrap ownership", async () => {
    const globalObject: { sqlite3ApiConfig?: unknown } = {};
    const api = {} as StudioSqliteApiHandle;
    await expect(loadStudioLocalDatabaseWorkerSqlite({
      globalObject,
      loadWasmUrl: async () => "/assets/sqlite3-test.wasm",
      loadModule: async () => ({
        default: async ({ locateFile }) => {
          locateFile("sqlite3-opfs-async-proxy.js");
          return api;
        },
      }),
    })).rejects.toThrow("Unexpected sqlite-wasm bootstrap asset: sqlite3-opfs-async-proxy.js");
    expect(globalObject).not.toHaveProperty("sqlite3ApiConfig");
  });

  it("releases bootstrap ownership without initializing SQLite when the asset import fails", async () => {
    const globalObject: { sqlite3ApiConfig?: unknown } = {};
    const loadModule = vi.fn();
    await expect(loadStudioLocalDatabaseWorkerSqlite({
      globalObject,
      loadModule,
      loadWasmUrl: async () => { throw new Error("wasm asset import failed"); },
    })).rejects.toThrow("wasm asset import failed");
    expect(loadModule).not.toHaveBeenCalled();
    expect(globalObject).not.toHaveProperty("sqlite3ApiConfig");
  });

  it("clears bootstrap ownership after initialization failure", async () => {
    const globalObject: { sqlite3ApiConfig?: unknown } = {};
    await expect(loadStudioLocalDatabaseWorkerSqlite({
      globalObject,
      loadWasmUrl: async () => "/assets/sqlite3-test.wasm",
      loadModule: async () => ({
        default: async () => {
          throw new Error("wasm initialization failed");
        },
      }),
    })).rejects.toThrow("wasm initialization failed");
    expect(globalObject).not.toHaveProperty("sqlite3ApiConfig");
  });

  it("fails closed instead of overwriting another initializer's bootstrap config", async () => {
    const existing = { owner: "other-sqlite-initializer" };
    const globalObject: { sqlite3ApiConfig?: unknown } = { sqlite3ApiConfig: existing };
    const loadModule = vi.fn();
    const loadWasmUrl = vi.fn();

    await expect(loadStudioLocalDatabaseWorkerSqlite({ globalObject, loadModule, loadWasmUrl }))
      .rejects.toThrow("already owned");
    expect(globalObject.sqlite3ApiConfig).toBe(existing);
    expect(loadModule).not.toHaveBeenCalled();
    expect(loadWasmUrl).not.toHaveBeenCalled();
  });

  it("keeps SQLite and every unused proxy VFS inside the product DedicatedWorker", () => {
    const workerSource = readFileSync(
      new URL("./studio-local-database.worker.ts", import.meta.url),
      "utf8"
    );
    const loaderSource = readFileSync(
      new URL("./studio-local-database-worker-sqlite-loader.ts", import.meta.url),
      "utf8"
    );
    const runtimeSource = readFileSync(
      new URL("./studio-local-database-runtime.ts", import.meta.url),
      "utf8"
    );

    expect(workerSource).toContain("loadStudioLocalDatabaseWorkerSqlite");
    expect(workerSource).toContain('vfs: "opfs"');
    expect(workerSource).not.toContain('vfs: "memory"');
    expect(loaderSource).toContain("opfs: true");
    expect(loaderSource).toContain('"opfs-vfs": true');
    expect(loaderSource).toContain('"opfs-wl": true');
    expect(loaderSource).toContain("wasmfsOpfsDir: false");
    expect(loaderSource).toContain('import("@sqlite.org/sqlite-wasm/sqlite3.wasm?url")');
    expect(loaderSource).not.toContain('"opfs-sahpool": true');
    expect(runtimeSource).toContain("acquireStudioLocalDatabaseWorker");
    expect(runtimeSource).not.toContain("@sqlite.org/sqlite-wasm");
    expect(runtimeSource).not.toContain('vfs: "memory"');
    expect(runtimeSource).not.toContain("localStorage");
  });
});
