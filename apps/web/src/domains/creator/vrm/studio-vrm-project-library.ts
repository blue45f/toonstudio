import {
  evaluateStudioVrmLicenseAuthority,
  prepareStudioVrmProjectArchiveAttestation,
  studioVrmProjectArchiveActionContext,
  type StudioVrmLicenseAuthority,
  type StudioVrmProjectArchiveAttestationPlan,
  type StudioVrmProjectArchiveUseContextReceipt,
} from "./studio-vrm-license-product-gate";
import {
  attachmentCoversAllReferences,
  groupReferences,
  metadataConflict,
  sceneSnapshotsMatch,
  snapshotProjectVrmReferences,
  StudioVrmProjectLibraryError,
  verifyVrmBlob,
  type ImportedAttachmentFailure,
  type InstallStudioVrmProjectArchiveImportOptions,
  type InstallStudioVrmProjectArchiveImportResult,
  type PreparedStudioVrmProjectArchiveModel,
  type PrepareStudioVrmProjectArchiveExportResult,
  type RestoreStudioVrmProjectArchiveImportResult,
  type StudioVrmProjectArchiveMissingModel,
  type StudioVrmProjectArchiveMissingReason,
  type StudioVrmProjectArchiveReference,
  type StudioVrmProjectLibraryDependencies,
  type StudioVrmProjectLibraryDiagnostic,
  type StudioVrmProjectLibraryDiagnosticCode,
} from "./studio-vrm-project-archive-validation";
import {
  canonicalizeVrmContentHash,
  deleteStoredVrmModelIfIdentityMatches,
  ensureStoredVrmContentIdentity,
  getStoredVrmModelByHash,
  hashVrmBlob,
  inspectVrmGlbBytes,
  saveVerifiedVrmBlobWithDisposition,
  VRM_VALIDATION_VERSION,
  type SaveVerifiedVrmBlobDisposition,
  type VrmContentHash,
  type VrmStoredModelRecord,
  type VrmStoredModelWithContentIdentity,
} from "./vrm-library";

import type { StudioProjectFile } from "../project/project-file";
import type {
  ImportStudioProjectArchiveResult,
  StudioProjectArchiveAttachmentInput,
  StudioProjectArchiveDocumentReference,
} from "../project/project-archive";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";

export { StudioVrmProjectLibraryError };
export type {
  InstallStudioVrmProjectArchiveImportOptions,
  InstallStudioVrmProjectArchiveImportResult,
  PreparedStudioVrmProjectArchiveModel,
  PrepareStudioVrmProjectArchiveExportResult,
  RestoreStudioVrmProjectArchiveImportResult,
  StudioVrmProjectArchiveMissingModel,
  StudioVrmProjectArchiveMissingReason,
  StudioVrmProjectArchiveReference,
  StudioVrmProjectLibraryDependencies,
  StudioVrmProjectLibraryDiagnostic,
  StudioVrmProjectLibraryDiagnosticCode,
  StudioVrmProjectLibraryErrorCode,
} from "./studio-vrm-project-archive-validation";

/**
 * Portable VRM archive bridge.
 *
 * Scene documents own only a stable content hash and public model metadata. Device-local
 * SQLite/OPFS storage ids remain behind this boundary and are never written into project.json.
 * Export and import both re-read and validate the complete GLB/VRM payload instead of trusting
 * cached manifest metadata.
 */

const DEFAULT_DEPENDENCIES: StudioVrmProjectLibraryDependencies = Object.freeze({
  getStoredByContentHash: getStoredVrmModelByHash,
  ensureStoredIdentity: ensureStoredVrmContentIdentity,
  hashBlob: hashVrmBlob,
  inspectGlbVrmBytes: inspectVrmGlbBytes,
  saveVerifiedBlobWithDisposition: saveVerifiedVrmBlobWithDisposition,
  deleteStoredIfIdentityMatches: deleteStoredVrmModelIfIdentityMatches,
});

const PREPARED_IMPORTS = new WeakSet<object>();

function resolveDependencies(
  overrides: Partial<StudioVrmProjectLibraryDependencies>,
): StudioVrmProjectLibraryDependencies {
  return { ...DEFAULT_DEPENDENCIES, ...overrides };
}

/** Collects attachment-backed VRM references in page order followed by master element order. */
export function collectStudioVrmProjectArchiveReferences(
  project: StudioProjectFile | unknown,
): StudioVrmProjectArchiveReference[] {
  return snapshotProjectVrmReferences(project).references;
}

interface VerifiedStoredModel {
  readonly record: VrmStoredModelWithContentIdentity;
  readonly blob: Blob;
  readonly licenseAuthority: StudioVrmLicenseAuthority;
}

interface ResolveStoredModelResult {
  readonly match: VerifiedStoredModel | null;
  readonly reason: StudioVrmProjectArchiveMissingReason;
}

async function resolveVerifiedStoredModel(
  hash: VrmContentHash,
  expectedBytes: number,
  dependencies: StudioVrmProjectLibraryDependencies,
): Promise<ResolveStoredModelResult> {
  let stored: VrmStoredModelRecord | null;
  try {
    stored = await dependencies.getStoredByContentHash(hash);
  } catch {
    return { match: null, reason: "not-found" };
  }
  if (!stored) return { match: null, reason: "not-found" };

  let ensured: VrmStoredModelWithContentIdentity;
  try {
    ensured = await dependencies.ensureStoredIdentity(stored);
  } catch {
    return { match: null, reason: "bytes-invalid" };
  }
  if (canonicalizeVrmContentHash(ensured.contentHash) !== hash) {
    return { match: null, reason: "hash-mismatch" };
  }
  if (
    ensured.byteSize !== expectedBytes
    || ensured.blob.size !== expectedBytes
    || ensured.validationVersion !== VRM_VALIDATION_VERSION
  ) {
    return { match: null, reason: "size-mismatch" };
  }
  if (ensured.mimeType !== "model/gltf-binary") {
    return { match: null, reason: "mime-mismatch" };
  }
  const verification = await verifyVrmBlob(ensured.blob, hash, expectedBytes, dependencies);
  return verification.failure || !verification.licenseAuthority
    ? { match: null, reason: verification.failure ?? "bytes-invalid" }
    : {
        match: {
          record: ensured,
          blob: ensured.blob,
          licenseAuthority: verification.licenseAuthority,
        },
        reason: "not-found",
      };
}

function diagnosticForMissing(
  missing: StudioVrmProjectArchiveMissingModel,
): StudioVrmProjectLibraryDiagnostic {
  const details: Record<StudioVrmProjectArchiveMissingReason, {
    code: StudioVrmProjectLibraryDiagnosticCode;
    message: string;
  }> = {
    "bytes-invalid": { code: "LOCAL_MODEL_BYTES_INVALID",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.bytesInvalid", "로컬 VRM이 GLB/VRM 안전 검사를 통과하지 못해 archive에 포함하지 않았어요."),
    },
    "hash-mismatch": {
      code: "LOCAL_MODEL_HASH_MISMATCH",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.hashMismatch", "로컬 VRM의 실제 SHA-256이 장면 문서의 모델 해시와 일치하지 않아요."),
    },
    "license-restricted": {
      code: "LOCAL_MODEL_LICENSE_RESTRICTED",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.licenseRestricted", "VRM 이용 조건이 프로젝트 archive 재배포를 허용하지 않아 모델 파일을 포함하지 않았어요."),
    },
    "metadata-conflict": {
      code: "LOCAL_MODEL_METADATA_CONFLICT",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.metadataConflict", "같은 VRM 해시를 참조하는 장면들의 모델 크기 또는 MIME 정보가 충돌해요."),
    },
    "mime-mismatch": {
      code: "LOCAL_MODEL_MIME_MISMATCH",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.mimeMismatch", "로컬 VRM의 검증된 MIME 정보가 VRM 라이브러리 계약과 일치하지 않아요."),
    },
    "not-found": {
      code: "LOCAL_MODEL_NOT_FOUND",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.notFound", "장면이 가리키는 VRM을 이 기기의 검증 라이브러리에서 찾지 못했어요."),
    },
    "size-mismatch": {
      code: "LOCAL_MODEL_SIZE_MISMATCH",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.sizeMismatch", "로컬 VRM의 실제 크기가 장면 문서의 모델 크기와 일치하지 않아요."),
    },
  };
  return {
    ...details[missing.reason],
    hash: missing.hash,
    pointers: missing.pointers,
    ...(missing.policyReasons ? { policyReasons: missing.policyReasons } : {}),
  };
}

/**
 * Resolves, re-hashes, and validates every attachment-backed VRM. Equal hashes become one archive
 * attachment with all of their exact model-hash pointers. Missing or conflicting rows are never
 * substituted with a similarly named/id'd model.
 */
export async function prepareStudioVrmProjectArchiveExport(
  project: StudioProjectFile | unknown,
  dependencyOverrides: Partial<StudioVrmProjectLibraryDependencies> = {},
  useContextReceipt: StudioVrmProjectArchiveUseContextReceipt | null = null,
): Promise<PrepareStudioVrmProjectArchiveExportResult> {
  const dependencies = resolveDependencies(dependencyOverrides);
  // Capture a bounded canonical snapshot before the first asynchronous library lookup.
  const grouped = groupReferences(snapshotProjectVrmReferences(project).references);
  const attachments: StudioProjectArchiveAttachmentInput[] = [];
  const missing: StudioVrmProjectArchiveMissingModel[] = [];

  for (const [hash, references] of grouped) {
    const pointers = references.map(({ pointer }) => pointer);
    if (metadataConflict(references)) {
      missing.push({ hash, pointers, reason: "metadata-conflict" });
      continue;
    }
    const expectedBytes = references[0]?.model.byteSize;
    if (!expectedBytes) {
      missing.push({ hash, pointers, reason: "metadata-conflict" });
      continue;
    }
    const resolved = await resolveVerifiedStoredModel(hash, expectedBytes, dependencies);
    if (!resolved.match) {
      missing.push({ hash, pointers, reason: resolved.reason });
      continue;
    }
    const receipt = resolved.match.licenseAuthority.status === "verified"
      ? resolved.match.licenseAuthority.receipt
      : null;
    const archivePolicy = evaluateStudioVrmLicenseAuthority(
      resolved.match.licenseAuthority,
      "project-archive-redistribution",
      receipt ? studioVrmProjectArchiveActionContext(useContextReceipt, receipt) : {},
    );
    if (!archivePolicy.authorized) {
      missing.push({
        hash,
        pointers,
        reason: "license-restricted",
        policyReasons: archivePolicy.reasons.map(({ message }) => message),
      });
      continue;
    }
    const documentReferences: StudioProjectArchiveDocumentReference[] = pointers.map((pointer) => ({
      pointer,
      usage: "vrm",
      mode: "sha256-prefixed",
    }));
    attachments.push({
      kind: "vrm",
      data: resolved.match.blob,
      mimeType: "model/vrm",
      documentReferences,
    });
  }

  const diagnostics = missing.map(diagnosticForMissing);
  return { attachments, missing, diagnostics, isComplete: missing.length === 0 };
}

/** Read-only first pass used to render the exact multi-model archive consent UI. */
export async function prepareStudioVrmProjectArchiveUseContextAttestation(
  project: StudioProjectFile | unknown,
  dependencyOverrides: Partial<StudioVrmProjectLibraryDependencies> = {},
): Promise<StudioVrmProjectArchiveAttestationPlan> {
  const dependencies = resolveDependencies(dependencyOverrides);
  const grouped = groupReferences(snapshotProjectVrmReferences(project).references);
  const authorities: Array<StudioVrmLicenseAuthority | null> = [];
  for (const [hash, references] of grouped) {
    if (metadataConflict(references)) {
      authorities.push(null);
      continue;
    }
    const expectedBytes = references[0]?.model.byteSize;
    if (!expectedBytes) {
      authorities.push(null);
      continue;
    }
    const resolved = await resolveVerifiedStoredModel(hash, expectedBytes, dependencies);
    authorities.push(resolved.match?.licenseAuthority ?? null);
  }
  return prepareStudioVrmProjectArchiveAttestation(authorities);
}

function diagnosticForImportedFailure(
  hash: VrmContentHash,
  pointers: readonly string[],
  failure: ImportedAttachmentFailure,
): StudioVrmProjectLibraryDiagnostic {
  const details: Record<ImportedAttachmentFailure, {
    code: StudioVrmProjectLibraryDiagnosticCode;
    message: string;
  }> = {
    "bytes-invalid": {
      code: "ATTACHMENT_BYTES_INVALID",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.attachmentBytesInvalid", "archive의 VRM attachment가 GLB/VRM 안전 검사를 통과하지 못했어요."),
    },
    "hash-mismatch": {
      code: "ATTACHMENT_HASH_MISMATCH",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.attachmentHashMismatch", "archive VRM attachment의 실제 SHA-256이 장면 문서와 일치하지 않아요."),
    },
    "metadata-mismatch": {
      code: "ATTACHMENT_METADATA_MISMATCH",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.attachmentMetadataMismatch", "archive VRM attachment가 장면 문서의 모델 해시 위치와 안전하게 연결되지 않았어요."),
    },
    "mime-mismatch": {
      code: "ATTACHMENT_MIME_MISMATCH",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.attachmentMimeMismatch", "archive attachment의 kind 또는 MIME이 VRM 계약과 일치하지 않아요."),
    },
    missing: {
      code: "ATTACHMENT_MISSING",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.attachmentMissing", "가져온 archive에 장면이 사용하는 VRM attachment가 없어요."),
    },
    "size-mismatch": {
      code: "ATTACHMENT_METADATA_MISMATCH",
      message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.attachmentSizeMismatch", "archive VRM attachment의 실제 크기가 장면 문서와 일치하지 않아요."),
    },
  };
  return { ...details[failure], hash, pointers };
}

/**
 * Authenticates only VRM attachments referenced by the imported project. This phase is deliberately
 * read-only: blobs stay in this bounded in-memory plan until the caller reaches the exact project
 * mutation seam. Local storage is never opened here because a cold SQLite open may migrate schema;
 * verified local reuse is resolved only at final commit.
 */
export async function restoreStudioVrmProjectArchiveImport(
  archive: ImportStudioProjectArchiveResult,
  dependencyOverrides: Partial<StudioVrmProjectLibraryDependencies> = {},
): Promise<RestoreStudioVrmProjectArchiveImportResult> {
  const dependencies = resolveDependencies(dependencyOverrides);
  // Snapshot both authenticated variants before the first await. Raster rehydration may differ,
  // but every complete VRM scene (including bundled scenes) must remain byte-for-byte canonical.
  const canonicalSnapshot = snapshotProjectVrmReferences(archive.canonicalProject);
  const projectSnapshot = snapshotProjectVrmReferences(archive.project);
  if (!sceneSnapshotsMatch(canonicalSnapshot, projectSnapshot)) {
    throw new StudioVrmProjectLibraryError("import-project-mismatch");
  }

  const grouped = groupReferences(canonicalSnapshot.references);
  const prepared: PreparedStudioVrmProjectArchiveModel[] = [];
  const reused: Array<{ hash: VrmContentHash; modelId: string }> = [];
  const unresolved: VrmContentHash[] = [];
  const diagnostics: StudioVrmProjectLibraryDiagnostic[] = [];

  for (const [hash, references] of grouped) {
    const pointers = references.map(({ pointer }) => pointer);
    if (metadataConflict(references)) {
      unresolved.push(hash);
      diagnostics.push({
        code: "LOCAL_MODEL_METADATA_CONFLICT",
        message: frozenStatus6Text("studio.frozenStatus6.vrmLibrary.metadataConflict", "같은 VRM 해시를 참조하는 장면들의 모델 크기 또는 MIME 정보가 충돌해요."),
        hash,
        pointers,
      });
      continue;
    }
    const expectedBytes = references[0]?.model.byteSize;
    if (!expectedBytes) {
      unresolved.push(hash);
      diagnostics.push({
        code: "LOCAL_MODEL_METADATA_CONFLICT",
        message: "VRM 장면의 모델 크기 정보가 올바르지 않아요.",
        hash,
        pointers,
      });
      continue;
    }
    const pending = {
      hash,
      expectedBytes,
      name: references[0]?.model.name ?? "VRM 모델",
    };
    const imported = archive.attachments.get(hash.slice("sha256:".length));
    if (!imported) {
      unresolved.push(hash);
      diagnostics.push(diagnosticForImportedFailure(hash, pointers, "missing"));
      prepared.push(Object.freeze({ ...pending, blob: null }));
      continue;
    }
    const coverageFailure = attachmentCoversAllReferences(
      imported,
      hash,
      expectedBytes,
      references,
    );
    if (coverageFailure) {
      unresolved.push(hash);
      diagnostics.push(diagnosticForImportedFailure(hash, pointers, coverageFailure));
      prepared.push(Object.freeze({ ...pending, blob: null }));
      continue;
    }
    const byteVerification = await verifyVrmBlob(
      imported.blob,
      hash,
      expectedBytes,
      dependencies,
    );
    if (byteVerification.failure) {
      unresolved.push(hash);
      diagnostics.push(diagnosticForImportedFailure(
        hash,
        pointers,
        byteVerification.failure,
      ));
      prepared.push(Object.freeze({ ...pending, blob: null }));
      continue;
    }
    prepared.push(Object.freeze({
      ...pending,
      blob: imported.blob,
    }));
  }

  const result: RestoreStudioVrmProjectArchiveImportResult = Object.freeze({
    project: projectSnapshot.project,
    canonicalProject: canonicalSnapshot.project,
    prepared: Object.freeze(prepared),
    reused: Object.freeze(reused),
    unresolved: Object.freeze(unresolved),
    diagnostics: Object.freeze(diagnostics),
  });
  PREPARED_IMPORTS.add(result);
  return result;
}

interface CreatedStudioVrmImportRow {
  readonly hash: VrmContentHash;
  readonly modelId: string;
}

async function rollbackCreatedStudioVrmImportRows(
  rows: readonly CreatedStudioVrmImportRow[],
  dependencies: StudioVrmProjectLibraryDependencies,
): Promise<void> {
  const failures: unknown[] = [];
  for (const row of [...rows].reverse()) {
    try {
      // False is a safe no-op: the exact created id+hash pair is already absent or no longer
      // matches. In either case compensation did not delete someone else's row.
      await dependencies.deleteStoredIfIdentityMatches(row.modelId, row.hash);
    } catch (cause) {
      failures.push(cause);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      "프로젝트 적용 실패 뒤 새로 만든 VRM 원본 일부를 안전하게 되돌리지 못했어요.",
    );
  }
}

async function verifyCommittedStudioVrmRow(
  disposition: SaveVerifiedVrmBlobDisposition,
  model: PreparedStudioVrmProjectArchiveModel,
  dependencies: StudioVrmProjectLibraryDependencies,
): Promise<VrmStoredModelWithContentIdentity | null> {
  let verified: VrmStoredModelWithContentIdentity;
  try {
    verified = await dependencies.ensureStoredIdentity(disposition.record);
  } catch {
    return null;
  }
  if (
    canonicalizeVrmContentHash(verified.contentHash) !== model.hash
    || verified.byteSize !== model.expectedBytes
    || verified.mimeType !== "model/gltf-binary"
    || verified.validationVersion !== VRM_VALIDATION_VERSION
  ) return null;
  const blobVerification = await verifyVrmBlob(
    verified.blob,
    model.hash,
    model.expectedBytes,
    dependencies,
  );
  return blobVerification.failure ? null : verified;
}

/**
 * Commits a read-only import plan at the final mutation seam and then applies the project. If the
 * downstream apply is rejected or throws, compensation compares both the newly-created private id
 * and its canonical hash. Deduplicated/pre-existing rows are never eligible for deletion.
 */
export async function installPreparedStudioVrmProjectArchiveImportAndApply<ApplyResult>(
  preparedImport: RestoreStudioVrmProjectArchiveImportResult,
  project: StudioProjectFile | unknown,
  applyProject: (project: StudioProjectFile) => ApplyResult | Promise<ApplyResult>,
  options: InstallStudioVrmProjectArchiveImportOptions<ApplyResult>,
  dependencyOverrides: Partial<StudioVrmProjectLibraryDependencies> = {},
): Promise<InstallStudioVrmProjectArchiveImportResult<ApplyResult>> {
  if (!PREPARED_IMPORTS.has(preparedImport)) {
    throw new StudioVrmProjectLibraryError("import-plan-invalid");
  }
  const dependencies = resolveDependencies(dependencyOverrides);
  const applySnapshot = snapshotProjectVrmReferences(project);
  const preparedSnapshot = snapshotProjectVrmReferences(preparedImport.project);
  if (!sceneSnapshotsMatch(preparedSnapshot, applySnapshot)) {
    throw new StudioVrmProjectLibraryError("import-project-mismatch");
  }
  // A prepared Blob plan is mutation-scoped and one-shot; retrying requires a fresh authenticated
  // archive read so callers cannot replay stale bytes after a failed route/application attempt.
  PREPARED_IMPORTS.delete(preparedImport);

  const installed: CreatedStudioVrmImportRow[] = [];
  const reused: Array<{ hash: VrmContentHash; modelId: string }> = [];
  const unresolved = [...preparedImport.unresolved];
  const diagnostics = [...preparedImport.diagnostics];
  try {
    for (const model of preparedImport.prepared) {
      const existing = await resolveVerifiedStoredModel(
        model.hash,
        model.expectedBytes,
        dependencies,
      );
      if (existing.match) {
        reused.push({ hash: model.hash, modelId: existing.match.record.id });
        const unresolvedIndex = unresolved.indexOf(model.hash);
        if (unresolvedIndex >= 0) unresolved.splice(unresolvedIndex, 1);
        for (let index = diagnostics.length - 1; index >= 0; index -= 1) {
          if (diagnostics[index]?.hash === model.hash) diagnostics.splice(index, 1);
        }
        continue;
      }

      if (!model.blob) continue;

      let disposition: SaveVerifiedVrmBlobDisposition;
      try {
        disposition = await dependencies.saveVerifiedBlobWithDisposition({
          name: model.name,
          blob: model.blob,
          expectedHash: model.hash,
        });
      } catch (cause) {
        throw new StudioVrmProjectLibraryError("import-commit-failed", { cause });
      }
      if (disposition.created) {
        // Register before post-write verification so every newly rooted row is compensatable.
        installed.push({ hash: model.hash, modelId: disposition.record.id });
      }
      const verified = await verifyCommittedStudioVrmRow(disposition, model, dependencies);
      if (!verified) throw new StudioVrmProjectLibraryError("import-commit-failed");
      if (!disposition.created) {
        reused.push({ hash: model.hash, modelId: verified.id });
      } else if (verified.id !== disposition.record.id) {
        throw new StudioVrmProjectLibraryError("import-commit-failed");
      }
    }

    const applyResult = await applyProject(applySnapshot.project);
    if (!options.didApply(applyResult)) {
      await rollbackCreatedStudioVrmImportRows(installed, dependencies);
      installed.length = 0;
    }
    return {
      project: applySnapshot.project,
      installed: Object.freeze([...installed]),
      reused: Object.freeze(reused),
      unresolved: Object.freeze(unresolved),
      diagnostics: Object.freeze(diagnostics),
      applyResult,
    };
  } catch (cause) {
    try {
      await rollbackCreatedStudioVrmImportRows(installed, dependencies);
    } catch (rollbackCause) {
      throw new AggregateError(
        [cause, rollbackCause],
        "VRM archive 가져오기와 정확한 보상을 모두 완료하지 못했어요.",
        { cause: rollbackCause },
      );
    }
    throw cause;
  }
}
