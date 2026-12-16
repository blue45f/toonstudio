import { describe, expect, it } from "vitest";

import {
  createStudioFreehandInputMemoryBinaryCasState,
  createStudioFreehandInputMemoryBinaryCasStore,
  createStudioFreehandInputOpfsBinaryCasStore,
} from "../drawing/freehand-input-binary-spool-opfs-store";
import { StudioOpfsSyncAccessError } from "../storage/opfs-sync-access-store";
import { sha256HexPortable } from "../studio-sha256";

class MemoryFile {
  bytes = new Uint8Array(0);

  async createSyncAccessHandle() {
    let closed = false;
    return {
      getSize: () => this.bytes.byteLength,
      read: (target: Uint8Array, { at }: { readonly at: number }) => {
        if (closed) throw new Error("closed");
        const available = Math.max(0, Math.min(target.byteLength, this.bytes.byteLength - at));
        target.set(this.bytes.subarray(at, at + available));
        return available;
      },
      write: (source: Uint8Array, { at }: { readonly at: number }) => {
        if (closed) throw new Error("closed");
        const nextLength = Math.max(this.bytes.byteLength, at + source.byteLength);
        if (nextLength !== this.bytes.byteLength) {
          const next = new Uint8Array(nextLength);
          next.set(this.bytes);
          this.bytes = next;
        }
        this.bytes.set(source, at);
        return source.byteLength;
      },
      truncate: (nextSize: number) => {
        const next = new Uint8Array(nextSize);
        next.set(this.bytes.subarray(0, nextSize));
        this.bytes = next;
      },
      flush: () => undefined,
      close: () => {
        closed = true;
      },
    };
  }
}

class MemoryDirectory {
  readonly directories = new Map<string, MemoryDirectory>();
  readonly files = new Map<string, MemoryFile>();

  async getDirectoryHandle(name: string, options?: { readonly create?: boolean }) {
    const current = this.directories.get(name);
    if (current) return current;
    if (!options?.create) throw new DOMException("missing", "NotFoundError");
    const created = new MemoryDirectory();
    this.directories.set(name, created);
    return created;
  }

  async getFileHandle(name: string, options?: { readonly create?: boolean }) {
    const current = this.files.get(name);
    if (current) return current;
    if (!options?.create) throw new DOMException("missing", "NotFoundError");
    const created = new MemoryFile();
    this.files.set(name, created);
    return created;
  }

  async removeEntry(name: string) {
    if (!this.files.delete(name) && !this.directories.delete(name)) {
      throw new DOMException("missing", "NotFoundError");
    }
  }

  async *keys(): AsyncIterable<string> {
    yield* this.directories.keys();
    yield* this.files.keys();
  }
}

class DedicatedWorkerGlobalScope {
  readonly navigator: {
    readonly storage: { readonly getDirectory: () => Promise<MemoryDirectory> };
  };

  constructor(root: MemoryDirectory) {
    this.navigator = { storage: { getDirectory: async () => root } };
  }
}

describe("studio freehand input binary CAS store", () => {
  it("copies memory CAS values, enforces atomic staging offsets, and reopens shared state", async () => {
    const state = createStudioFreehandInputMemoryBinaryCasState();
    const first = createStudioFreehandInputMemoryBinaryCasStore(state);
    const original = new Uint8Array([1, 2, 3]);
    const digest = sha256HexPortable(original);
    await first.putCas("page", digest, original);
    original[0] = 99;
    expect(await first.getCas("page", digest)).toEqual(new Uint8Array([1, 2, 3]));
    const read = await first.getCas("page", digest);
    read![1] = 88;
    expect(await first.getCas("page", digest)).toEqual(new Uint8Array([1, 2, 3]));

    expect(await first.appendStaging("stroke-1", BigInt(0), new Uint8Array([4, 5])))
      .toBe(BigInt(2));
    await expect(first.appendStaging("stroke-1", BigInt(0), new Uint8Array([6])))
      .rejects.toMatchObject({ code: "WRITE_FAILED" });
    expect(state.staging.get("stroke-1.staging")).toEqual(new Uint8Array([4, 5]));

    const reopened = createStudioFreehandInputMemoryBinaryCasStore(state);
    expect(await reopened.getCas("page", digest)).toEqual(new Uint8Array([1, 2, 3]));
    await reopened.removeStaging("stroke-1");
    expect(state.staging.size).toBe(0);
    await first.close();
    await expect(first.getCas("page", digest)).rejects.toMatchObject({
      code: "STORE_CLOSED",
    });
  });

  it("injects a failed operation without mutating existing CAS or staging authority", async () => {
    const state = createStudioFreehandInputMemoryBinaryCasState();
    const store = createStudioFreehandInputMemoryBinaryCasStore(state);
    const bytes = new Uint8Array([7, 8]);
    const digest = sha256HexPortable(bytes);
    state.failNextOperation = "put";
    await expect(store.putCas("page", digest, bytes)).rejects.toMatchObject({
      code: "WRITE_FAILED",
    });
    expect(state.cas.size).toBe(0);
    await expect(store.putCas("page", "0".repeat(64), bytes)).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
    expect(state.cas.size).toBe(0);

    await store.appendStaging("stroke-2", BigInt(0), new Uint8Array([1]));
    state.failNextOperation = "append";
    await expect(store.appendStaging("stroke-2", BigInt(1), new Uint8Array([2])))
      .rejects.toMatchObject({ code: "WRITE_FAILED" });
    expect(state.staging.get("stroke-2.staging")).toEqual(new Uint8Array([1]));
  });

  it("uses Dedicated Worker sync OPFS handles and preserves data across store instances", async () => {
    const root = new MemoryDirectory();
    const scope = new DedicatedWorkerGlobalScope(root);
    const first = await createStudioFreehandInputOpfsBinaryCasStore(scope);
    const page = new Uint8Array([11, 12, 13, 14]);
    const digest = sha256HexPortable(page);
    await first.putCas("page", digest, page);
    await first.putCas("page", digest, page);
    expect(await first.getCas("page", digest)).toEqual(page);
    await first.appendStaging("stroke-opfs", BigInt(0), new Uint8Array([5, 6]));
    await expect(first.appendStaging("stroke-opfs", BigInt(0), new Uint8Array([7])))
      .rejects.toMatchObject({ code: "WRITE_FAILED" });

    const reopened = await createStudioFreehandInputOpfsBinaryCasStore(scope);
    expect(await reopened.getCas("page", digest)).toEqual(page);
    await reopened.removeStaging("stroke-opfs");
    await first.close();
    await reopened.close();
  });

  it("fails closed outside a Dedicated Worker instead of choosing an async main-thread fallback", async () => {
    await expect(createStudioFreehandInputOpfsBinaryCasStore({
      document: {},
      navigator: { storage: { getDirectory: async () => new MemoryDirectory() } },
    })).rejects.toEqual(expect.objectContaining<Partial<StudioOpfsSyncAccessError>>({
      code: "NOT_DEDICATED_WORKER",
    }));
  });

  it("pools open staging SyncAccessHandles per stroke across batches and flushes/closes on remove, close, and error", async () => {
    const root = new MemoryDirectory();
    const openCounts = new Map<string, number>();
    const flushCounts = new Map<string, number>();
    const closeCounts = new Map<string, number>();

    const wrapDir = (dir: MemoryDirectory): MemoryDirectory => ({
      directories: dir.directories,
      files: dir.files,
      getDirectoryHandle: async (name: string, options?: { readonly create?: boolean }) =>
        wrapDir(await dir.getDirectoryHandle(name, options)),
      getFileHandle: async (name: string, options?: { readonly create?: boolean }) => {
        const file = await dir.getFileHandle(name, options);
        return {
          get bytes() { return file.bytes; },
          set bytes(next: Uint8Array<ArrayBuffer>) { file.bytes = next; },
          createSyncAccessHandle: async () => {
            openCounts.set(name, (openCounts.get(name) ?? 0) + 1);
            const raw = await file.createSyncAccessHandle();
            return {
              ...raw,
              flush: () => {
                flushCounts.set(name, (flushCounts.get(name) ?? 0) + 1);
                raw.flush();
              },
              close: () => {
                closeCounts.set(name, (closeCounts.get(name) ?? 0) + 1);
                raw.close();
              },
            };
          },
        };
      },
      removeEntry: (name: string) => dir.removeEntry(name),
      keys: () => dir.keys(),
    }) as unknown as MemoryDirectory;

    const scope = new DedicatedWorkerGlobalScope(wrapDir(root));
    const store = await createStudioFreehandInputOpfsBinaryCasStore(scope);

    // Multi-batch appends on stroke-a reuse 1 open SyncAccessHandle without close/reopen churn.
    expect(await store.appendStaging("stroke-a", BigInt(0), new Uint8Array([1, 2]))).toBe(BigInt(2));
    expect(await store.appendStaging("stroke-a", BigInt(2), new Uint8Array([3, 4]))).toBe(BigInt(4));
    expect(await store.appendStaging("stroke-a", BigInt(4), new Uint8Array([5]))).toBe(BigInt(5));
    expect(openCounts.get("stroke-a.staging")).toBe(1);
    expect(flushCounts.get("stroke-a.staging")).toBe(3);
    expect(closeCounts.get("stroke-a.staging") ?? 0).toBe(0);

    // removeStaging flushes and closes the pooled handle cleanly before removing the entry.
    await store.removeStaging("stroke-a");
    expect(flushCounts.get("stroke-a.staging")).toBe(4);
    expect(closeCounts.get("stroke-a.staging")).toBe(1);

    // On error (stale offset), pooled handle is evicted and closed cleanly so a valid retry opens fresh.
    await store.appendStaging("stroke-err", BigInt(0), new Uint8Array([9]));
    expect(openCounts.get("stroke-err.staging")).toBe(1);
    await expect(store.appendStaging("stroke-err", BigInt(0), new Uint8Array([8])))
      .rejects.toMatchObject({ code: "WRITE_FAILED" });
    expect(closeCounts.get("stroke-err.staging")).toBe(1);
    expect(await store.appendStaging("stroke-err", BigInt(1), new Uint8Array([10]))).toBe(BigInt(2));
    expect(openCounts.get("stroke-err.staging")).toBe(2);

    // Active stroke-b + recovered stroke-err handles are flushed and closed on store.close().
    await store.appendStaging("stroke-b", BigInt(0), new Uint8Array([7, 8]));
    await store.close();
    expect(closeCounts.get("stroke-b.staging")).toBe(1);
    expect(closeCounts.get("stroke-err.staging")).toBe(2);
    expect(flushCounts.get("stroke-b.staging")).toBe(2);
  });
});
