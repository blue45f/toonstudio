import {
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";

export const BG3D_TEMPLATE_LIBRARY_DATABASE_NAME =
  "toonstudio-studio-bg3d-template-library";
export const BG3D_TEMPLATE_LIBRARY_DATABASE_VERSION = 2;
export const BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES = 128;
export const BG3D_TEMPLATE_LIBRARY_MAX_NAME_LENGTH = 80;

export const STORE_NAME = "templates";
const TEMPLATE_RECORD_KIND = "toonstudio-studio-bg3d-template";
const TEMPLATE_RECORD_VERSION = 1;
const TEMPLATE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/u;
const FORBIDDEN_ID_SET = new Set(["constructor", "prototype", "__proto__"]);
export const UTF8_ENCODER = new TextEncoder();
const MAX_CREATED_AT = 8_640_000_000_000_000;
export const MAX_NODE_ID_ATTEMPTS = 64;
export const MAX_STORED_ROW_SCAN = BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES * 4;

const DRAFT_KEYS = ["id", "name", "createdAt", "document"] as const;
const RECORD_KEYS = ["kind", "version", "id", "name", "createdAt", "sceneJson"] as const;

export interface Bg3dTemplateLibraryDraft {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly document: StudioBg3dSceneDocument;
}

export interface Bg3dTemplateLibraryEntry extends Bg3dTemplateLibraryDraft {
  /** Derived from every canonical attachment; it is never trusted from IndexedDB. */
  readonly commercialUse: boolean;
}

export interface Bg3dTemplateLibraryLoadResult {
  readonly entries: readonly Bg3dTemplateLibraryEntry[];
  readonly legacyMigration: Readonly<{
    readonly status: "already-complete" | "completed";
    readonly importedCount: number;
  }>;
}

export interface Bg3dInstantiatedTemplate {
  /** Canonical document containing fresh nodes and no template-local storyboard state. */
  readonly document: StudioBg3dSceneDocument;
  readonly nodeIdByTemplateNodeId: ReadonlyMap<string, string>;
}

export type Bg3dTemplateLibraryErrorCode =
  | "invalid-entry"
  | "invalid-id"
  | "max-entries"
  | "storage-unavailable"
  | "storage-blocked"
  | "migration-legacy-read-failed" | "migration-corrupt-rows"
  | "migration-conversion-failed" | "migration-total-size-exceeded"
  | "migration-publish-failed"
  | "transaction-failed";

/** A4 D4 (R10): 이전 실패 서브코드 집합 — 표시는 리졸버가 해석한다. */
export const BG3D_TEMPLATE_MIGRATION_ERROR_CODES: ReadonlySet<Bg3dTemplateLibraryErrorCode> = new Set([
  "migration-legacy-read-failed", "migration-corrupt-rows", "migration-conversion-failed",
  "migration-total-size-exceeded", "migration-publish-failed",
]);
export function isBg3dTemplateMigrationErrorCode(code: Bg3dTemplateLibraryErrorCode): boolean {
  return BG3D_TEMPLATE_MIGRATION_ERROR_CODES.has(code);
}

export class Bg3dTemplateLibraryError extends Error {
  readonly code: Bg3dTemplateLibraryErrorCode;

  constructor(code: Bg3dTemplateLibraryErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "Bg3dTemplateLibraryError";
    this.code = code;
  }
}

export interface StoredBg3dTemplateRecord {
  readonly kind: typeof TEMPLATE_RECORD_KIND;
  readonly version: typeof TEMPLATE_RECORD_VERSION;
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly sceneJson: string;
}

export function libraryError(
  code: Bg3dTemplateLibraryErrorCode,
  message: string,
  cause?: unknown,
): Bg3dTemplateLibraryError {
  return new Bg3dTemplateLibraryError(
    code,
    message,
    cause === undefined ? undefined : { cause },
  );
}

function exactDataProperties<const Keys extends readonly string[]>(
  raw: unknown,
  keys: Keys,
): { readonly [Key in Keys[number]]: unknown } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  try {
    const prototype = Object.getPrototypeOf(raw);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const ownKeys = Reflect.ownKeys(raw);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) {
      return null;
    }
    const descriptors = Object.getOwnPropertyDescriptors(raw);
    const values = Object.create(null) as Record<string, unknown>;
    for (const key of keys) {
      const descriptor = descriptors[key];
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return null;
      values[key] = descriptor.value;
    }
    return values as { readonly [Key in Keys[number]]: unknown };
  } catch {
    return null;
  }
}

export function isSafeId(value: unknown): value is string {
  return typeof value === "string" &&
    TEMPLATE_ID_PATTERN.test(value) &&
    !FORBIDDEN_ID_SET.has(value.toLowerCase());
}

function isSafeName(value: unknown): value is string {
  return typeof value === "string" &&
    value.length >= 1 &&
    value.length <= BG3D_TEMPLATE_LIBRARY_MAX_NAME_LENGTH &&
    value.trim() === value &&
    ![...value].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 0x1f || codePoint === 0x7f;
    }) &&
    UTF8_ENCODER.encode(value).byteLength <= BG3D_TEMPLATE_LIBRARY_MAX_NAME_LENGTH * 4;
}

export function isSafeCreatedAt(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_CREATED_AT;
}

export function canonicalDocument(raw: unknown): {
  readonly document: StudioBg3dSceneDocument;
  readonly sceneJson: string;
} | null {
  const sceneJson = serializeStudioBg3dSceneDocument(raw);
  if (!sceneJson || UTF8_ENCODER.encode(sceneJson).byteLength > STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES) {
    return null;
  }
  const document = parseStudioBg3dSceneDocument(sceneJson);
  if (!document || serializeStudioBg3dSceneDocument(document) !== sceneJson) return null;
  return { document, sceneJson };
}

export function recordFromDraft(raw: unknown): StoredBg3dTemplateRecord | null {
  const draft = exactDataProperties(raw, DRAFT_KEYS);
  if (!draft || !isSafeId(draft.id) || !isSafeName(draft.name) ||
    !isSafeCreatedAt(draft.createdAt)) {
    return null;
  }
  const canonical = canonicalDocument(draft.document);
  if (!canonical) return null;
  return {
    kind: TEMPLATE_RECORD_KIND,
    version: TEMPLATE_RECORD_VERSION,
    id: draft.id,
    name: draft.name,
    createdAt: draft.createdAt,
    sceneJson: canonical.sceneJson,
  };
}

export function entryFromStoredRecord(raw: unknown): Bg3dTemplateLibraryEntry | null {
  const record = exactDataProperties(raw, RECORD_KEYS);
  if (
    !record ||
    record.kind !== TEMPLATE_RECORD_KIND ||
    record.version !== TEMPLATE_RECORD_VERSION ||
    !isSafeId(record.id) ||
    !isSafeName(record.name) ||
    !isSafeCreatedAt(record.createdAt) ||
    typeof record.sceneJson !== "string" ||
    record.sceneJson.length > STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES
  ) {
    return null;
  }
  const document = parseStudioBg3dSceneDocument(record.sceneJson);
  if (!document || serializeStudioBg3dSceneDocument(document) !== record.sceneJson) return null;
  return Object.freeze({
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    document,
    commercialUse: document.attachments.every(
      (attachment) => attachment.rights.commercialUse,
    ),
  });
}

export function scanStoredRecords(rawRecords: readonly unknown[]): {
  readonly entries: Bg3dTemplateLibraryEntry[];
  readonly rejectedCount: number;
} {
  const entries: Bg3dTemplateLibraryEntry[] = [];
  let rejectedCount = 0;
  for (const raw of rawRecords.slice(0, MAX_STORED_ROW_SCAN)) {
    const entry = entryFromStoredRecord(raw);
    if (entry) entries.push(entry);
    else rejectedCount += 1;
    if (entries.length >= BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES) break;
  }
  entries.sort((left, right) => {
    if (left.createdAt !== right.createdAt) return right.createdAt - left.createdAt;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  return { entries, rejectedCount };
}

export function entriesFromStoredRecords(rawRecords: readonly unknown[]): Bg3dTemplateLibraryEntry[] {
  return scanStoredRecords(rawRecords).entries;
}
