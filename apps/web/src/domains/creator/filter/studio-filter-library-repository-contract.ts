/**
 * Constants, public interfaces, error class, and record normalization helpers
 * for the SQLite-backed Studio filter preset repository.
 */

import {
  isStudioCreatorInstalledFilterPreset,
  type StudioCreatorInstalledFilterPreset,
  type StudioCreatorPackStorage,
} from "../workspace/creator-filter-preset-reader";
import type {
  StudioFilterLibrarySqlCursor,
  StudioLocalDatabase,
  StudioSqlCompareAndRestoreResult,
} from "../workspace/local-database";

export const FILTER_LIBRARY_LEGACY_MIGRATION_NAMESPACE =
  "studio-filter-library-explicit-imports";
export const FILTER_LIBRARY_LEGACY_MIGRATION_KEY =
  "localstorage-array-v1-to-sqlite-v4";
export const FILTER_LIBRARY_LEGACY_MIGRATION_VERSION = 1 as const;
export const FILTER_LIBRARY_DEFAULT_CATEGORY = "creator-pack";
export const STUDIO_FILTER_LIBRARY_V12_FALLBACK_KEY =
  "toonstudio.studio-filter-library.v12.fallback" as const;
export const STUDIO_FILTER_LIBRARY_DATA_POLICY = "discard-existing-studio-data" as const;

export type ProductFilterLibraryAuthority = "sqlite" | "memory-session";

export interface StudioFilterLibraryPreset extends StudioCreatorInstalledFilterPreset {
  readonly category: string;
  readonly favorite: boolean;
  readonly sortOrder: number;
  readonly packageVersion: string;
  readonly packageFingerprint: string;
}

export interface StudioFilterLibraryQuery {
  readonly cursor?: StudioFilterLibrarySqlCursor | null;
  readonly limit?: number;
  readonly search?: string;
  readonly category?: string | null;
  readonly engine?: string | null;
  readonly favorite?: boolean | null;
}

export interface StudioFilterLibraryPage {
  readonly items: readonly StudioFilterLibraryPreset[];
  readonly nextCursor: StudioFilterLibrarySqlCursor | null;
  readonly hasMore: boolean;
  readonly totalCount: number;
}

export interface StudioFilterLibraryRepository {
  query(input?: StudioFilterLibraryQuery): Promise<StudioFilterLibraryPage>;
  getById(id: string): Promise<StudioFilterLibraryPreset | null>;
  put(preset: StudioFilterLibraryPreset): Promise<StudioFilterLibraryPreset>;
  putMany(presets: readonly StudioFilterLibraryPreset[]): Promise<number>;
  delete(id: string): Promise<StudioFilterLibraryPreset | null>;
  deleteMany(ids: readonly string[]): Promise<number>;
  setFavorite(id: string, favorite: boolean): Promise<StudioFilterLibraryPreset | null>;
}

export interface LegacyFilterLibraryMigrationResult {
  readonly status: "imported" | "already-complete" | "empty" | "source-unavailable";
  readonly sourceCount: number;
  readonly insertedCount: number;
}

export interface ProductFilterLibraryRepository {
  readonly authority: ProductFilterLibraryAuthority;
  readonly repository: StudioFilterLibraryRepository;
  readonly legacyDataPolicy: typeof STUDIO_FILTER_LIBRARY_DATA_POLICY;
  /** Product-only stale-install compensation with one SQLite transaction / memory turn. */
  readonly compareAndRestoreInstallSnapshot?: (
    entries: readonly StudioFilterLibraryInstallCompareAndRestoreEntry[],
  ) => Promise<StudioSqlCompareAndRestoreResult>;
  /** Migration CAS seam: inserts only rows that are still absent, never overwriting newer edits. */
  readonly insertMissingInstallSnapshot?: (
    presets: readonly StudioFilterLibraryPreset[],
  ) => Promise<number>;
}

export interface StudioFilterLibraryInstallCompareAndRestoreEntry {
  readonly id: string;
  readonly expected: StudioFilterLibraryPreset;
  readonly restore: StudioFilterLibraryPreset | null;
}

export interface OpenProductFilterLibraryRepositoryOptions {
  /** Explicit legacy/test seam. Product open never reads or writes this storage. */
  readonly storage?: StudioCreatorPackStorage | null;
  readonly acquireDatabase?: () => Promise<StudioLocalDatabase>;
  readonly now?: () => number;
}

export type FilterLibraryRepositoryErrorCode =
  | "corrupt"
  | "read-error"
  | "write-error"
  | "quota-exceeded";

export class FilterLibraryRepositoryError extends Error {
  constructor(
    readonly code: FilterLibraryRepositoryErrorCode,
    message: string,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = "FilterLibraryRepositoryError";
  }
}

export function normalizedFilterLibraryText(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

export function normalizedFilterLibraryCategory(value: string): string {
  const category = normalizedFilterLibraryText(value);
  if (category.length === 0) {
    throw new FilterLibraryRepositoryError("corrupt", "Filter preset category is empty");
  }
  return category;
}

export function canonicalFilterLibraryJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) {
      throw new FilterLibraryRepositoryError(
        "corrupt",
        "Filter preset contains a non-JSON value",
      );
    }
    return encoded;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalFilterLibraryJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalFilterLibraryJson(record[key])}`)
    .join(",")}}`;
}

function finiteTimestamp(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new FilterLibraryRepositoryError(
      "corrupt",
      `Filter preset ${field} must be a non-negative safe integer`,
    );
  }
  return value;
}

function normalizedSortOrder(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new FilterLibraryRepositoryError(
      "corrupt",
      "Filter preset sortOrder must be a safe integer",
    );
  }
  return value;
}

function normalizedPackageMetadata(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new FilterLibraryRepositoryError(
      "corrupt",
      `Filter preset ${field} must be a non-empty string`,
    );
  }
  return value.trim();
}

export function normalizeStudioFilterLibraryPreset(
  input: StudioFilterLibraryPreset,
): StudioFilterLibraryPreset {
  if (!isStudioCreatorInstalledFilterPreset(input)) {
    throw new FilterLibraryRepositoryError(
      "corrupt",
      "Filter preset does not match the normalized Studio engine schema",
    );
  }
  return {
    id: input.id,
    packageId: input.packageId,
    entryId: input.entryId,
    name: input.name,
    engine: input.engine,
    values: { ...input.values },
    installedAt: finiteTimestamp(input.installedAt, "installedAt"),
    updatedAt: finiteTimestamp(input.updatedAt, "updatedAt"),
    category: normalizedFilterLibraryCategory(input.category),
    favorite: input.favorite === true,
    sortOrder: normalizedSortOrder(input.sortOrder),
    packageVersion: normalizedPackageMetadata(input.packageVersion, "packageVersion"),
    packageFingerprint: normalizedPackageMetadata(
      input.packageFingerprint,
      "packageFingerprint",
    ),
  };
}

export function legacyFilterPresetToLibraryPreset(
  preset: StudioCreatorInstalledFilterPreset,
  sortOrder: number,
): StudioFilterLibraryPreset {
  return normalizeStudioFilterLibraryPreset({
    ...preset,
    category: FILTER_LIBRARY_DEFAULT_CATEGORY,
    favorite: false,
    sortOrder,
    packageVersion: "legacy",
    packageFingerprint: "legacy",
  });
}

export function filterLibrarySearchText(preset: StudioFilterLibraryPreset): string {
  return normalizedFilterLibraryText([
    preset.id,
    preset.name,
    preset.packageId,
    preset.entryId,
    preset.engine,
    preset.category,
    preset.packageVersion,
    preset.packageFingerprint,
  ].join("\u0000"));
}
