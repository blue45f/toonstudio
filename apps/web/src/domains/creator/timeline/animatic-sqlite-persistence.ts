/**
 * SQLite/OPFS authority for animatic edit-decision metadata.
 *
 * V12 deliberately does not read the former localStorage v1 namespace. Explicit `storage` props
 * in StudioAnimaticTimelinePanel remain a test/embed seam; the product default enters here and
 * stores only validated JSON in the shared V12 database.
 */

import {
  exportStudioAnimaticDocument,
  importStudioAnimaticDocument,
  studioAnimaticStorageKey,
  type StudioAnimaticDocument,
  type StudioAnimaticLoadResult,
  type StudioAnimaticSaveResult,
} from "./animatic-timeline";
import { resolveStudioAnimaticError } from "../status-i18n/studio-producer-error-i18n";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";

import type { StudioLocalDatabase } from "../workspace/local-database";

export const STUDIO_ANIMATIC_SQLITE_NAMESPACE = "studio-animatic-v12";

export interface StudioAnimaticPersistencePort {
  load(workScope: string): Promise<StudioAnimaticLoadResult>;
  save(document: StudioAnimaticDocument): Promise<StudioAnimaticSaveResult>;
}

export interface StudioAnimaticSqlitePersistenceOptions {
  readonly acquireDatabase?: () => Promise<StudioLocalDatabase>;
}

function unavailable(error: unknown, operation: "읽기" | "저장"): StudioAnimaticLoadResult {
  return {
    document: null,
    status: "unavailable",
    error: `SQLite 애니매틱 ${operation} 작업을 끝내지 못했어요: ${
      error instanceof Error ? error.message : String(error)
    }`,
  };
}

export function createStudioAnimaticSqlitePersistence(
  options: StudioAnimaticSqlitePersistenceOptions = {},
): StudioAnimaticPersistencePort {
  const acquireDatabase = options.acquireDatabase ?? acquireStudioLocalDatabase;
  return {
    async load(workScope) {
      try {
        const database = await acquireDatabase();
        const raw = await database.kvGet(
          STUDIO_ANIMATIC_SQLITE_NAMESPACE,
          studioAnimaticStorageKey(workScope),
        );
        if (raw === null) return { document: null, status: "empty" };
        const imported = importStudioAnimaticDocument(raw);
        if (!imported.ok) {
          // LoadResult.error 문자열 집계 경계 — loadStudioAnimaticDocument와 같은 예외 지점(D4).
          return { document: null, status: "invalid", error: resolveStudioAnimaticError(imported.error) };
        }
        if (
          studioAnimaticStorageKey(imported.document.workScope)
          !== studioAnimaticStorageKey(workScope)
        ) {
          return {
            document: null,
            status: "invalid",
            error: "다른 작품 범위의 애니매틱 문서예요.",
          };
        }
        return { document: imported.document, status: "ok" };
      } catch (error) {
        return unavailable(error, "읽기");
      }
    },

    async save(document) {
      const exported = exportStudioAnimaticDocument(document);
      // SaveResult.error 문자열 집계 경계 — saveStudioAnimaticDocument와 같은 예외 지점(D4).
      if (!exported.ok) return { ok: false, error: resolveStudioAnimaticError(exported.error) };
      try {
        const database = await acquireDatabase();
        await database.kvSet(
          STUDIO_ANIMATIC_SQLITE_NAMESPACE,
          studioAnimaticStorageKey(document.workScope),
          exported.json,
        );
        return { ok: true };
      } catch (error) {
        const result = unavailable(error, "저장");
        return { ok: false, error: result.error };
      }
    },
  };
}
