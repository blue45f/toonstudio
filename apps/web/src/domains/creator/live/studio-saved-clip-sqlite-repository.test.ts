import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MAX_CLIPS,
  MAX_CLIP_ELEMENTS,
  serializeStudioSavedClipLibrary,
} from "../workspace/clips";
import { openStudioLocalDatabase } from "../workspace/local-database";
import {
  createStudioSavedClipSqliteRepository,
  STUDIO_SAVED_CLIP_SQLITE_KEY,
  STUDIO_SAVED_CLIP_SQLITE_NAMESPACE,
  studioSavedClipLibraryKey,
} from "../workspace/saved-clip-sqlite-repository";

import type { StudioClip } from "../workspace/clips";
import type { StudioLocalDatabase } from "../workspace/local-database";

const ownerScope = "owner-0000000000000001";
const scopedKey = studioSavedClipLibraryKey(ownerScope);
const databases: StudioLocalDatabase[] = [];

async function memoryDatabase(): Promise<StudioLocalDatabase> {
  const database = await openStudioLocalDatabase({ vfs: "memory" });
  databases.push(database);
  return database;
}

function clip(id: string, timestamp = 1): StudioClip {
  return {
    id,
    name: `클립 ${id}`,
    createdAt: timestamp,
    els: [{ y: 2, type: "text", text: "대사", x: 1 }],
  };
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map((database) => database.close()));
});

describe("saved clip SQLite repository", () => {
  it("이전 공용 키를 보존하고 계정과 손님 보관함의 저장·삭제를 서로 분리한다", async () => {
    const database = await memoryDatabase();
    const existing = serializeStudioSavedClipLibrary([clip("공용")]);
    await database.kvSet(STUDIO_SAVED_CLIP_SQLITE_NAMESPACE, STUDIO_SAVED_CLIP_SQLITE_KEY, existing);
    const open = (scope: string) => createStudioSavedClipSqliteRepository({
      ownerScope: scope, acquireDatabase: async () => database,
    });
    const first = open(ownerScope);
    const second = open("owner-0000000000000002");
    const guest = open("guest");
    expect(() => open("")).toThrow(/계정/);
    expect(await Promise.all([first.list(), second.list(), guest.list()])).toEqual([[], [], []]);
    await first.save(clip("same", 1));
    await second.save(clip("same", 2));
    await guest.save(clip("same", 3));
    expect(await open(ownerScope).list()).toEqual([clip("same", 1)]);
    await first.delete("same");
    expect(await first.list()).toEqual([]);
    expect(await second.list()).toEqual([clip("same", 2)]);
    expect(await guest.list()).toEqual([clip("same", 3)]);
    expect(await database.kvGet(STUDIO_SAVED_CLIP_SQLITE_NAMESPACE, STUDIO_SAVED_CLIP_SQLITE_KEY)).toBe(existing);
  });

  it("round-trips stable canonical JSON through real sqlite-wasm", async () => {
    const database = await memoryDatabase();
    const repository = createStudioSavedClipSqliteRepository({ ownerScope, acquireDatabase: async () => database });
    const saved = await repository.save(clip("clip-a", 1_000));

    await expect(database.kvGet(
      STUDIO_SAVED_CLIP_SQLITE_NAMESPACE,
      scopedKey,
    )).resolves.toBe(serializeStudioSavedClipLibrary(saved));
    await expect(createStudioSavedClipSqliteRepository({
      ownerScope, acquireDatabase: async () => database,
    }).list()).resolves.toEqual(saved);
    expect(Object.keys(saved[0]!.els[0] as Record<string, unknown>)).toEqual([
      "text",
      "type",
      "x",
      "y",
    ]);
  });

  it("fails closed for corrupt, duplicate, non-canonical or lossy element JSON", async () => {
    const database = await memoryDatabase();
    const repository = createStudioSavedClipSqliteRepository({ ownerScope, acquireDatabase: async () => database });
    const duplicate = {
      schema: "toonstudio.studio.saved-clips",
      version: 1,
      items: [clip("same"), clip("same", 2)],
    };
    const extra = {
      schema: "toonstudio.studio.saved-clips",
      version: 1,
      items: [{ ...clip("extra"), future: true }],
    };
    for (const raw of ["{broken", JSON.stringify(duplicate), JSON.stringify(extra)]) {
      await database.kvSet(STUDIO_SAVED_CLIP_SQLITE_NAMESPACE, scopedKey, raw);
      await expect(repository.list()).rejects.toMatchObject({ code: "invalid" });
    }

    await database.kvDelete(STUDIO_SAVED_CLIP_SQLITE_NAMESPACE, scopedKey);
    await expect(repository.save({
      ...clip("undefined"),
      els: [{ type: "text", optional: undefined }],
    })).rejects.toMatchObject({ code: "invalid" });
    await expect(repository.save({
      ...clip("nan"),
      els: [{ type: "text", x: Number.NaN }],
    })).rejects.toMatchObject({ code: "invalid" });
  });

  it("surfaces element and item hard limits without truncation", async () => {
    const database = await memoryDatabase();
    const repository = createStudioSavedClipSqliteRepository({ ownerScope, acquireDatabase: async () => database });
    await expect(repository.save({
      ...clip("too-many-elements"),
      els: Array.from({ length: MAX_CLIP_ELEMENTS + 1 }, () => ({ type: "text" })),
    })).rejects.toMatchObject({ code: "invalid" });

    const full = Array.from({ length: MAX_CLIPS }, (_, index) => clip(`clip-${index}`, index + 1));
    const canonical = serializeStudioSavedClipLibrary(full);
    await database.kvSet(STUDIO_SAVED_CLIP_SQLITE_NAMESPACE, scopedKey, canonical);
    await expect(repository.save(clip("overflow", 99))).rejects.toMatchObject({ code: "limit" });
    await expect(database.kvGet(
      STUDIO_SAVED_CLIP_SQLITE_NAMESPACE,
      scopedKey,
    )).resolves.toBe(canonical);
  });

  it("queues save/delete and leaves the last invocation authoritative", async () => {
    const database = await memoryDatabase();
    let releaseFirst!: () => void;
    const blocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let writes = 0;
    const delayed = {
      kvGet: database.kvGet.bind(database),
      kvSet: vi.fn(async (namespace: string, key: string, value: string) => {
        if (++writes === 1) await blocked;
        await database.kvSet(namespace, key, value);
      }),
    } as unknown as StudioLocalDatabase;
    const repository = createStudioSavedClipSqliteRepository({ ownerScope, acquireDatabase: async () => delayed });

    const save = repository.save(clip("queued"));
    const remove = repository.delete("queued");
    await vi.waitFor(() => expect(writes).toBe(1));
    releaseFirst();
    await Promise.all([save, remove]);
    await expect(repository.list()).resolves.toEqual([]);
  });

  it("names the step that failed in plain Korean", async () => {
    const database = await memoryDatabase();
    const full = {
      kvGet: database.kvGet.bind(database),
      kvSet: async () => { throw new Error("disk full"); },
    } as unknown as StudioLocalDatabase;
    const repository = createStudioSavedClipSqliteRepository({ ownerScope, acquireDatabase: async () => full });
    await expect(repository.save(clip("kept"))).rejects.toMatchObject({
      message: "클립 SQLite 저장 작업을 완료하지 못했습니다: disk full",
    });
  });

  it("reports unavailable SQLite instead of using a hidden fallback", async () => {
    const repository = createStudioSavedClipSqliteRepository({
      ownerScope, acquireDatabase: async () => {
        throw new Error("Worker VFS failed");
      },
    });
    await expect(repository.list()).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("Worker VFS failed"),
    });
  });
});
