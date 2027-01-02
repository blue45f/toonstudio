import { canonicalizeProjectValue, canonicalJson, childPointer, isRecord, warning } from "../archive/studio-project-archive-canonical-json";
import { resolveStudioProjectArchiveLimits as resolveLimits } from "../archive/studio-project-archive-limits";
import { deriveStudioBg3dGlbBudgetProfiles } from "../../bg3d/studio-bg3d-device-quality";
import type {
  StudioBg3dGlbBudgetProfiles,
  StudioBg3dGlbValidationSuccess,
} from "../../bg3d/studio-bg3d-glb-validation";
import { validateStudioBg3dGlbOffMainThread } from "../../bg3d/studio-bg3d-glb-validation-worker-client";
import { STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS } from "../../bg3d/studio-bg3d-meshopt";
import {
  STUDIO_BG3D_GLB_MIME,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
} from "../../bg3d/studio-bg3d-scene-document";
import { parseStudioDrawingPracticeDocument } from "../../drawing/drawing-practice-document";
import {
  isStudioBundleArchiveMetadata,
  probableStudioProjectAssetField as probableAssetField,
  studioProjectArchiveReferenceMode as documentReferenceMode,
} from "../project-archive-dependencies";
import { parseStudioProjectFile, type StudioProjectFile } from "../project-file";
import { hasStudioSixPassBundleProjectContent } from "../../studio-project-version";
import { parseStudioReferenceBoardDocument } from "../../studio-reference-board";
import { canonicalStudioProjectVrmSceneLocations, studioVrmArchiveHistoryGroups } from "../../vrm/studio-project-vrm-scene-locations";
import type { StudioVrmSurfacePaintTexture } from "../../vrm/studio-vrm-scene-document";
import {
  STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_KIND,
  STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME,
  STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_SCHEMA_VERSION,
  verifyStudioVrmTexturePaintArtifact,
} from "../../vrm/studio-vrm-texture-paint-artifact";
import {
  StudioLinked3dPassProjectArchiveError,
  assertStudioLinked3dPassProjectArchiveEvidence,
} from "../../workspace/linked-3d-pass-project-archive";
import {
  compareReferences,
  compareText,
  fail,
  isSelfContainedUri,
  textEncoder,
  type Bg3dArchiveAttachmentEvidence,
  type StudioBg3dProjectArchiveAttachmentPlan,
  type StudioBg3dProjectArchivePlan,
  type StudioProjectArchiveDiagnostic,
  type StudioProjectArchiveDocumentReference,
  type StudioProjectArchiveLimits,
  type StudioProjectArchiveOptions,
} from "./archive-contract";

interface StudioReferenceBoardIntegrityReference {
  pointer: string;
  sha256: string;
}

interface VrmSurfacePaintArchiveReference {
  readonly sha256: string;
  readonly bindingKey: string;
  readonly byteSize: number;
  readonly width: number;
  readonly height: number;
  readonly pointer: string;
}

export interface VrmSurfacePaintArchiveAttachmentPlan {
  readonly sha256: string;
  readonly bindingKey: string;
  readonly byteSize: number;
  readonly width: number;
  readonly height: number;
  readonly documentReferences: readonly StudioProjectArchiveDocumentReference[];
}

function intersectBg3dGlbBudgets(
  left: StudioBg3dGlbBudgetProfiles,
  right: StudioBg3dGlbBudgetProfiles
): StudioBg3dGlbBudgetProfiles {
  const profile = (name: "mobile" | "desktop") => ({
    complexity: {
      maxModelBytes: Math.min(left[name].complexity.maxModelBytes, right[name].complexity.maxModelBytes),
      maxNodes: Math.min(left[name].complexity.maxNodes, right[name].complexity.maxNodes),
      maxTriangles: Math.min(left[name].complexity.maxTriangles, right[name].complexity.maxTriangles),
      maxDrawCalls: Math.min(left[name].complexity.maxDrawCalls, right[name].complexity.maxDrawCalls),
      maxMaterials: Math.min(left[name].complexity.maxMaterials, right[name].complexity.maxMaterials),
      maxLights: Math.min(left[name].complexity.maxLights, right[name].complexity.maxLights),
      maxAccessorElements: Math.min(
        left[name].complexity.maxAccessorElements,
        right[name].complexity.maxAccessorElements
      ),
      maxDecodedGeometryBytes: Math.min(
        left[name].complexity.maxDecodedGeometryBytes,
        right[name].complexity.maxDecodedGeometryBytes
      ),
      maxAnimations: Math.min(
        left[name].complexity.maxAnimations,
        right[name].complexity.maxAnimations
      ),
      maxAnimationChannels: Math.min(
        left[name].complexity.maxAnimationChannels,
        right[name].complexity.maxAnimationChannels
      ),
      maxAnimationKeyframes: Math.min(
        left[name].complexity.maxAnimationKeyframes,
        right[name].complexity.maxAnimationKeyframes
      ),
      maxAnimationValues: Math.min(
        left[name].complexity.maxAnimationValues,
        right[name].complexity.maxAnimationValues
      ),
      maxSkins: Math.min(left[name].complexity.maxSkins, right[name].complexity.maxSkins),
      maxJoints: Math.min(left[name].complexity.maxJoints, right[name].complexity.maxJoints),
      maxMorphTargets: Math.min(
        left[name].complexity.maxMorphTargets,
        right[name].complexity.maxMorphTargets
      ),
    },
    textures: {
      maxTextures: Math.min(left[name].textures.maxTextures, right[name].textures.maxTextures),
      maxTotalBytes: Math.min(left[name].textures.maxTotalBytes, right[name].textures.maxTotalBytes),
      maxDimension: Math.min(left[name].textures.maxDimension, right[name].textures.maxDimension),
    },
  });
  return { mobile: profile("mobile"), desktop: profile("desktop") };
}

/**
 * Collect every canonical BG3D model hash and its in-document integrity pointers before bytes are
 * resolved from IndexedDB/archive/bundled storage. Equal hashes dedupe across pages and master
 * elements; conflicting size, MIME, or rights declarations fail closed instead of picking one
 * silently. Optional archive limits let mobile callers preflight with the same budget as build.
 */
export function collectStudioBg3dProjectArchivePlan(
  rawProject: unknown,
  options: Pick<StudioProjectArchiveOptions, "limits"> = {}
): StudioBg3dProjectArchivePlan {
  const limits = resolveLimits(options.limits, isRecord(rawProject) && Array.isArray(rawProject.pagesList)
    && hasStudioSixPassBundleProjectContent(rawProject.pagesList, rawProject.master));
  const boundedProject = canonicalizeProjectValue(rawProject, "", 0, {
    embeddedRasterBudget: { bytes: 0, count: 0 },
    seen: new WeakSet(),
    diagnostics: [],
    limits,
    nodes: 0,
  });
  let project: StudioProjectFile;
  try {
    project = parseStudioProjectFile(boundedProject);
  } catch {
    fail("PROJECT_INVALID", "bg3dPlanProjectInvalid");
  }
  const boundedParsedProject = canonicalizeProjectValue(project, "", 0, {
    embeddedRasterBudget: { bytes: 0, count: 0 },
    seen: new WeakSet(),
    diagnostics: [],
    limits,
    nodes: 0,
  });
  if (
    textEncoder.encode(canonicalJson(boundedParsedProject, true)).byteLength
    > limits.maxProjectBytes
  ) {
    fail("PROJECT_SIZE_LIMIT", "bg3dPlanProjectTooLarge");
  }
  try {
    project = parseStudioProjectFile(boundedParsedProject);
  } catch {
    fail("PROJECT_INVALID", "bg3dPlanCanonicalFailed");
  }
  const byHash = new Map<string, StudioBg3dProjectArchiveAttachmentPlan>();
  let totalAttachmentBytes = 0;
  let referenceCount = 0;

  const visitElements = (elements: readonly unknown[], basePointer: string): void => {
    for (let elementIndex = 0; elementIndex < elements.length; elementIndex += 1) {
      const element = elements[elementIndex];
      if (!isRecord(element) || element.type !== "image" || element.bg3dScene === undefined) continue;
      const serialized = serializeStudioBg3dSceneDocument(element.bg3dScene);
      const scene = serialized ? parseStudioBg3dSceneDocument(serialized) : null;
      if (!scene) fail("PROJECT_INVALID", "bg3dSceneNotCanonical");
      const sceneValidationBudgets = deriveStudioBg3dGlbBudgetProfiles(scene);
      for (let attachmentIndex = 0; attachmentIndex < scene.attachments.length; attachmentIndex += 1) {
        const attachment = scene.attachments[attachmentIndex];
        const sha256 = attachment.hash.slice("sha256:".length);
        const reference: StudioProjectArchiveDocumentReference = {
          pointer: `${basePointer}/${elementIndex}/bg3dScene/attachments/${attachmentIndex}/hash`,
          usage: "glb",
          mode: "sha256-prefixed",
        };
        referenceCount += 1;
        if (referenceCount > limits.maxReferences) {
          fail("REFERENCE_LIMIT", "bg3dReferenceCountExceeded");
        }
        const existing = byHash.get(sha256);
        if (existing) {
          const rightsMatch =
            existing.attachment.rights.status === attachment.rights.status
            && existing.attachment.rights.commercialUse === attachment.rights.commercialUse
            && existing.attachment.rights.attributionRequired === attachment.rights.attributionRequired
            && existing.attachment.rights.attribution === attachment.rights.attribution
            && existing.attachment.rights.licenseName === attachment.rights.licenseName;
          if (
            existing.byteSize !== attachment.byteSize
            || existing.mimeType !== attachment.mime
            || !rightsMatch
          ) {
            fail("DOCUMENT_REFERENCE_CONFLICT", "bg3dHashDeclarationConflict", {
              pointer: reference.pointer,
            });
          }
          existing.validationBudgets = intersectBg3dGlbBudgets(
            existing.validationBudgets,
            sceneValidationBudgets
          );
          existing.documentReferences.push(reference);
          continue;
        }
        if (byHash.size >= limits.maxAttachments) {
          fail("ATTACHMENT_COUNT_LIMIT", "bg3dModelCountExceeded");
        }
        if (attachment.byteSize > limits.maxAttachmentBytes) {
          fail("ATTACHMENT_SIZE_LIMIT", "bg3dModelTooLarge", {
            pointer: reference.pointer,
          });
        }
        totalAttachmentBytes += attachment.byteSize;
        if (totalAttachmentBytes > limits.maxTotalAttachmentBytes) {
          fail("ATTACHMENT_SIZE_LIMIT", "bg3dModelTotalTooLarge");
        }
        byHash.set(sha256, {
          sha256,
          byteSize: attachment.byteSize,
          mimeType: attachment.mime,
          attachment,
          validationBudgets: sceneValidationBudgets,
          documentReferences: [reference],
        });
      }
    }
  };

  project.pagesList.forEach((page, pageIndex) => {
    visitElements(page.elements, `/pagesList/${pageIndex}/elements`);
  });
  if (isRecord(project.master) && Array.isArray(project.master.elements)) {
    visitElements(project.master.elements, "/master/elements");
  }
  const attachments = [...byHash.values()]
    .map((item) => ({
      ...item,
      documentReferences: item.documentReferences.slice().sort(compareReferences),
    }))
    .sort((left, right) => compareText(left.sha256, right.sha256));
  return { project, attachments, totalAttachmentBytes, referenceCount };
}

export function scanExternalProjectDependencies(
  value: unknown,
  pointer: string,
  diagnostics: StudioProjectArchiveDiagnostic[],
  coveredPointers: ReadonlySet<string> = new Set(),
): void {
  if (isStudioBundleArchiveMetadata(pointer, value)) return;
  if (typeof value === "string") {
    if (isSelfContainedUri(value) || coveredPointers.has(pointer)) return;
    const probableAsset = probableAssetField(pointer);
    const hasUriScheme = /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(value);
    if (
      /^(?:https?:|blob:)/iu.test(value)
      || (probableAsset && (value.startsWith("/") || hasUriScheme))
    ) {
      warning(diagnostics, "EXTERNAL_PROJECT_DEPENDENCY", "fieldExternalAsset", { pointer });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanExternalProjectDependencies(
      item,
      childPointer(pointer, String(index)),
      diagnostics,
      coveredPointers,
    ));
    return;
  }
  if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      scanExternalProjectDependencies(item, childPointer(pointer, key), diagnostics, coveredPointers);
    }
  }
}

export async function linked3dArchiveCoverage(
  project: StudioProjectFile,
  evidence: Parameters<typeof assertStudioLinked3dPassProjectArchiveEvidence>[1],
): Promise<ReadonlySet<string>> {
  try {
    const legacy = assertStudioLinked3dPassProjectArchiveEvidence(project, evidence);
    const { assertStudioBg3dSixPassProjectArchiveEvidence } = await import("../../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-project-archive");
    return new Set([...legacy, ...await assertStudioBg3dSixPassProjectArchiveEvidence(project, evidence)]);
  } catch (cause) {
    if (!(cause instanceof StudioLinked3dPassProjectArchiveError)) throw cause;
    const causeParams: Readonly<Record<string, string>> = cause.variant ? { causeCode: cause.code, causeVariant: cause.variant } : { detail: cause.message };
    if (cause.code === "attachment-missing") fail("ATTACHMENT_MISSING", "fromLinked3d", {}, causeParams);
    if (cause.code === "attachment-mismatch") {
      fail("DOCUMENT_REFERENCE_MISMATCH", "fromLinked3d", {}, causeParams);
    }
    fail("PROJECT_INVALID", "fromLinked3d", {}, causeParams);
  }
}

function collectReferenceBoardIntegrityReferences(
  project: StudioProjectFile
): StudioReferenceBoardIntegrityReference[] {
  const references: StudioReferenceBoardIntegrityReference[] = [];
  const document = parseStudioReferenceBoardDocument(project.referenceBoard);
  for (const [index, item] of (document?.items ?? []).entries()) {
    references.push({
      pointer: `/referenceBoard/items/${index}/asset/sha256`,
      sha256: item.asset.sha256.slice("sha256:".length),
    });
  }
  for (const [pageIndex, page] of project.pagesList.entries()) {
    const drawingPractice = parseStudioDrawingPracticeDocument(page.drawingPractice);
    if (!drawingPractice) continue;
    references.push({
      pointer: `/pagesList/${pageIndex}/drawingPractice/source/sha256`,
      sha256: drawingPractice.source.sha256.slice("sha256:".length),
    });
  }
  return references;
}

/**
 * A raw `sha256:` value is only an identity, not evidence that its bytes are inside the ZIP.
 * Reference-board hashes are optional external dependencies, so unlike BG3D models they produce a
 * self-containment warning instead of making project export/import fail.
 */
export function warnUncoveredReferenceBoardAttachments(
  project: StudioProjectFile,
  diagnostics: StudioProjectArchiveDiagnostic[],
  isCovered: (reference: StudioReferenceBoardIntegrityReference) => boolean
): void {
  for (const reference of collectReferenceBoardIntegrityReferences(project)) {
    if (isCovered(reference)) continue;
    warning(diagnostics, "EXTERNAL_PROJECT_DEPENDENCY", "referenceBoardBytesAbsent", { pointer: reference.pointer });
  }
}

function collectVrmSurfacePaintArchivePlan(
  project: unknown,
): readonly VrmSurfacePaintArchiveAttachmentPlan[] {
  let parsed: StudioProjectFile;
  try {
    parsed = parseStudioProjectFile(project);
  } catch {
    fail("PROJECT_INVALID", "vrmPaintProjectInvalid");
  }
  const references: VrmSurfacePaintArchiveReference[] = [];
  const visitElements = (elements: readonly unknown[], basePointer: string): void => {
    elements.forEach((element, elementIndex) => {
      const locations = canonicalStudioProjectVrmSceneLocations(element, `${basePointer}/${elementIndex}`, () => fail("PROJECT_INVALID", "vrmPaintSceneInvalid"));
      for (const { scene, pointer } of locations) {
        scene.surfacePaint.textures.forEach((
          texture: StudioVrmSurfacePaintTexture,
          textureIndex: number,
        ) => {
          references.push({
            sha256: texture.hash.slice("sha256:".length),
            bindingKey: texture.bindingKey,
            byteSize: texture.byteSize,
            width: texture.width,
            height: texture.height,
            pointer: `${pointer}/surfacePaint/textures/${textureIndex}/hash`,
          });
        });
      }
    });
  };
  parsed.pagesList.forEach((page, pageIndex) => {
    visitElements(page.elements, `/pagesList/${pageIndex}/elements`);
    for (const group of studioVrmArchiveHistoryGroups(page, pageIndex)) visitElements(group.elements, group.pointer);
  });
  if (isRecord(parsed.master) && Array.isArray(parsed.master.elements)) {
    visitElements(parsed.master.elements, "/master/elements");
  }

  const grouped = new Map<string, VrmSurfacePaintArchiveAttachmentPlan>();
  for (const reference of references) {
    const existing = grouped.get(reference.sha256);
    if (
      existing
      && (
        existing.byteSize !== reference.byteSize
        || existing.width !== reference.width
        || existing.height !== reference.height
      )
    ) {
      fail("DOCUMENT_REFERENCE_MISMATCH", "vrmPaintHashIntegrityConflict", { pointer: reference.pointer });
    }
    const documentReference: StudioProjectArchiveDocumentReference = {
      pointer: reference.pointer,
      usage: "raster",
      mode: "sha256-prefixed",
    };
    if (existing) {
      grouped.set(reference.sha256, {
        ...existing,
        documentReferences: [...existing.documentReferences, documentReference],
      });
    } else {
      grouped.set(reference.sha256, {
        sha256: reference.sha256,
        bindingKey: reference.bindingKey,
        byteSize: reference.byteSize,
        width: reference.width,
        height: reference.height,
        documentReferences: [documentReference],
      });
    }
  }
  return [...grouped.values()].sort((left, right) => compareText(left.sha256, right.sha256));
}

export function assertVrmSurfacePaintIntegrityReferencesCovered(
  project: unknown,
  attachmentsByHash: ReadonlyMap<string, Bg3dArchiveAttachmentEvidence>,
): readonly VrmSurfacePaintArchiveAttachmentPlan[] {
  const plan = collectVrmSurfacePaintArchivePlan(project);
  for (const attachment of plan) {
    const evidence = attachmentsByHash.get(attachment.sha256);
    if (!evidence) {
      fail("ATTACHMENT_MISSING", "vrmPaintPngAbsent", { pointer: attachment.documentReferences[0]?.pointer });
    }
    if (evidence.byteSize !== attachment.byteSize) {
      fail("DOCUMENT_REFERENCE_MISMATCH", "vrmPaintSizeDiffersFromScene", { pointer: attachment.documentReferences[0]?.pointer });
    }
    if (evidence.mimeType !== "image/png" || !evidence.kinds.includes("raster")) {
      fail("MIME_MISMATCH", "vrmPaintRequiresPng", { pointer: attachment.documentReferences[0]?.pointer });
    }
    for (const reference of attachment.documentReferences) {
      if (!evidence.documentReferences.some((candidate) =>
        candidate.pointer === reference.pointer
        && candidate.usage === "raster"
        && documentReferenceMode(candidate) === "sha256-prefixed"
      )) {
        fail("ATTACHMENT_MISSING", "vrmPaintHashUnlinked", { pointer: reference.pointer });
      }
    }
  }
  return plan;
}

export async function validateVrmSurfacePaintPng(
  plan: VrmSurfacePaintArchiveAttachmentPlan,
  bytes: Uint8Array,
): Promise<void> {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10] as const;
  if (
    bytes.byteLength !== plan.byteSize
    || bytes.byteLength < 24
    || !signature.every((value, index) => bytes[index] === value)
  ) {
    fail("MIME_SIGNATURE_MISMATCH", "vrmPaintPngSignatureInvalid");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    view.getUint32(8, false) !== 13
    || bytes[12] !== 0x49
    || bytes[13] !== 0x48
    || bytes[14] !== 0x44
    || bytes[15] !== 0x52
    || view.getUint32(16, false) !== plan.width
    || view.getUint32(20, false) !== plan.height
  ) {
    fail("DOCUMENT_REFERENCE_MISMATCH", "vrmPaintSizeDiffersFromIntegrity", { pointer: plan.documentReferences[0]?.pointer });
  }
  try {
    await verifyStudioVrmTexturePaintArtifact({
      schemaVersion: STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_SCHEMA_VERSION,
      kind: STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_KIND,
      bindingKey: plan.bindingKey,
      contentHash: `sha256:${plan.sha256}`,
      mimeType: STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME,
      byteLength: plan.byteSize,
      width: plan.width,
      height: plan.height,
    }, bytes);
  } catch {
    fail("MIME_SIGNATURE_MISMATCH", "vrmPaintPngIntegrityFailed", { pointer: plan.documentReferences[0]?.pointer });
  }
}

export function assertBg3dIntegrityReferencesCovered(
  project: unknown,
  attachmentsByHash: ReadonlyMap<string, Bg3dArchiveAttachmentEvidence>,
  limits: StudioProjectArchiveLimits
): StudioBg3dProjectArchivePlan {
  const plan = collectStudioBg3dProjectArchivePlan(project, { limits });
  for (const attachment of plan.attachments) {
    const evidence = attachmentsByHash.get(attachment.sha256);
    if (!evidence) {
      fail("ATTACHMENT_MISSING", "bg3dGlbAbsent");
    }
    if (evidence.byteSize !== attachment.byteSize) {
      fail("DOCUMENT_REFERENCE_MISMATCH", "bg3dModelSizeMismatch");
    }
    if (
      evidence.mimeType !== STUDIO_BG3D_GLB_MIME
      || !evidence.kinds.includes("glb")
    ) {
      fail("MIME_MISMATCH", "bg3dRequiresGlb");
    }
    for (const reference of attachment.documentReferences) {
      const matched = evidence.documentReferences.some((candidate) =>
        candidate.pointer === reference.pointer
        && candidate.usage === "glb"
        && documentReferenceMode(candidate) === "sha256-prefixed"
      );
      if (!matched) {
        fail("ATTACHMENT_MISSING", "bg3dHashUnlinked", {
          pointer: reference.pointer,
        });
      }
    }
  }
  return plan;
}

export async function validateBg3dArchiveGlb(
  attachment: StudioBg3dProjectArchiveAttachmentPlan,
  bytes: Uint8Array,
  usedBytes: number,
  maximumBytes: number
): Promise<StudioBg3dGlbValidationSuccess> {
  const validationOutcome = await validateStudioBg3dGlbOffMainThread(bytes, {
    declared: {
      byteSize: attachment.byteSize,
      sha256: attachment.sha256,
      mimeType: attachment.mimeType,
    },
    cumulative: { usedBytes, maximumBytes },
    profile: "desktop",
    budgets: attachment.validationBudgets,
    supportedRequiredExtensions: STUDIO_BG3D_CANONICAL_REQUIRED_GLTF_EXTENSIONS,
  }).catch(() => fail("MIME_SIGNATURE_MISMATCH", "bg3dGlbValidationUnavailable"));
  const result = validationOutcome.result;
  if (!result.ok) {
    fail("MIME_SIGNATURE_MISMATCH", "bg3dGlbValidationFailed");
  }
  return result;
}
