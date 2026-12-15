import { z } from "zod";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } from "../workspace/local-database-runtime";
import type { StudioAsyncKeyValueStore, StudioLocalDatabase } from "../workspace/local-database";
import { drawingStyleRecipeSchema, type DrawingStyleRecipe } from "./studio-drawing-style-model";

export {
  STYLE_TRAITS, drawingStyleLooks, blankDrawingStyle, describeDrawingStyle, imageLookForDrawingStyle,
  drawingStyleRecipeSchema, drawingStyleVisualProfileSchema, type DrawingStyleRecipe,
} from "./studio-drawing-style-model";

const entrySchema = z.object({ id: z.string().uuid(), recipe: drawingStyleRecipeSchema });
const librarySchema = z.object({ version: z.literal(1), entries: z.array(entrySchema) });
export type SavedDrawingStyle = z.infer<typeof entrySchema>;

const namespace = "studio-drawing-styles-v1";
const libraryKey = "library";

const writes = new Map<string, Promise<void>>();
export interface DrawingStyleWriteOptions {
  readonly signal?: AbortSignal;
  readonly isCurrent?: () => boolean;
}
function assertWriteCurrent(options: DrawingStyleWriteOptions): void {
  if (options.signal?.aborted || options.isCurrent?.() === false) throw new DOMException("그림체 저장을 중단했어요.", "AbortError");
}
function serialWrite<T>(scope: string, work: () => Promise<T>): Promise<T> {
  const run = () => globalThis.navigator?.locks ? navigator.locks.request(scope, work) : work();
  const result = (writes.get(scope) ?? Promise.resolve()).then(run, run);
  const settled = result.then(() => undefined, () => undefined);
  writes.set(scope, settled);
  void settled.then(() => { if (writes.get(scope) === settled) writes.delete(scope); });
  return result;
}

export function createDrawingStyleLibrary(store: StudioAsyncKeyValueStore, scope = namespace) {
  const read = async () => {
    const raw = await store.get(libraryKey);
    if (raw !== null && raw.length > 1_048_576) throw new Error("style-library-too-large");
    return raw === null ? [] : librarySchema.parse(JSON.parse(raw)).entries;
  };
  return {
    list: read,
    save(recipe: DrawingStyleRecipe, original?: SavedDrawingStyle, options: DrawingStyleWriteOptions = {}) {
      const next = drawingStyleRecipeSchema.parse(recipe);
      return serialWrite(scope, async () => {
        assertWriteCurrent(options);
        const entries = await read();
        assertWriteCurrent(options);
        const id = original?.id ?? crypto.randomUUID();
        const prior = entries.find(entry => entry.id === id);
        if (original && (!prior || JSON.stringify(prior.recipe) !== JSON.stringify(original.recipe))) {
          throw new Error("style-conflict");
        }
        if (entries.some(entry => entry.id !== id && entry.recipe.name.normalize("NFKC").toLowerCase() === next.name.normalize("NFKC").toLowerCase())) {
          throw new Error("style-name-in-use");
        }
        if (!prior && entries.length >= 200) throw new Error("style-library-full");
        const entry = { id, recipe: next };
        const updated = prior ? entries.map(item => item.id === id ? entry : item) : [...entries, entry];
        const serialized = JSON.stringify({ version: 1, entries: updated });
        if (serialized.length > 1_048_576) throw new Error("style-library-too-large");
        assertWriteCurrent(options);
        // SQLite 한 행을 커밋한 뒤 다시 읽는다. 실패해도 입력과 기존 보관함은 호출자가 유지한다.
        try { await store.set(libraryKey, serialized); }
        catch (cause) { if (await store.get(libraryKey) !== serialized) throw cause; }
        if (await store.get(libraryKey) !== serialized) throw new Error("style-write-unverified");
        return { entry, entries: updated };
      });
    },
  };
}

const libraries = new WeakMap<StudioLocalDatabase, Map<string, ReturnType<typeof createDrawingStyleLibrary>>>();
async function getLibrary(scope: string, retry: boolean) {
  if (retry) await resetFailedStudioLocalDatabaseOwnership();
  const db = await acquireStudioLocalDatabase();
  const known = libraries.get(db) ?? new Map<string, ReturnType<typeof createDrawingStyleLibrary>>();
  const existing = known.get(scope);
  if (existing) return existing;
  const library = createDrawingStyleLibrary(db.asAsyncKeyValueStore(scope), scope);
  known.set(scope, library); libraries.set(db, known);
  return library;
}
export function getDrawingStyleLibrary(retry = false) {
  return getLibrary(namespace, retry);
}
/** 새 계정별 보관함은 다른 계정과 기존 공용 레거시 행을 자동으로 가져오지 않는다. */
export function getScopedDrawingStyleLibrary(ownerId: string | null, retry = false) {
  if (ownerId !== null && (!ownerId.trim() || ownerId.length > 256)) throw new Error("style-owner-invalid");
  const scope = sha256HexPortable(new TextEncoder().encode(JSON.stringify(["owner", ownerId])));
  return getLibrary(`${namespace}:${scope}`, retry);
}
