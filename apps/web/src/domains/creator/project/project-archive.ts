import { canonicalizeProjectValue, canonicalJson, isRecord, warning } from "./archive/studio-project-archive-canonical-json";
import { resolveStudioProjectArchiveLimits as resolveLimits } from "./archive/studio-project-archive-limits";
import { collectStudioRasterArchiveAttachments, verifyStudioBg3dProjectArchiveBodies } from "./archive/studio-project-raster-archive";
import { STUDIO_BG3D_GLB_MIME } from "../bg3d/studio-bg3d-scene-document";
import { studioProjectArchiveReferenceMode as documentReferenceMode } from "./project-archive-dependencies";
import { parseStudioProjectFile, type StudioProjectFile } from "./project-file";
import { collectStudioBg3dSixPassProjectBundles } from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-project-contract";
import {
  buildStudioPackageArchiveBlob,
  type StudioPackageArchiveSource,
} from "../studio-package-archive";
import { hasStudioSixPassBundleProjectContent } from "../studio-project-version";
import {
  assertBg3dIntegrityReferencesCovered,
  assertVrmSurfacePaintIntegrityReferencesCovered,
  collectStudioBg3dProjectArchivePlan,
  linked3dArchiveCoverage,
  scanExternalProjectDependencies,
  validateBg3dArchiveGlb,
  validateVrmSurfacePaintPng,
  warnUncoveredReferenceBoardAttachments,
} from "./project-archive/archive-3d-integrity";
import { addAttachmentCandidate, extractEmbeddedAssets } from "./project-archive/archive-attachment-bytes";
import {
  DocumentReferenceInputSchema,
  SAFE_ARCHIVE_PATH_PATTERN,
  STUDIO_PROJECT_ARCHIVE_ASSET_URI_PREFIX,
  STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS,
  STUDIO_PROJECT_ARCHIVE_LIMITS,
  STUDIO_PROJECT_ARCHIVE_MIME,
  STUDIO_PROJECT_ARCHIVE_SCHEMA,
  STUDIO_PROJECT_ARCHIVE_VERSION,
  StudioProjectArchiveError,
  assetUri,
  compareText,
  diagnosticsAreSelfContained,
  fail,
  fatalTextDecoder,
  resolveStudioProjectArchiveAttachment,
  rethrowPackageArchiveError,
  sha256Prefixed,
  studioProjectArchiveAssetSha256,
  textEncoder,
  type BuildContext,
  type BuildStudioProjectArchiveInput,
  type BuildStudioProjectArchiveResult,
  type ImportStudioProjectArchiveOptions,
  type ImportStudioProjectArchiveResult,
  type StudioBg3dProjectArchiveAttachmentPlan,
  type StudioBg3dProjectArchivePlan,
  type StudioProjectArchiveAttachmentInput,
  type StudioProjectArchiveAttachmentKind,
  type StudioProjectArchiveDiagnostic,
  type StudioProjectArchiveDiagnosticCode,
  type StudioProjectArchiveDiagnosticSeverity,
  type StudioProjectArchiveDocumentReference,
  type StudioProjectArchiveImportedAttachment,
  type StudioProjectArchiveLimits,
  type StudioProjectArchiveManifest,
  type StudioProjectArchiveManifestAttachment,
  type StudioProjectArchiveManifestProject,
  type StudioProjectArchiveOptions,
} from "./project-archive/archive-contract";
import { executeImportStudioProjectArchive } from "./project-archive/archive-import";
import {
  addDocumentReference,
  assertProjectAssetUrisCovered,
  canonicalAttachmentMime,
  finalizeManifestAttachment,
  getPointer,
  setPointer,
  sha256Bytes,
  validateCanonicalManifest,
} from "./project-archive/archive-pointer-manifest";
import { migrateLegacyStudio3dImageFragments } from "./project-archive/archive-project-schema";

/**
 * Self-contained ToonStudio project archive.
 *
 * Privacy and integrity boundary:
 * - project input always passes through studio-project-file, which redacts raw AI prompts;
 * - credential-shaped fields are removed before canonical project.json is produced;
 * - embedded raster data URLs and caller-provided binary assets are content-addressed and deduped;
 * - import accepts only the deterministic UTF-8 ZIP32/store subset emitted by our archive writer;
 * - every document and attachment byte is CRC-32, SHA-256, size, MIME-signature, and reference checked.
 */
export {
  SAFE_ARCHIVE_PATH_PATTERN,
  STUDIO_PROJECT_ARCHIVE_ASSET_URI_PREFIX,
  STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS,
  STUDIO_PROJECT_ARCHIVE_LIMITS,
  STUDIO_PROJECT_ARCHIVE_MIME,
  STUDIO_PROJECT_ARCHIVE_SCHEMA,
  STUDIO_PROJECT_ARCHIVE_VERSION,
  StudioProjectArchiveError,
  collectStudioBg3dProjectArchivePlan,
  fail,
  fatalTextDecoder,
  resolveStudioProjectArchiveAttachment,
  studioProjectArchiveAssetSha256,
  textEncoder,
};

export type {
  BuildStudioProjectArchiveInput,
  BuildStudioProjectArchiveResult,
  ImportStudioProjectArchiveOptions,
  ImportStudioProjectArchiveResult,
  StudioBg3dProjectArchiveAttachmentPlan,
  StudioBg3dProjectArchivePlan,
  StudioProjectArchiveAttachmentInput,
  StudioProjectArchiveAttachmentKind,
  StudioProjectArchiveDiagnostic,
  StudioProjectArchiveDiagnosticCode,
  StudioProjectArchiveDiagnosticSeverity,
  StudioProjectArchiveDocumentReference,
  StudioProjectArchiveImportedAttachment,
  StudioProjectArchiveLimits,
  StudioProjectArchiveManifest,
  StudioProjectArchiveManifestAttachment,
  StudioProjectArchiveManifestProject,
  StudioProjectArchiveOptions,
};

/** Build a deterministic, self-contained `.toonproject.zip` Blob without writing or downloading. */
export async function buildStudioProjectArchive(
  input: BuildStudioProjectArchiveInput,
  options: StudioProjectArchiveOptions = {}
): Promise<BuildStudioProjectArchiveResult> {
  options.signal?.throwIfAborted();
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    fail("PROJECT_INVALID", "archiveInputInvalid");
  }
  if (input.attachments !== undefined && !Array.isArray(input.attachments)) {
    fail("ATTACHMENT_COUNT_LIMIT", "attachmentInputNotArray");
  }
  let limits = resolveLimits(options.limits, true);
  const diagnostics: StudioProjectArchiveDiagnostic[] = [];
  const boundedInput = canonicalizeProjectValue(input.project, "", 0, {
    embeddedRasterBudget: { bytes: 0, count: 0 },
    seen: new WeakSet(),
    diagnostics,
    limits,
    nodes: 0,
  });
  let parsedProject: StudioProjectFile;
  try {
    parsedProject = parseStudioProjectFile(boundedInput);
  } catch (cause) {
    throw new StudioProjectArchiveError(
      "PROJECT_INVALID",
      "projectFileInvalid",
      {},
      undefined,
      cause,
    );
  }
  limits = resolveLimits(options.limits, hasStudioSixPassBundleProjectContent(parsedProject.pagesList, parsedProject.master));
  await collectStudioBg3dSixPassProjectBundles(parsedProject);
  const canonicalProjectValue = canonicalizeProjectValue(parsedProject, "", 0, {
    embeddedRasterBudget: { bytes: 0, count: 0 },
    seen: new WeakSet(),
    diagnostics,
    limits,
    nodes: 0,
  });
  if (!isRecord(canonicalProjectValue)) fail("PROJECT_INVALID", "projectRootInvalid");
  migrateLegacyStudio3dImageFragments(canonicalProjectValue);
  const context: BuildContext = {
    limits,
    diagnostics,
    attachments: new Map(),
    pointerOwners: new Map(),
    pointerModes: new Map(),
    attachmentCandidates: 0,
    processedAttachmentBytes: 0,
    references: 0,
    signal: options.signal,
  };
  await extractEmbeddedAssets(canonicalProjectValue, "", context);

  const bundlePlan = await collectStudioRasterArchiveAttachments(canonicalProjectValue, limits, { attachments: input.attachments, signal: options.signal });
  for (const candidate of [...(input.attachments ?? []), ...bundlePlan.attachments]) {
    if (!isRecord(candidate)
      || !STUDIO_PROJECT_ARCHIVE_ATTACHMENT_KINDS.includes(candidate.kind as StudioProjectArchiveAttachmentKind)) {
      fail("MIME_MISMATCH", "unsupportedKind");
    }
    if (candidate.documentReferences !== undefined && !Array.isArray(candidate.documentReferences)) {
      fail("DOCUMENT_REFERENCE_MISSING", "referenceListNotArray");
    }
    const attachmentInput = candidate as unknown as StudioProjectArchiveAttachmentInput;
    const attachment = await addAttachmentCandidate(context, attachmentInput);
    const references = candidate.documentReferences ?? [];
    if (references.length === 0) {
      warning(diagnostics, "ATTACHMENT_ORPHANED", "orphaned");
    }
    for (const reference of references) {
      const parsedReference = DocumentReferenceInputSchema.safeParse(reference);
      if (!parsedReference.success) {
        fail("DOCUMENT_REFERENCE_MISSING", "referenceShapeInvalid");
      }
      const documentReference: StudioProjectArchiveDocumentReference = parsedReference.data;
      if (documentReference.usage !== attachmentInput.kind) {
        fail("DOCUMENT_REFERENCE_CONFLICT", "usageKindMismatch", {
          pointer: documentReference.pointer,
        });
      }
      const current = getPointer(canonicalProjectValue, documentReference.pointer);
      if (!current.found) {
        fail("DOCUMENT_REFERENCE_MISSING", "pointerTargetMissing", {
          pointer: documentReference.pointer,
        });
      }
      const currentHash = studioProjectArchiveAssetSha256(current.value);
      if (documentReferenceMode(documentReference) === "sha256-prefixed") {
        if (current.value !== sha256Prefixed(attachment.sha256)) {
          fail("DOCUMENT_REFERENCE_MISMATCH", "sha256ReferenceMismatch", {
            pointer: documentReference.pointer,
          });
        }
      } else {
        if (currentHash && currentHash !== attachment.sha256) {
          fail("DOCUMENT_REFERENCE_CONFLICT", "pointerAlreadyLinked", {
            pointer: documentReference.pointer,
          });
        }
        if (!setPointer(canonicalProjectValue, documentReference.pointer, assetUri(attachment.sha256))) {
          fail("DOCUMENT_REFERENCE_MISSING", "pointerUpdateFailed", {
            pointer: documentReference.pointer,
          });
        }
      }
      addDocumentReference(context, attachment, documentReference);
    }
  }
  bundlePlan.assertSuppliedReferences();
  assertProjectAssetUrisCovered(
    canonicalProjectValue,
    context.pointerOwners,
    new Set(context.attachments.keys())
  );
  const archiveAttachmentEvidence = new Map(
    [...context.attachments].map(([sha256, attachment]) => [sha256, {
      byteSize: attachment.byteSize,
      mimeType: canonicalAttachmentMime(attachment),
      kinds: [...attachment.kinds],
      documentReferences: [...attachment.references.values()],
    }]),
  );
  const { assertStudioPsdSourceArchiveEvidence } = await import("../export/studio-psd-source-archive");
  assertStudioPsdSourceArchiveEvidence(canonicalProjectValue, [...archiveAttachmentEvidence].map(([sha256, attachment]) => ({ sha256, ...attachment })));
  const surfacePaintPlan = assertVrmSurfacePaintIntegrityReferencesCovered(
    canonicalProjectValue,
    archiveAttachmentEvidence,
  );
  for (const planned of surfacePaintPlan) {
    const source = context.attachments.get(planned.sha256);
    if (!source) {
      fail("ATTACHMENT_MISSING", "vrmPaintPngNotFound");
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await source.blob.arrayBuffer());
    } catch {
      fail("MIME_SIGNATURE_MISMATCH", "vrmPaintPngReadFailed");
    }
    await validateVrmSurfacePaintPng(planned, bytes);
  }
  const bg3dPlan = assertBg3dIntegrityReferencesCovered(
    canonicalProjectValue,
    archiveAttachmentEvidence,
    limits
  );
  let bg3dCumulativeBytes = 0;
  for (const planned of bg3dPlan.attachments) {
    const source = context.attachments.get(planned.sha256);
    if (!source) fail("ATTACHMENT_MISSING", "bg3dGlbNotFound");
    const result = await validateBg3dArchiveGlb(
      planned,
      new Uint8Array(await source.blob.arrayBuffer()),
      bg3dCumulativeBytes,
      limits.maxTotalAttachmentBytes
    );
    source.blob = new Blob([result.verifiedBytes.slice().buffer as ArrayBuffer], {
      type: STUDIO_BG3D_GLB_MIME,
    });
    bg3dCumulativeBytes = result.cumulativeBytesAfter;
  }

  const canonicalProject = parseStudioProjectFile(canonicalProjectValue);
  canonicalProjectValue.version = canonicalProject.version;
  const linked3dCoveredPointers = await linked3dArchiveCoverage(
    canonicalProject,
    [...archiveAttachmentEvidence].map(([sha256, evidence]) => ({ sha256, ...evidence })),
  );
  warnUncoveredReferenceBoardAttachments(
    canonicalProject,
    diagnostics,
    ({ pointer, sha256 }) => {
      const attachment = context.attachments.get(sha256);
      return context.pointerOwners.get(pointer) === sha256
        && context.pointerModes.get(pointer) === "sha256-prefixed"
        && attachment?.kinds.has("reference") === true
        && [...attachment.references.values()].some((reference) =>
          reference.pointer === pointer
          && reference.usage === "reference"
          && documentReferenceMode(reference) === "sha256-prefixed"
        );
    }
  );
  await verifyStudioBg3dProjectArchiveBodies(canonicalProject, async (hash) => { const body = context.attachments.get(hash.slice(7)); return body ? new Uint8Array(await body.blob.arrayBuffer()) : null; }, [...archiveAttachmentEvidence].map(([sha256, value]) => ({ sha256, ...value })));
  scanExternalProjectDependencies(canonicalProject, "", diagnostics, linked3dCoveredPointers);
  const canonicalProjectJson = canonicalJson(canonicalProjectValue);
  const projectBytes = textEncoder.encode(canonicalProjectJson);
  if (projectBytes.byteLength > limits.maxProjectBytes) {
    fail("PROJECT_SIZE_LIMIT", "contentProjectTooLarge");
  }
  const projectSha256 = await sha256Bytes(projectBytes);
  const finalizedAttachments = [...context.attachments.values()]
    .map(finalizeManifestAttachment)
    .sort((left, right) => compareText(left.path, right.path));
  const attachmentBytes = finalizedAttachments.reduce((total, item) => total + item.byteSize, 0);
  const manifest: StudioProjectArchiveManifest = {
    schema: STUDIO_PROJECT_ARCHIVE_SCHEMA,
    version: STUDIO_PROJECT_ARCHIVE_VERSION,
    project: {
      path: "project.json",
      mimeType: "application/json",
      byteSize: projectBytes.byteLength,
      sha256: projectSha256,
    },
    attachments: finalizedAttachments,
    totals: {
      entryCount: finalizedAttachments.length + 2,
      attachmentCount: finalizedAttachments.length,
      attachmentBytes,
      contentBytes: projectBytes.byteLength + attachmentBytes,
    },
  };
  validateCanonicalManifest(manifest, limits);
  const manifestJson = canonicalJson(manifest);
  const manifestBytes = textEncoder.encode(manifestJson);
  if (manifestBytes.byteLength > limits.maxManifestBytes) {
    fail("MANIFEST_INVALID", "manifestTooLarge");
  }
  const mutableByHash = context.attachments;
  const entries = [
    { path: "manifest.json", data: manifestBytes },
    { path: "project.json", data: projectBytes },
    ...finalizedAttachments.map((item) => {
      const source = mutableByHash.get(item.sha256);
      if (!source) fail("ATTACHMENT_MISSING", "internalDataMissing", { path: item.path });
      return { path: item.path, data: source.blob };
    }),
  ];
  let blob: Blob;
  try {
    blob = await buildStudioPackageArchiveBlob(entries, {
      sizeProfile: hasStudioSixPassBundleProjectContent(canonicalProject.pagesList, canonicalProject.master) ? "bg3d-sixpass-project-v5" : undefined,
      mimeType: STUDIO_PROJECT_ARCHIVE_MIME,
      crc32ExecutionMode: options.crc32ExecutionMode ?? "worker", signal: options.signal,
      limits: {
        maxFiles: limits.maxAttachments + 2,
        maxEntryBytes: Math.max(limits.maxAttachmentBytes, limits.maxProjectBytes, limits.maxManifestBytes),
        maxTotalBytes: Math.min(limits.maxArchiveBytes, limits.maxTotalAttachmentBytes + limits.maxProjectBytes + limits.maxManifestBytes),
        maxArchiveBytes: limits.maxArchiveBytes,
        maxPathBytes: limits.maxPathBytes,
      },
      onProgress: options.onProgress,
    });
  } catch (cause) {
    options.signal?.throwIfAborted();
    rethrowPackageArchiveError(cause);
  }
  options.signal?.throwIfAborted();
  return {
    blob,
    manifest,
    canonicalProject,
    canonicalProjectJson,
    isSelfContained: diagnosticsAreSelfContained(diagnostics),
    diagnostics,
  };
}

/**
 * Import and fully authenticate a self-contained project archive without creating object URLs.
 * Passing a Blob enables slice-based random access; Uint8Array/ArrayBuffer inputs are defensively
 * snapshotted and therefore best reserved for tests or already-small archives.
 */
export async function importStudioProjectArchive(
  source: StudioPackageArchiveSource,
  options: ImportStudioProjectArchiveOptions = {}
): Promise<ImportStudioProjectArchiveResult> {
  return executeImportStudioProjectArchive(source, options);
}
