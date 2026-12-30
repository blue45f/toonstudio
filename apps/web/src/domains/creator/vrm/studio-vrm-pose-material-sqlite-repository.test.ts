import { afterEach, describe, expect, it, vi } from "vitest";

import { persistSession } from "@/platform/auth-session-bridge";
import { studioPoseRowKey } from "../workspace/studio-private-pose-row";
import { openStudioLocalDatabase } from "../workspace/local-database";
import {
  STUDIO_POSE_MATERIAL_KIND,
  STUDIO_POSE_MATERIAL_VERSION,
  STUDIO_POSE_ROTATION_CONVENTION,
  parseStudioPoseMaterial,
  type StudioPoseMaterial,
} from "../character-platform/pose-material";
import {
  STUDIO_POSE_MATERIAL_LIBRARY_KIND,
  STUDIO_POSE_MATERIAL_LIBRARY_VERSION,
  type StudioPoseMaterialLibraryPayload,
} from "../character-platform/pose-material-library";

import {
  createStudioVrmPoseMaterialSqliteRepository,
  parseCanonicalStudioVrmPoseMaterialLibrary,
  STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY,
  STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE,
} from "./studio-vrm-pose-material-sqlite-repository";

import type { StudioLocalDatabase } from "../workspace/local-database";

const opened: StudioLocalDatabase[] = [];

async function memoryDatabase(): Promise<StudioLocalDatabase> {
  const database = await openStudioLocalDatabase({ vfs: "memory" });
  opened.push(database);
  return database;
}

function material(id = "pose-alpha", name = "알파 소재"): StudioPoseMaterial {
  const parsed = parseStudioPoseMaterial({
    kind: STUDIO_POSE_MATERIAL_KIND,
    version: STUDIO_POSE_MATERIAL_VERSION,
    rotationConvention: STUDIO_POSE_ROTATION_CONVENTION,
    id,
    name,
    scope: "upper",
    bones: [{ bone: "head", rotation: [0, 0, 0, 1] }],
    metadata: { description: "", tags: [] },
  });
  if (!parsed) throw new Error("invalid test pose material");
  return parsed;
}

function payload(...materials: StudioPoseMaterial[]): StudioPoseMaterialLibraryPayload {
  return {
    kind: STUDIO_POSE_MATERIAL_LIBRARY_KIND,
    version: STUDIO_POSE_MATERIAL_LIBRARY_VERSION,
    materials,
  };
}

afterEach(async () => {
  persistSession(null);
  await Promise.all(opened.splice(0).map((database) => database.close()));
});

describe("VRM pose-material SQLite repository", () => {
  it("비로그인·개별 계정마다 다른 소재를 열고 기존 소유자 미확인 원문을 보존한다", async () => {
    const database = await memoryDatabase();
    const create = () => createStudioVrmPoseMaterialSqliteRepository({ acquireDatabase: async () => database });
    const legacy = JSON.stringify(payload(material("pose-before")));
    await database.kvSet(STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE, STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY, legacy);
    const guest = create();
    expect((await guest.load()).materials).toEqual([]);
    await guest.save(payload(material("pose-guest")));
    persistSession({ user: { id: "null" } });
    const artist = create();
    expect((await artist.load()).materials).toEqual([]);
    const saved = await artist.save(payload(material("pose-artist")));
    persistSession({ user: { id: "other" } });
    expect((await create().load()).materials).toEqual([]);
    await create().save(payload(material("pose-other")));
    persistSession({ user: { id: "null" } });
    await expect(artist.load()).rejects.toMatchObject({ name: "AbortError" });
    expect(await create().load()).toEqual(saved);
    persistSession(null);
    expect(await create().load()).toEqual(payload(material("pose-guest")));
    expect(await database.kvGet(STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE, STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY)).toBe(legacy);
  });

  it("다른 창에서 지운 소재를 다시 적용하거나 뒤늦은 저장으로 복구할 수 없다", async () => {
    const database = await memoryDatabase();
    const create = () => createStudioVrmPoseMaterialSqliteRepository({ acquireDatabase: async () => database });
    const left = create(), right = create();
    const original = await left.save(payload(material()));
    expect(await right.load()).toEqual(original);
    await left.save(payload());
    await expect(right.checkSnapshot?.()).rejects.toMatchObject({ code: "conflict" });
    await expect(right.save(original)).rejects.toMatchObject({ code: "conflict" });
    expect(await right.load()).toEqual(payload());
    const newer = await right.save(payload(material("pose-new")));
    await expect(left.save(original)).rejects.toMatchObject({ code: "conflict" });
    expect(await left.load()).toEqual(newer);
  });

  it("DB 준비 중 같은 계정으로 재로그인해도 대기 중인 저장은 재개하지 않는다", async () => {
    const database = await memoryDatabase();
    persistSession({ user: { id: "author" } });
    const repository = createStudioVrmPoseMaterialSqliteRepository({
      acquireDatabase: async () => {
        persistSession(null);
        persistSession({ user: { id: "author" } });
        return database;
      },
    });
    await expect(repository.save(payload(material()))).rejects.toMatchObject({ name: "AbortError" });
    expect(await database.kvGet(STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE, studioPoseRowKey(STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY))).toBeNull();
  });

  it("round-trips one strict canonical material library through real sqlite-wasm", async () => {
    const database = await memoryDatabase();
    const repository = createStudioVrmPoseMaterialSqliteRepository({
      acquireDatabase: async () => database,
    });
    const authored = payload(material());

    await expect(repository.load()).resolves.toMatchObject({ materials: [] });
    await expect(repository.save(authored)).resolves.toEqual(authored);
    await expect(repository.load()).resolves.toEqual(authored);
    const raw = await database.kvGet(
      STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY),
    );
    expect(raw).not.toBeNull();
    expect(parseCanonicalStudioVrmPoseMaterialLibrary(raw!)).toEqual(authored);
    expect(STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE).toContain("v12");
  });

  it("fails closed on corrupt, future, and non-canonical rows", async () => {
    const database = await memoryDatabase();
    const repository = createStudioVrmPoseMaterialSqliteRepository({
      acquireDatabase: async () => database,
    });
    await database.kvSet(
      STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY),
      "{broken",
    );
    await expect(repository.load()).rejects.toMatchObject({ code: "invalid" });

    await database.kvSet(
      STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY),
      JSON.stringify({ ...payload(), version: 99 }),
    );
    await expect(repository.load()).rejects.toMatchObject({ code: "invalid" });

    await database.kvSet(
      STUDIO_VRM_POSE_MATERIAL_SQLITE_NAMESPACE,
      studioPoseRowKey(STUDIO_VRM_POSE_MATERIAL_SQLITE_KEY),
      JSON.stringify(payload(material()), null, 2),
    );
    await expect(repository.load()).rejects.toMatchObject({ code: "invalid" });
  });

  it("queues overlapping writes in invocation order", async () => {
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let writes = 0;
    let latest = "";
    const database = {
      kvCompareAndSet: vi.fn(async (_namespace: string, _key: string, expected: string | null, value: string) => {
        if (++writes === 1) await gate;
        expect(expected).toBe(latest || null);
        latest = value;
        return true;
      }),
    } as unknown as StudioLocalDatabase;
    const repository = createStudioVrmPoseMaterialSqliteRepository({
      acquireDatabase: async () => database,
    });

    const first = repository.save(payload(material("pose-same", "첫 저장")));
    const second = repository.save(payload(material("pose-same", "마지막 저장")));
    await vi.waitFor(() => expect(writes).toBe(1));
    releaseFirst();
    await Promise.all([first, second]);
    expect(parseCanonicalStudioVrmPoseMaterialLibrary(latest).materials[0]?.name)
      .toBe("마지막 저장");
  });

  it("surfaces OPFS failure without probing a browser storage fallback", async () => {
    const repository = createStudioVrmPoseMaterialSqliteRepository({
      acquireDatabase: async () => {
        throw new Error("OPFS unavailable");
      },
    });
    await expect(repository.load()).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringContaining("OPFS unavailable"),
    });
  });
});
