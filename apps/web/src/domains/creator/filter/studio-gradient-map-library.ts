import { SqliteUnavailableError, type StudioLocalDatabase } from "../workspace/local-database";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import type { GradientMap } from "../workspace/gradient-map";
import { gradientMapFromFilterParams, gradientMapToFilterParams } from "./studio-gradient-map-params";

const NAMESPACE = "studio-gradient-map-presets-v1";
const KEY = "library";
type Preset = { name: string; map: GradientMap };
export type GradientLibrarySnapshot = { authority: "sqlite" | "memory-session"; items: Preset[] };

function decodeLibrary(raw: string | null): Preset[] {
  if (raw === null) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error("그라데이션 프리셋 목록이 손상됐어요.");
  const names = new Set<string>();
  return rows.map((row: unknown) => {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string" || !row[0].trim()
        || names.has(row[0]) || !row[1] || typeof row[1] !== "object" || row[1].preset !== "custom") {
      throw new Error("저장된 그라데이션 프리셋 항목이 올바르지 않아요.");
    }
    const map = gradientMapFromFilterParams(row[1]);
    if (!map) throw new Error("저장된 그라데이션 지점을 복원할 수 없어요.");
    names.add(row[0]);
    return { name: row[0], map };
  });
}

export function createGradientPresetLibrary(
  openDatabase: () => Promise<Pick<StudioLocalDatabase, "kvGet" | "kvSet">> = acquireStudioLocalDatabase,
) {
  let session: Preset[] | null = null;
  let writes: Promise<void> = Promise.resolve();

  async function database() {
    if (session) return null;
    try {
      return await openDatabase();
    } catch (error) {
      const missingWorker = typeof Worker !== "function" && error instanceof Error
        && error.name === "StudioLocalDatabaseWorkerClientError" && "code" in error && error.code === "worker-construction-failed";
      if (!(error instanceof SqliteUnavailableError) && !missingWorker) throw error;
      session ??= [];
      return null;
    }
  }

  async function read(db: Awaited<ReturnType<typeof database>>): Promise<GradientLibrarySnapshot> {
    return db
      ? { authority: "sqlite", items: decodeLibrary(await db.kvGet(NAMESPACE, KEY)) }
      : { authority: "memory-session", items: [...(session ?? [])] };
  }

  return {
    async list() {
      await writes;
      return read(await database());
    },
    save(name: string, map: GradientMap): Promise<GradientLibrarySnapshot> {
      const task = writes.then(async () => {
        const trimmed = name.trim();
        if (!trimmed) throw new Error("프리셋 이름이 비어 있어요.");
        const db = await database();
        const current = await read(db);
        const items = [...current.items.filter((preset) => preset.name !== trimmed), { name: trimmed, map }]
          .sort((a, b) => a.name.localeCompare(b.name));
        if (db) {
          const rows = items.map((preset) => [preset.name, gradientMapToFilterParams(preset.map)]);
          await db.kvSet(NAMESPACE, KEY, JSON.stringify(rows));
        } else {
          session = items;
        }
        return { authority: current.authority, items };
      });
      writes = task.then(() => undefined, () => undefined);
      return task;
    },
  };
}

/** 같은 탭의 패널은 하나의 저장 대기열과 임시 세션을 공유한다. */
export const gradientPresetLibrary = createGradientPresetLibrary();
