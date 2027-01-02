import { z } from "zod";
import { STUDIO_PROJECT_ARCHIVE_ASSET_URI_PREFIX } from "../archive/studio-project-archive-canonical-json";
import {
  SAFE_ARCHIVE_PATH_PATTERN,
  STUDIO_PROJECT_ARCHIVE_LIMITS,
  StudioProjectArchiveError,
  fail,
  fatalTextDecoder,
  textEncoder,
} from "../archive/studio-project-archive-primitives";
import type {
  StudioProjectArchiveDiagnostic,
  StudioProjectArchiveDiagnosticCode,
  StudioProjectArchiveDiagnosticSeverity,
  StudioProjectArchiveLimits,
} from "../archive/studio-project-archive-primitives";
import { studioProjectArchiveReferenceMode as documentReferenceMode } from "../project-archive-dependencies";
import type { StudioBg3dGlbBudgetProfiles } from "../../bg3d/studio-bg3d-glb-validation";
import type { StudioBg3dModelAttachment } from "../../bg3d/studio-bg3d-scene-document";
import type { StudioProjectFile } from "../project-file";
import {
  StudioPackageArchiveError,
  type StudioPackageArchiveProgress,
  type StudioPackageArchiveSource,
} from "../../studio-package-archive";
import type { StudioCrc32ExecutionMode } from "../../workspace/crc32-worker-client";

export {
  SAFE_ARCHIVE_PATH_PATTERN,
  STUDIO_PROJECT_ARCHIVE_ASSET_URI_PREFIX,
  STUDIO_PROJECT_ARCHIVE_LIMITS,
  StudioProjectArchiveError,
  fail,
  fatalTextDecoder,
  textEncoder,
};
export type {
  StudioProjectArchiveDiagnostic,
  StudioProjectArchiveDiagnosticCode,
  StudioProjectArchiveDiagnosticSeverity,
  StudioProjectArchiveLimits,
};

export const STUDIO_PROJECT_ARCHIVE_SCHEMA = "toonstudio.studio-project-archive" as const;
/** Current writer version. Import remains compatible with the original version-1 manifest. */
export const STUDIO_PROJECT_ARCHIVE_VERSION = 2 as const;
export const STUDIO_PROJECT_ARCHIVE_MIME = "application/vnd.toonstudio.project+zip" as const;

export const STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS = [
  "raster",
  "mask",
  "reference",
  "vrm",
  "glb",
  "gltf",
  "obj",
  "audio",
  "psd-source",
  "bg3d-lt-scene",
] as const;

export type StudioProjectArchiveAttachmentKind =
  (typeof STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS)[number];

export interface StudioProjectArchiveDocumentReference {
  /** RFC 6901 JSON Pointer into canonical project.json. The pointed value must already exist. */
  pointer: string;
  usage: StudioProjectArchiveAttachmentKind;
  /**
   * `asset-uri` replaces the pointed value with a content-addressed archive URI (legacy/default).
   * `sha256-prefixed` authenticates an existing `sha256:<hex>` value without rewriting it, which
   * keeps canonical scene-document hashes valid while still binding them to archive bytes.
   */
  mode?: "asset-uri" | "sha256-prefixed";
}

export interface StudioProjectArchiveAttachmentInput {
  kind: StudioProjectArchiveAttachmentKind;
  data: StudioPackageArchiveSource;
  /** Used only for type validation. Original names are intentionally not persisted. */
  mimeType?: string;
  /** Optional project locations rewritten to an asset URI or authenticated in-place by hash. */
  documentReferences?: readonly StudioProjectArchiveDocumentReference[];
}

export interface BuildStudioProjectArchiveInput {
  /** Current v2 or legacy input accepted by parseStudioProjectFile. */
  project: unknown;
  attachments?: readonly StudioProjectArchiveAttachmentInput[];
}

export interface StudioBg3dProjectArchiveAttachmentPlan {
  /** Raw lowercase digest used by the archive attachment map/path (without `sha256:`). */
  sha256: string;
  byteSize: number;
  mimeType: "model/gltf-binary";
  /** First canonical scene metadata record for UI/resolver context; storage ids are never present. */
  attachment: StudioBg3dModelAttachment;
  /** Strict intersection of every referencing scene and the product validator defaults. */
  validationBudgets: StudioBg3dGlbBudgetProfiles;
  documentReferences: StudioProjectArchiveDocumentReference[];
}

export interface StudioBg3dProjectArchivePlan {
  project: StudioProjectFile;
  attachments: StudioBg3dProjectArchiveAttachmentPlan[];
  totalAttachmentBytes: number;
  referenceCount: number;
}

export interface StudioProjectArchiveOptions {
  limits?: Partial<StudioProjectArchiveLimits>;
  onProgress?: (progress: StudioPackageArchiveProgress) => void;
  signal?: AbortSignal;
  /** Fixed before ZIP construction. Browser product callers select `worker`. */
  crc32ExecutionMode?: StudioCrc32ExecutionMode;
}

export interface StudioProjectArchiveManifestProject {
  path: "project.json";
  mimeType: "application/json";
  byteSize: number;
  sha256: string;
}

export interface StudioProjectArchiveManifestAttachment {
  path: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  kinds: StudioProjectArchiveAttachmentKind[];
  documentReferences: StudioProjectArchiveDocumentReference[];
}

export interface StudioProjectArchiveManifest {
  schema: typeof STUDIO_PROJECT_ARCHIVE_SCHEMA;
  version: 1 | typeof STUDIO_PROJECT_ARCHIVE_VERSION;
  project: StudioProjectArchiveManifestProject;
  attachments: StudioProjectArchiveManifestAttachment[];
  totals: {
    entryCount: number;
    attachmentCount: number;
    attachmentBytes: number;
    contentBytes: number;
  };
}

export interface BuildStudioProjectArchiveResult {
  blob: Blob;
  manifest: StudioProjectArchiveManifest;
  /** Canonical project with data URLs replaced by content-addressed archive URIs. */
  canonicalProject: StudioProjectFile;
  canonicalProjectJson: string;
  /** False when project fields or model documents still depend on bytes outside this ZIP. */
  isSelfContained: boolean;
  diagnostics: StudioProjectArchiveDiagnostic[];
}

export interface StudioProjectArchiveImportedAttachment {
  metadata: StudioProjectArchiveManifestAttachment;
  blob: Blob;
}

export interface ImportStudioProjectArchiveOptions {
  limits?: Partial<StudioProjectArchiveLimits>;
  /**
   * Restore raster/mask/reference URI fields to data URLs for direct studio-project-file use.
   * Set false on memory-constrained mobile flows and resolve the returned Blob map lazily instead.
   */
  rehydrateDataUrls?: boolean;
  signal?: AbortSignal;
}

export interface ImportStudioProjectArchiveResult {
  project: StudioProjectFile;
  canonicalProject: StudioProjectFile;
  manifest: StudioProjectArchiveManifest;
  attachments: ReadonlyMap<string, StudioProjectArchiveImportedAttachment>;
  isSelfContained: boolean;
  diagnostics: StudioProjectArchiveDiagnostic[];
}

export interface MutableAttachment {
  sha256: string;
  blob: Blob;
  byteSize: number;
  detectedMimeType: string;
  kinds: Set<StudioProjectArchiveAttachmentKind>;
  references: Map<string, StudioProjectArchiveDocumentReference>;
}

export interface BuildContext {
  limits: StudioProjectArchiveLimits;
  diagnostics: StudioProjectArchiveDiagnostic[];
  attachments: Map<string, MutableAttachment>;
  pointerOwners: Map<string, string>;
  pointerModes: Map<string, "asset-uri" | "sha256-prefixed">;
  attachmentCandidates: number;
  processedAttachmentBytes: number;
  references: number;
  signal?: AbortSignal;
}

export interface Bg3dArchiveAttachmentEvidence {
  readonly byteSize: number;
  readonly mimeType: string;
  readonly kinds: readonly StudioProjectArchiveAttachmentKind[];
  readonly documentReferences: readonly StudioProjectArchiveDocumentReference[];
}

const SHA256_PATTERN = /^[a-f0-9]{64}$/u;
const ASSET_URI_PATTERN = /^toonstudio-asset:\/\/sha256\/([a-f0-9]{64})$/u;
const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u;

const AttachmentKindSchema = z.enum(STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS);
export const DocumentReferenceInputSchema = z
  .object({
    pointer: z.string().min(1).max(2_048),
    usage: AttachmentKindSchema,
    mode: z.enum(["asset-uri", "sha256-prefixed"]).optional(),
  })
  .strict();
const DocumentReferenceSchemaV1 = z
  .object({
    pointer: z.string().min(1).max(2_048),
    usage: AttachmentKindSchema,
  })
  .strict();
const DocumentReferenceSchemaV2 = z
  .object({
    pointer: z.string().min(1).max(2_048),
    usage: AttachmentKindSchema,
    mode: z.enum(["asset-uri", "sha256-prefixed"]),
  })
  .strict();
const ManifestProjectSchema = z
  .object({
    path: z.literal("project.json"),
    mimeType: z.literal("application/json"),
    byteSize: z.number().int().positive().max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxProjectBytes),
    sha256: z.string().regex(SHA256_PATTERN),
  })
  .strict();
const ManifestTotalsSchema = z
  .object({
    entryCount: z.number().int().min(2).max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxAttachments + 2),
    attachmentCount: z.number().int().nonnegative().max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxAttachments),
    attachmentBytes: z.number().int().nonnegative().max(512 * 1024 * 1024),
    contentBytes: z.number().int().positive().max(544 * 1024 * 1024),
  })
  .strict();
const ManifestAttachmentBaseShape = {
  path: z.string().min(1).max(512),
  mimeType: z.string().regex(MIME_PATTERN).max(120),
  byteSize: z.number().int().positive().max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxAttachmentBytes),
  sha256: z.string().regex(SHA256_PATTERN),
  kinds: z.array(AttachmentKindSchema).min(1).max(STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS.length),
} as const;
const ManifestAttachmentSchemaV1 = z
  .object({
    ...ManifestAttachmentBaseShape,
    documentReferences: z.array(DocumentReferenceSchemaV1).max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxReferences),
  })
  .strict();
const ManifestAttachmentSchemaV2 = z
  .object({
    ...ManifestAttachmentBaseShape,
    documentReferences: z.array(DocumentReferenceSchemaV2).max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxReferences),
  })
  .strict();
const ManifestSchemaV1 = z.object({
  schema: z.literal(STUDIO_PROJECT_ARCHIVE_SCHEMA),
  version: z.literal(1),
  project: ManifestProjectSchema,
  attachments: z.array(ManifestAttachmentSchemaV1).max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxAttachments),
  totals: ManifestTotalsSchema,
}).strict();
const ManifestSchemaV2 = z.object({
  schema: z.literal(STUDIO_PROJECT_ARCHIVE_SCHEMA),
  version: z.literal(STUDIO_PROJECT_ARCHIVE_VERSION),
  project: ManifestProjectSchema,
  attachments: z.array(ManifestAttachmentSchemaV2).max(STUDIO_PROJECT_ARCHIVE_LIMITS.maxAttachments),
  totals: ManifestTotalsSchema,
}).strict();
export const ManifestSchema = z.discriminatedUnion("version", [ManifestSchemaV1, ManifestSchemaV2]);

export function sha256Prefixed(sha256: string): string {
  return `sha256:${sha256}`;
}

export function assetUri(sha256: string): string {
  return `${STUDIO_PROJECT_ARCHIVE_ASSET_URI_PREFIX}${sha256}`;
}

export function studioProjectArchiveAssetSha256(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return ASSET_URI_PATTERN.exec(value)?.[1] ?? null;
}

/** Resolve a canonical project asset URI against an authenticated import result without a URL. */
export function resolveStudioProjectArchiveAttachment(
  attachments: ReadonlyMap<string, StudioProjectArchiveImportedAttachment>,
  value: unknown
): StudioProjectArchiveImportedAttachment | null {
  const sha256 = studioProjectArchiveAssetSha256(value);
  return sha256 ? attachments.get(sha256) ?? null : null;
}

export function isSelfContainedUri(value: string): boolean {
  return value.startsWith("data:") || ASSET_URI_PATTERN.test(value);
}

export function diagnosticsAreSelfContained(
  diagnostics: readonly StudioProjectArchiveDiagnostic[]
): boolean {
  return !diagnostics.some(({ code }) =>
    code === "EXTERNAL_ATTACHMENT_DEPENDENCY" || code === "EXTERNAL_PROJECT_DEPENDENCY"
  );
}

export function rethrowPackageArchiveError(cause: unknown): never {
  if (cause instanceof StudioPackageArchiveError) {
    if (cause.code === "ENTRY_COUNT_LIMIT") {
      fail("ATTACHMENT_COUNT_LIMIT", "zipEntryCountExceeded");
    }
    if (cause.code === "ENTRY_SIZE_LIMIT") {
      fail("ATTACHMENT_SIZE_LIMIT", "zipEntryTooLarge", {
        path: cause.path,
      });
    }
    if (
      cause.code === "TOTAL_SIZE_LIMIT"
      || cause.code === "ARCHIVE_SIZE_LIMIT"
      || cause.code === "ZIP32_OVERFLOW"
    ) {
      fail("ARCHIVE_SIZE_LIMIT", "builtArchiveTooLarge");
    }
    if (cause.code === "PATH_INVALID" || cause.code === "PATH_DUPLICATE") {
      fail(cause.code === "PATH_DUPLICATE" ? "DUPLICATE_PATH" : "PATH_INVALID", "fromPackageArchive", {
        path: cause.path,
      }, cause.variant ? { causeCode: cause.code, causeVariant: cause.variant, ...(cause.params ?? {}) } : { detail: cause.message });
    }
  }
  fail("ARCHIVE_INVALID", "zipAssembleFailed");
}

export function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function compareKinds(
  left: StudioProjectArchiveAttachmentKind,
  right: StudioProjectArchiveAttachmentKind
): number {
  return STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS.indexOf(left)
    - STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS.indexOf(right);
}

export function compareReferences(
  left: StudioProjectArchiveDocumentReference,
  right: StudioProjectArchiveDocumentReference
): number {
  return compareText(left.pointer, right.pointer)
    || compareText(left.usage, right.usage)
    || compareText(documentReferenceMode(left), documentReferenceMode(right));
}
