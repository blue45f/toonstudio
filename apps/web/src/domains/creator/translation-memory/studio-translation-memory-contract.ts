import type {
  StudioTranslationMemoryGlossaryConflict,
  StudioTranslationMemoryGlossaryRule,
} from "../studio-translation-glossary";

export const STUDIO_TRANSLATION_MEMORY_VERSION = 1;
export const STUDIO_TRANSLATION_MEMORY_KIND =
  "toonstudio.translation-memory";
export const STUDIO_TRANSLATION_MEMORY_STORAGE_KEY =
  "toonstudio-studio-translation-memory:v1";

export const STUDIO_TRANSLATION_MEMORY_MAX_ENTRIES = 2_000;
export const STUDIO_TRANSLATION_MEMORY_MAX_TOTAL_CHARS = 1_000_000;
export const STUDIO_TRANSLATION_MEMORY_MAX_SOURCE_CHARS = 4_000;
export const STUDIO_TRANSLATION_MEMORY_MAX_TRANSLATION_CHARS = 8_000;
export const STUDIO_TRANSLATION_MEMORY_MAX_SPEAKER_CHARS = 160;
export const STUDIO_TRANSLATION_MEMORY_MAX_SCOPE_CHARS = 200;
export const STUDIO_TRANSLATION_MEMORY_MAX_REVISION_CHARS = 160;
export const STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_BYTES = 2_000_000;
export const STUDIO_TRANSLATION_MEMORY_MAX_EXPORT_BYTES = 1_500_000;
export const STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_CANDIDATES =
  STUDIO_TRANSLATION_MEMORY_MAX_ENTRIES * 4;
export const STUDIO_TRANSLATION_MEMORY_FUZZY_THRESHOLD = 0.86;
export const STUDIO_TRANSLATION_MEMORY_MAX_FUZZY_SUGGESTIONS = 3;

export type StudioTranslationMemoryStatus =
  | "draft"
  | "reviewed"
  | "approved";

export interface StudioTranslationMemoryEntry {
  readonly version: typeof STUDIO_TRANSLATION_MEMORY_VERSION;
  readonly id: string;
  readonly workScope: string;
  readonly sourceText: string;
  readonly speaker: string;
  readonly sourceLocale: string;
  readonly targetLocale: string;
  readonly translation: string;
  readonly status: StudioTranslationMemoryStatus;
  readonly sourceHash: string;
  readonly sourceRevision: string;
  readonly stale: boolean;
  readonly glossaryConflicts: readonly StudioTranslationMemoryGlossaryConflict[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface StudioTranslationMemoryQuery {
  readonly workScope: string;
  readonly sourceText: string;
  readonly speaker?: string;
  readonly sourceLocale: string;
  readonly targetLocale: string;
  readonly sourceRevision: string | number;
}

export interface CreateStudioTranslationMemoryEntryInput
  extends StudioTranslationMemoryQuery {
  readonly translation: string;
  readonly status?: StudioTranslationMemoryStatus;
  readonly glossaryRules?: readonly StudioTranslationMemoryGlossaryRule[];
  readonly now?: number;
}

export interface StudioTranslationMemoryExactMatch {
  readonly kind: "exact";
  readonly entry: StudioTranslationMemoryEntry;
  readonly stale: boolean;
  readonly glossaryConflicts: readonly StudioTranslationMemoryGlossaryConflict[];
  readonly reusable: boolean;
}

export interface StudioTranslationMemoryFuzzySuggestion {
  readonly kind: "fuzzy";
  readonly entry: StudioTranslationMemoryEntry;
  readonly score: number;
  readonly autoApply: false;
  readonly glossaryConflicts: readonly StudioTranslationMemoryGlossaryConflict[];
  readonly reusable: boolean;
}

export interface StudioTranslationMemoryQueryResult {
  readonly exact: StudioTranslationMemoryExactMatch | null;
  readonly fuzzy: readonly StudioTranslationMemoryFuzzySuggestion[];
}

export type StudioTranslationMemoryStorage = Pick<
  Storage,
  "getItem" | "setItem"
>;

export interface StudioTranslationMemoryLoadResult {
  readonly entries: readonly StudioTranslationMemoryEntry[];
  readonly status: "ok" | "empty" | "unavailable" | "invalid";
  readonly error?: string;
}

export interface StudioTranslationMemorySaveResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface StudioTranslationMemoryImportResult {
  readonly ok: true;
  readonly entries: readonly StudioTranslationMemoryEntry[];
  readonly accepted: number;
  readonly rejected: number;
  readonly duplicates: number;
  readonly truncated: number;
}

/** D4 생산자 계약: 가져오기 실패는 표시 문구가 아니라 구조화 코드+파라미터로 방출한다. 표시는 표시 지점이 status-i18n/studio-producer-error-i18n 리졸버로 해석한다. */
export type StudioTranslationMemoryImportErrorCode = "importTooLarge" | "importInvalidJson" | "importNotDocument" | "importUnsupportedDocument" | "importTooManyCandidates";
export interface StudioTranslationMemoryImportError {
  readonly code: StudioTranslationMemoryImportErrorCode;
  readonly params?: Readonly<Record<string, string>>;
}
export interface StudioTranslationMemoryImportFailure {
  readonly ok: false;
  readonly error: StudioTranslationMemoryImportError;
}

export interface StudioTranslationMemoryExportResult {
  readonly ok: true;
  readonly json: string;
  readonly bytes: number;
}

/** D4 생산자 계약(R9): 내보내기 실패도 구조화 코드+파라미터로 방출한다. 표시는 표시 지점이 리졸버로 해석하고, SaveResult 문자열 경계에서는 save가 집계자 예외로 해석한다. */
export type StudioTranslationMemoryExportErrorCode = "exportInvalidEntries" | "exportTooLarge";
export interface StudioTranslationMemoryExportError { readonly code: StudioTranslationMemoryExportErrorCode; readonly params?: Readonly<Record<string, string>>; }
export interface StudioTranslationMemoryExportFailure {
  readonly ok: false;
  readonly error: StudioTranslationMemoryExportError;
}
/** load/save의 저장소 실패 코드. LoadResult·SaveResult가 문자열로 고정된 집계 경계라 방출 지점(load/save) 안에서만 리졸버로 해석한다(집계자 예외, D4). */
export type StudioTranslationMemoryStorageErrorCode = "storageUnavailable" | "storageReadFailed" | "saveNoStorage" | "saveStorageFull";
export interface StudioTranslationMemoryStorageError { readonly code: StudioTranslationMemoryStorageErrorCode; readonly params?: Readonly<Record<string, string>>; }

/** D4 생산자 계약(R10): create 실패도 구조화 코드+파라미터로 방출한다. 필드 검증은 한국어 라벨 문자열이 아니라 필드 코드(params.field)를 싣고, 라벨·조사 해석은 표시 지점 리졸버가 담당한다. */
export type StudioTranslationMemoryFieldCode = "workScope" | "sourceText" | "speaker" | "sourceLanguage" | "targetLanguage" | "translation" | "sourceRevision";
export type StudioTranslationMemoryCreateErrorCode = "createFieldEmpty" | "createFieldTooLong" | "createUnsupportedStatus" | "createGlossaryConflict";
export interface StudioTranslationMemoryCreateError { readonly code: StudioTranslationMemoryCreateErrorCode; readonly params?: Readonly<Record<string, string>>; }
export interface StudioTranslationMemoryCreateFailure { readonly ok: false; readonly error: StudioTranslationMemoryCreateError; }

export interface MergeStudioTranslationMemoryResult {
  readonly entries: readonly StudioTranslationMemoryEntry[];
  readonly invalid: number;
  readonly duplicates: number;
  readonly truncated: number;
}

export interface StoredStudioTranslationMemoryDocument {
  readonly kind: typeof STUDIO_TRANSLATION_MEMORY_KIND;
  readonly version: typeof STUDIO_TRANSLATION_MEMORY_VERSION;
  readonly entries: readonly StudioTranslationMemoryEntry[];
}
