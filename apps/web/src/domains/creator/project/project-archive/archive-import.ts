import { canonicalJson } from "../archive/studio-project-archive-canonical-json";
import { resolveStudioProjectArchiveLimits as resolveLimits } from "../archive/studio-project-archive-limits";
import { verifyStudioBg3dProjectArchiveBodies } from "../archive/studio-project-raster-archive";
import { STUDIO_BG3D_GLB_MIME } from "../../bg3d/studio-bg3d-scene-document";
import { studioProjectArchiveReferenceMode as documentReferenceMode } from "../project-archive-dependencies";
import { createZipReader, parseZipEntries, readVerifiedEntry } from "../project-archive-zip";
import { parseStudioProjectFile, type StudioProjectFile } from "../project-file";
import { collectStudioBg3dSixPassProjectBundles } from "../../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-project-contract";
import type { StudioPackageArchiveSource } from "../../studio-package-archive";
import { hasStudioSixPassBundleProjectContent } from "../../studio-project-version";
import {
  assertBg3dIntegrityReferencesCovered,
  assertVrmSurfacePaintIntegrityReferencesCovered,
  linked3dArchiveCoverage,
  scanExternalProjectDependencies,
  validateBg3dArchiveGlb,
  validateVrmSurfacePaintPng,
  warnUncoveredReferenceBoardAttachments,
} from "./archive-3d-integrity";
import { inspectAttachmentBytes } from "./archive-attachment-bytes";
import {
  ManifestSchema,
  assetUri,
  diagnosticsAreSelfContained,
  fail,
  sha256Prefixed,
  type ImportStudioProjectArchiveOptions,
  type ImportStudioProjectArchiveResult,
  type StudioProjectArchiveDiagnostic,
  type StudioProjectArchiveImportedAttachment,
} from "./archive-contract";
import {
  assertProjectAssetUrisCovered,
  attachmentPath,
  bytesToBase64,
  getPointer,
  manifestMimeAllowed,
  parseCanonicalJson,
  setPointer,
  sha256Bytes,
  validateCanonicalManifest,
} from "./archive-pointer-manifest";
import { parseCanonicalProject } from "./archive-project-schema";

/**
 * Import and fully authenticate a self-contained project archive without creating object URLs.
 * Passing a Blob enables slice-based random access; Uint8Array/ArrayBuffer inputs are defensively
 * snapshotted and therefore best reserved for tests or already-small archives.
 */
export async function executeImportStudioProjectArchive(
  source: StudioPackageArchiveSource,
  options: ImportStudioProjectArchiveOptions = {}
): Promise<ImportStudioProjectArchiveResult> {
  options.signal?.throwIfAborted();
  let limits = resolveLimits(options.limits, true);
  const diagnostics: StudioProjectArchiveDiagnostic[] = [];
  const reader = createZipReader(source, limits);
  const zipEntries = await parseZipEntries(reader, limits, options.signal);
  const byPath = new Map(zipEntries.map((entry) => [entry.path, entry]));
  const manifestEntry = byPath.get("manifest.json");
  if (!manifestEntry) fail("MANIFEST_INVALID", "manifestMissing");
  if (manifestEntry.uncompressedBytes > limits.maxManifestBytes) {
    fail("MANIFEST_INVALID", "manifestTooLarge");
  }
  const manifest = parseCanonicalJson(
    await readVerifiedEntry(reader, manifestEntry, options.signal),
    ManifestSchema,
    "MANIFEST_INVALID",
    "manifest.json"
  );
  validateCanonicalManifest(manifest, limits);
  const expectedPaths = new Set(["manifest.json", manifest.project.path, ...manifest.attachments.map((item) => item.path)]);
  for (const path of expectedPaths) {
    if (!byPath.has(path)) {
      fail(path === "project.json" ? "PROJECT_MISSING" : "ATTACHMENT_MISSING", "manifestDeclaredFileAbsent", { path });
    }
  }
  for (const path of byPath.keys()) {
    if (!expectedPaths.has(path)) fail("UNEXPECTED_ENTRY", "unexpectedEntry", { path });
  }
  if (byPath.size !== manifest.totals.entryCount) fail("MANIFEST_INVALID", "entryCountDiffersFromZip");

  const projectEntry = byPath.get(manifest.project.path);
  if (!projectEntry) fail("PROJECT_MISSING", "projectMissing");
  if (projectEntry.uncompressedBytes !== manifest.project.byteSize || projectEntry.uncompressedBytes > limits.maxProjectBytes) {
    fail("PROJECT_SIZE_LIMIT", "projectSizeDiffersFromManifest");
  }
  const projectBytes = await readVerifiedEntry(reader, projectEntry, options.signal);
  if (await sha256Bytes(projectBytes) !== manifest.project.sha256) {
    fail("HASH_MISMATCH", "projectHashFailed", { path: manifest.project.path });
  }
  options.signal?.throwIfAborted();
  const parsedProject = parseCanonicalProject(
    projectBytes,
    limits,
    diagnostics,
    manifest.version
  );
  const canonicalProject = parsedProject.stored;
  limits = resolveLimits(options.limits, hasStudioSixPassBundleProjectContent(canonicalProject.pagesList, canonicalProject.master));
  if (reader.size > limits.maxArchiveBytes || zipEntries.reduce((sum, entry) => sum + entry.uncompressedBytes, 0) > limits.maxArchiveBytes) fail("ARCHIVE_SIZE_LIMIT", "archiveTooLarge");
  validateCanonicalManifest(manifest, limits);
  await collectStudioBg3dSixPassProjectBundles(canonicalProject);
  const rehydratedValue = JSON.parse(canonicalJson(parsedProject.value)) as Record<string, unknown>;
  const importedAttachments = new Map<string, StudioProjectArchiveImportedAttachment>();
  const manifestAssetPointerOwners = new Map<string, string>();
  for (const attachment of manifest.attachments) {
    for (const reference of attachment.documentReferences) {
      if (documentReferenceMode(reference) === "asset-uri") {
        manifestAssetPointerOwners.set(reference.pointer, attachment.sha256);
      }
    }
  }
  assertProjectAssetUrisCovered(
    parsedProject.value,
    manifestAssetPointerOwners,
    new Set(manifest.attachments.map(({ sha256 }) => sha256))
  );
  const bg3dPlan = assertBg3dIntegrityReferencesCovered(
    parsedProject.stored,
    new Map(manifest.attachments.map((attachment) => [attachment.sha256, attachment])),
    limits
  );
  const bg3dPlanByHash = new Map(bg3dPlan.attachments.map((attachment) => [
    attachment.sha256,
    attachment,
  ]));
  const surfacePaintPlan = assertVrmSurfacePaintIntegrityReferencesCovered(
    parsedProject.stored,
    new Map(manifest.attachments.map((attachment) => [attachment.sha256, attachment])),
  );
  const surfacePaintPlanByHash = new Map(surfacePaintPlan.map((attachment) => [
    attachment.sha256,
    attachment,
  ]));
  let bg3dCumulativeBytes = 0;

  for (const metadata of manifest.attachments) {
    options.signal?.throwIfAborted();
    const entry = byPath.get(metadata.path);
    if (!entry) fail("ATTACHMENT_MISSING", "fileAbsent", { path: metadata.path });
    if (entry.uncompressedBytes !== metadata.byteSize) {
      fail("ATTACHMENT_SIZE_LIMIT", "sizeDiffersFromManifest", { path: metadata.path });
    }
    const bytes = await readVerifiedEntry(reader, entry, options.signal);
    if (await sha256Bytes(bytes) !== metadata.sha256) {
      fail("HASH_MISMATCH", "attachmentHashFailed", { path: metadata.path });
    }
    options.signal?.throwIfAborted();
    if (!manifestMimeAllowed(metadata.mimeType, metadata.kinds)) {
      fail("MIME_MISMATCH", "vrmMimeInvalid", { path: metadata.path });
    }
    const detectedKinds = new Set(metadata.kinds);
    for (const kind of metadata.kinds) {
      const detected = inspectAttachmentBytes(bytes, kind, metadata.mimeType, diagnostics);
      const vrmGlbAlias = metadata.kinds.includes("vrm") && (kind === "vrm" || kind === "glb");
      if (!vrmGlbAlias && metadata.mimeType !== detected) {
        fail("MIME_MISMATCH", "declaredMimeDiffersFromFile", { path: metadata.path });
      }
    }
    if (attachmentPath(metadata.sha256, metadata.mimeType, detectedKinds) !== metadata.path) {
      fail("PATH_INVALID", "contentPathInvalid", { path: metadata.path });
    }
    const plannedSurfacePaint = surfacePaintPlanByHash.get(metadata.sha256);
    if (plannedSurfacePaint) {
      await validateVrmSurfacePaintPng(plannedSurfacePaint, bytes);
    }
    let rehydratedDataUrl: string | undefined;
    for (const reference of metadata.documentReferences) {
      const current = getPointer(rehydratedValue, reference.pointer);
      const mode = documentReferenceMode(reference);
      const expected = mode === "sha256-prefixed"
        ? sha256Prefixed(metadata.sha256)
        : assetUri(metadata.sha256);
      if (!current.found || current.value !== expected) {
        fail("DOCUMENT_REFERENCE_MISMATCH", "projectReferenceDiffersFromManifest", {
          path: metadata.path,
          pointer: reference.pointer,
        });
      }
      if (
        mode === "asset-uri"
        && options.rehydrateDataUrls !== false
        && (reference.usage === "raster" || reference.usage === "mask" || reference.usage === "reference")
        && !setPointer(
          rehydratedValue,
          reference.pointer,
          rehydratedDataUrl ??= `data:${metadata.mimeType};base64,${bytesToBase64(bytes)}`
        )
      ) {
        fail("DOCUMENT_REFERENCE_MISMATCH", "dataUrlReferenceRestoreFailed", {
          path: metadata.path,
          pointer: reference.pointer,
        });
      }
    }
    const plannedBg3d = bg3dPlanByHash.get(metadata.sha256);
    let importedBlob = reader.slice(entry.dataOffset, entry.uncompressedBytes, metadata.mimeType);
    if (plannedBg3d) {
      const result = await validateBg3dArchiveGlb(
        plannedBg3d,
        bytes,
        bg3dCumulativeBytes,
        limits.maxTotalAttachmentBytes
      );
      importedBlob = new Blob([result.verifiedBytes.slice().buffer as ArrayBuffer], {
        type: STUDIO_BG3D_GLB_MIME,
      });
      bg3dCumulativeBytes = result.cumulativeBytesAfter;
    }
    importedAttachments.set(metadata.sha256, {
      metadata,
      blob: importedBlob,
    });
  }

  const manifestByHash = new Map(manifest.attachments.map((attachment) => [
    attachment.sha256,
    attachment,
  ]));
  const linked3dCoveredPointers = await linked3dArchiveCoverage(canonicalProject, manifest.attachments);
  warnUncoveredReferenceBoardAttachments(
    canonicalProject,
    diagnostics,
    ({ pointer, sha256 }) => {
      const attachment = manifestByHash.get(sha256);
      return attachment?.kinds.includes("reference") === true
        && attachment.documentReferences.some((reference) =>
          reference.pointer === pointer
          && reference.usage === "reference"
          && documentReferenceMode(reference) === "sha256-prefixed"
        );
    }
  );
  const { assertStudioPsdSourceArchiveEvidence } = await import("../../export/studio-psd-source-archive");
  assertStudioPsdSourceArchiveEvidence(canonicalProject, manifest.attachments);
  await verifyStudioBg3dProjectArchiveBodies(canonicalProject, async (hash) => { const body = importedAttachments.get(hash.slice(7)); return body ? new Uint8Array(await body.blob.arrayBuffer()) : null; }, manifest.attachments);
  scanExternalProjectDependencies(rehydratedValue, "", diagnostics, linked3dCoveredPointers);
  let project: StudioProjectFile;
  try {
    project = parseStudioProjectFile(rehydratedValue);
  } catch {
    fail("PROJECT_INVALID", "restoredProjectInvalid");
  }
  return {
    project,
    canonicalProject,
    manifest,
    attachments: importedAttachments,
    isSelfContained: diagnosticsAreSelfContained(diagnostics),
    diagnostics,
  };
}
