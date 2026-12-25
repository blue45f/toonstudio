/**
 * Diagnostic contracts, error definitions, and pure snapshot/blob validation helpers for the
 * portable VRM project archive bridge.
 */

import { parseStudioProjectFile, type StudioProjectFile } from "../project/project-file";

import {
  canonicalStudioProjectVrmSceneLocations,
  studioVrmArchiveHistoryGroups,
} from "./studio-project-vrm-scene-locations";
import {
  inspectStudioVrmLicenseAuthority,
  type StudioVrmLicenseAuthority,
} from "./studio-vrm-license-product-gate";
import {
  canonicalizeVrmContentHash,
  type deleteStoredVrmModelIfIdentityMatches,
  type inspectVrmGlbBytes,
  type saveVerifiedVrmBlobWithDisposition,
  type VrmContentHash,
  type VrmStoredModelRecord,
  type VrmStoredModelWithContentIdentity,
} from "./vrm-library";

import type {
  StudioProjectArchiveAttachmentInput,
  StudioProjectArchiveImportedAttachment,
} from "../project/project-archive";
import type { StudioVrmAttachmentModel } from "./studio-vrm-scene-document";

export type StudioVrmProjectLibraryDiagnosticCode =
  | "ATTACHMENT_BYTES_INVALID"
  | "ATTACHMENT_HASH_MISMATCH"
  | "ATTACHMENT_METADATA_MISMATCH"
  | "ATTACHMENT_MIME_MISMATCH"
  | "ATTACHMENT_MISSING"
  | "LOCAL_MODEL_BYTES_INVALID"
  | "LOCAL_MODEL_HASH_MISMATCH"
  | "LOCAL_MODEL_LICENSE_RESTRICTED"
  | "LOCAL_MODEL_METADATA_CONFLICT"
  | "LOCAL_MODEL_MIME_MISMATCH"
  | "LOCAL_MODEL_NOT_FOUND"
  | "LOCAL_MODEL_SAVE_FAILED"
  | "LOCAL_MODEL_SIZE_MISMATCH";

export interface StudioVrmProjectLibraryDiagnostic {
  readonly code: StudioVrmProjectLibraryDiagnosticCode;
  readonly message: string;
  readonly hash: VrmContentHash;
  readonly pointers: readonly string[];
  /** Human-readable policy causes when a license gate—not byte integrity—blocked export. */
  readonly policyReasons?: readonly string[];
}

export interface StudioVrmProjectArchiveReference {
  readonly hash: VrmContentHash;
  /** RFC 6901 pointer to the canonical `model.hash` field in project.json. */
  readonly pointer: string;
  readonly scenePointer: string;
  readonly scope: "page" | "master";
  readonly pageIndex?: number;
  readonly elementIndex: number;
  readonly model: StudioVrmAttachmentModel;
}

export type StudioVrmProjectArchiveMissingReason =
  | "bytes-invalid"
  | "hash-mismatch"
  | "license-restricted"
  | "metadata-conflict"
  | "mime-mismatch"
  | "not-found"
  | "size-mismatch";

export interface StudioVrmProjectArchiveMissingModel {
  readonly hash: VrmContentHash;
  readonly pointers: readonly string[];
  readonly reason: StudioVrmProjectArchiveMissingReason;
  readonly policyReasons?: readonly string[];
}

export interface PrepareStudioVrmProjectArchiveExportResult {
  readonly attachments: readonly StudioProjectArchiveAttachmentInput[];
  readonly missing: readonly StudioVrmProjectArchiveMissingModel[];
  readonly diagnostics: readonly StudioVrmProjectLibraryDiagnostic[];
  readonly isComplete: boolean;
}

export interface StudioVrmProjectLibraryDependencies {
  readonly getStoredByContentHash: (hash: string) => Promise<VrmStoredModelRecord | null>;
  readonly ensureStoredIdentity: (
    record: VrmStoredModelRecord,
  ) => Promise<VrmStoredModelWithContentIdentity>;
  readonly hashBlob: (blob: Blob) => Promise<VrmContentHash>;
  readonly inspectGlbVrmBytes: typeof inspectVrmGlbBytes;
  readonly saveVerifiedBlobWithDisposition: typeof saveVerifiedVrmBlobWithDisposition;
  readonly deleteStoredIfIdentityMatches: typeof deleteStoredVrmModelIfIdentityMatches;
}

export interface PreparedStudioVrmProjectArchiveModel {
  readonly hash: VrmContentHash;
  readonly expectedBytes: number;
  readonly name: string;
  /** Null means the archive copy was unavailable/invalid; final local reuse may still resolve it. */
  readonly blob: Blob | null;
}

export interface RestoreStudioVrmProjectArchiveImportResult {
  /** Canonical snapshots; VRM scene documents are unchanged and contain no local model ids. */
  readonly project: StudioProjectFile;
  readonly canonicalProject: StudioProjectFile;
  /** Authenticated blobs retained in memory only; preparation performs no durable writes. */
  readonly prepared: readonly PreparedStudioVrmProjectArchiveModel[];
  readonly reused: ReadonlyArray<{ hash: VrmContentHash; modelId: string }>;
  readonly unresolved: readonly VrmContentHash[];
  readonly diagnostics: readonly StudioVrmProjectLibraryDiagnostic[];
}

export interface InstallStudioVrmProjectArchiveImportResult<ApplyResult> {
  readonly project: StudioProjectFile;
  readonly installed: ReadonlyArray<{ hash: VrmContentHash; modelId: string }>;
  readonly reused: ReadonlyArray<{ hash: VrmContentHash; modelId: string }>;
  readonly unresolved: readonly VrmContentHash[];
  readonly diagnostics: readonly StudioVrmProjectLibraryDiagnostic[];
  readonly applyResult: ApplyResult;
}

export interface InstallStudioVrmProjectArchiveImportOptions<ApplyResult> {
  /** A false result triggers exact compensation of only rows created by this import. */
  readonly didApply: (result: ApplyResult) => boolean;
}

export type StudioVrmProjectLibraryErrorCode =
  | "import-commit-failed"
  | "import-plan-invalid"
  | "import-project-mismatch"
  | "project-invalid";

const ERROR_MESSAGES: Readonly<Record<StudioVrmProjectLibraryErrorCode, string>> = Object.freeze({
  "import-commit-failed": "검증된 VRM 원본을 프로젝트 적용 경계에서 안전하게 저장하지 못했어요.",
  "import-plan-invalid": "VRM archive 가져오기 준비 결과가 현재 검증 세션에 속하지 않아요.",
  "import-project-mismatch": "검증한 프로젝트와 복구할 VRM 장면 원본이 일치하지 않아요.",
  "project-invalid": "VRM 모델 참조를 수집할 프로젝트가 올바르지 않아요.",
});

export class StudioVrmProjectLibraryError extends Error {
  readonly code: StudioVrmProjectLibraryErrorCode;

  constructor(code: StudioVrmProjectLibraryErrorCode, options?: ErrorOptions) {
    super(ERROR_MESSAGES[code], options);
    this.name = "StudioVrmProjectLibraryError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface ProjectVrmSnapshot {
  readonly project: StudioProjectFile;
  readonly references: StudioVrmProjectArchiveReference[];
  readonly sceneFingerprints: string[];
}

export function snapshotProjectVrmReferences(project: unknown): ProjectVrmSnapshot {
  let parsed: StudioProjectFile;
  try {
    parsed = parseStudioProjectFile(project);
  } catch {
    throw new StudioVrmProjectLibraryError("project-invalid");
  }
  const references: StudioVrmProjectArchiveReference[] = [];
  const sceneFingerprints: string[] = [];

  const visitElements = (
    elements: readonly unknown[],
    basePointer: string,
    scope: "page" | "master",
    pageIndex?: number,
  ): void => {
    elements.forEach((element, elementIndex) => {
      const locations = canonicalStudioProjectVrmSceneLocations(element, `${basePointer}/${elementIndex}`, () => { throw new StudioVrmProjectLibraryError("project-invalid"); });
      for (const { scene, serialized, pointer: scenePointer } of locations) {
        sceneFingerprints.push(`${scenePointer}\u0000${serialized}`);
        if (scene.model.source !== "attachment") continue;
        const canonicalHash = canonicalizeVrmContentHash(scene.model.hash);
        if (!canonicalHash || canonicalHash !== scene.model.hash) {
          throw new StudioVrmProjectLibraryError("project-invalid");
        }
        references.push({
          hash: canonicalHash,
          pointer: `${scenePointer}/model/hash`,
          scenePointer,
          scope,
          ...(pageIndex === undefined ? {} : { pageIndex }),
          elementIndex,
          model: scene.model,
        });
      }
    });
  };

  parsed.pagesList.forEach((page, pageIndex) => {
    visitElements(page.elements, `/pagesList/${pageIndex}/elements`, "page", pageIndex);
    for (const group of studioVrmArchiveHistoryGroups(page, pageIndex)) visitElements(group.elements, group.pointer, "page", pageIndex);
  });
  if (isRecord(parsed.master) && Array.isArray(parsed.master.elements)) visitElements(parsed.master.elements, "/master/elements", "master");
  return { project: parsed, references, sceneFingerprints };
}

export function groupReferences(
  references: readonly StudioVrmProjectArchiveReference[],
): Map<VrmContentHash, StudioVrmProjectArchiveReference[]> {
  const grouped = new Map<VrmContentHash, StudioVrmProjectArchiveReference[]>();
  for (const reference of references) {
    const existing = grouped.get(reference.hash);
    if (existing) existing.push(reference);
    else grouped.set(reference.hash, [reference]);
  }
  return grouped;
}

export function metadataConflict(
  references: readonly StudioVrmProjectArchiveReference[],
): boolean {
  const first = references[0]?.model;
  return !first || references.some(({ model }) =>
    model.hash !== first.hash
    || model.byteSize !== first.byteSize
    || !["model/vrm", "model/gltf-binary"].includes(model.mime)
  );
}

export type BlobVerificationFailure = Exclude<
  StudioVrmProjectArchiveMissingReason,
  "license-restricted" | "metadata-conflict" | "not-found"
>;

export interface BlobVerificationResult {
  readonly failure: BlobVerificationFailure | null;
  readonly licenseAuthority: StudioVrmLicenseAuthority | null;
}

export async function verifyVrmBlob(
  blob: Blob,
  expectedHash: VrmContentHash,
  expectedBytes: number,
  dependencies: StudioVrmProjectLibraryDependencies,
): Promise<BlobVerificationResult> {
  const failed = (failure: BlobVerificationFailure): BlobVerificationResult => ({
    failure,
    licenseAuthority: null,
  });
  if (!Number.isSafeInteger(blob.size) || blob.size !== expectedBytes) {
    return failed("size-mismatch");
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await blob.arrayBuffer();
  } catch {
    return failed("bytes-invalid");
  }
  if (bytes.byteLength !== expectedBytes) return failed("size-mismatch");
  let licenseAuthority: StudioVrmLicenseAuthority;
  try {
    licenseAuthority = inspectStudioVrmLicenseAuthority(
      dependencies.inspectGlbVrmBytes(bytes).json,
    );
  } catch {
    return failed("bytes-invalid");
  }
  try {
    const actualHash = canonicalizeVrmContentHash(await dependencies.hashBlob(blob));
    return actualHash === expectedHash
      ? { failure: null, licenseAuthority }
      : failed("hash-mismatch");
  } catch {
    return failed("bytes-invalid");
  }
}

export function sceneSnapshotsMatch(left: ProjectVrmSnapshot, right: ProjectVrmSnapshot): boolean {
  return left.sceneFingerprints.length === right.sceneFingerprints.length
    && left.sceneFingerprints.every((fingerprint, index) =>
      fingerprint === right.sceneFingerprints[index]
    );
}

export type ImportedAttachmentFailure =
  | "bytes-invalid"
  | "hash-mismatch"
  | "metadata-mismatch"
  | "mime-mismatch"
  | "missing"
  | "size-mismatch";

export function attachmentCoversAllReferences(
  imported: StudioProjectArchiveImportedAttachment,
  hash: VrmContentHash,
  expectedBytes: number,
  references: readonly StudioVrmProjectArchiveReference[],
): ImportedAttachmentFailure | null {
  const rawHash = hash.slice("sha256:".length);
  if (imported.metadata.sha256 !== rawHash || imported.metadata.byteSize !== expectedBytes) {
    return "metadata-mismatch";
  }
  if (
    imported.metadata.mimeType !== "model/vrm"
    || imported.blob.type !== "model/vrm"
    || !imported.metadata.kinds.includes("vrm")
  ) {
    return "mime-mismatch";
  }
  const authenticatedPointers = new Set(
    imported.metadata.documentReferences
      .filter((reference) =>
        reference.usage === "vrm" && reference.mode === "sha256-prefixed"
      )
      .map(({ pointer }) => pointer),
  );
  return references.every(({ pointer }) => authenticatedPointers.has(pointer))
    ? null
    : "metadata-mismatch";
}
