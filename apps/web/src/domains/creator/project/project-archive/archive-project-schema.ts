import { canonicalizeProjectValue, canonicalJson, isRecord } from "../archive/studio-project-archive-canonical-json";
import { archiveStudioVrmImageFragment } from "../archive/studio-project-archive-vrm-fragment";
import {
  STUDIO_BG3D_PRIMITIVE_KINDS,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
  migrateStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
} from "../../bg3d/studio-bg3d-scene-document";
import { parseStudioProjectFile, type StudioProjectFile } from "../project-file";
import {
  STUDIO_VRM_SCENE_DOCUMENT_KIND,
  STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES,
  migrateStudioVrmSceneDocument,
  parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
} from "../../vrm/studio-vrm-scene-document";
import {
  STUDIO_SHARED_3D_STAGE_COLLECTION_KIND,
  migrateStudioShared3dStageCollectionDocument,
} from "../../workspace/shared-3d-stage-collection";
import { STUDIO_SHARED_3D_STAGE_DOCUMENT_KIND } from "../../workspace/shared-3d-stage-document";
import {
  STUDIO_PROJECT_ARCHIVE_VERSION,
  fail,
  fatalTextDecoder,
  textEncoder,
  type StudioProjectArchiveDiagnostic,
  type StudioProjectArchiveLimits,
  type StudioProjectArchiveManifest,
} from "./archive-contract";
import { assertDecodedProjectWithinLimits } from "./archive-pointer-manifest";

/**
 * Older Studio builds appended percent-encoded BG3D or VRM poser JSON to a captured PNG. Convert
 * those payloads to separate canonical scene fields before raster extraction. Legacy custom
 * models contain only local IndexedDB keys, so archiving them without an explicit binary resolver
 * would be lossy; those projects fail with an actionable boundary instead.
 */
export function migrateLegacyStudio3dImageFragments(project: Record<string, unknown>): void {
  const primitiveKinds = new Set<string>(STUDIO_BG3D_PRIMITIVE_KINDS);
  const finiteVec3Within = (candidate: unknown, minimum: number, maximum: number): boolean =>
    Array.isArray(candidate)
    && candidate.length === 3
    && candidate.every((component) =>
      typeof component === "number"
      && Number.isFinite(component)
      && component >= minimum
      && component <= maximum
    );
  const primitivePreservesTransform = (candidate: unknown): boolean =>
    isRecord(candidate)
    && typeof candidate.kind === "string"
    && primitiveKinds.has(candidate.kind)
    && finiteVec3Within(candidate.position, -10_000, 10_000)
    && finiteVec3Within(candidate.rotation, -Number.MAX_VALUE, Number.MAX_VALUE)
    && finiteVec3Within(candidate.scale, 0.001, 1_000)
    && typeof candidate.color === "string"
    && /^#[a-f0-9]{6}$/iu.test(candidate.color);
  const visitElements = (value: unknown, basePointer: string): void => {
    if (!Array.isArray(value)) return;
    for (let index = 0; index < value.length; index += 1) {
      const element = value[index];
      if (!isRecord(element) || element.type !== "image" || typeof element.src !== "string") continue;
      const separator = element.src.indexOf("#");
      if (separator < 0) continue;
      const pointer = `${basePointer}/${index}/src`;
      const baseDataUrl = element.src.slice(0, separator);
      const encodedFragment = element.src.slice(separator + 1);
      if (!/^data:image\/(?:png|jpeg|gif|webp);base64,/iu.test(baseDataUrl)) continue;
      if (
        element.bg3dScene !== undefined
        || encodedFragment.length === 0
        || textEncoder.encode(encodedFragment).byteLength
          > Math.max(
            STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES,
            STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES
          ) * 3
      ) {
        fail("PROJECT_INVALID", "legacyBg3dFragmentConvertFailed", { pointer });
      }
      let decodedFragment: string;
      let decoded: unknown;
      try {
        decodedFragment = decodeURIComponent(encodedFragment);
        decoded = JSON.parse(decodedFragment) as unknown;
      } catch {
        fail("PROJECT_INVALID", "legacyBg3dFragmentParseFailed", { pointer });
      }
      if (
        isRecord(decoded)
        && (decoded.tool === "vrm-poser" || (decoded.tool === undefined && decoded.modelId !== undefined))
      ) {
        value[index] = { ...element, ...archiveStudioVrmImageFragment(element.src, element.vrmScene, decoded, pointer) };
        continue;
      }
      if (
        element.vrmScene !== undefined
        || !isRecord(decoded)
        || decoded.tool !== "bg3d"
        || !Array.isArray(decoded.primitives)
      ) {
        fail("PROJECT_INVALID", "legacyImageFragmentUnsupported", { pointer });
      }
      if (Array.isArray(decoded.customModels) && decoded.customModels.length > 0) {
        fail("PROJECT_INVALID", "legacyModelReopenRequired", { pointer });
      }
      if (!decoded.primitives.every(primitivePreservesTransform)) {
        fail("PROJECT_INVALID", "legacyBg3dTransformLossy", { pointer });
      }
      const migrated = migrateStudioBg3dSceneDocument(decodedFragment);
      if (!migrated || migrated.nodes.length !== decoded.primitives.length) {
        fail("PROJECT_INVALID", "legacyBg3dElementLossy", { pointer });
      }
      const canonicalSceneJson = serializeStudioBg3dSceneDocument(migrated);
      if (!canonicalSceneJson) {
        fail("PROJECT_INVALID", "legacyBg3dSceneNotCanonical", {
          pointer,
        });
      }
      value[index] = {
        ...element,
        src: baseDataUrl,
        bg3dScene: JSON.parse(canonicalSceneJson) as unknown,
      };
    }
  };

  const pages = project.pagesList;
  if (Array.isArray(pages)) {
    pages.forEach((page, pageIndex) => {
      if (isRecord(page)) visitElements(page.elements, `/pagesList/${pageIndex}/elements`);
    });
  }
  if (isRecord(project.master)) visitElements(project.master.elements, "/master/elements");
}

/**
 * Projects strict historical VRM scenes and singular Shared Stage v1 values to the current
 * schemas for archive-writer compatibility checks. The projections are deliberately composed in
 * one pass so an archive containing both historical forms remains importable.
 */
function promoteStrictHistoricalProjectSchema(
  project: Record<string, unknown>,
): Record<string, unknown> | null {
  let changed = false;
  let invalid = false;
  const visitElements = (value: unknown): unknown => {
    if (!Array.isArray(value)) return value;
    return value.map((element) => {
      if (
        !isRecord(element)
        || element.type !== "image"
        || !isRecord(element.vrmScene)
        || element.vrmScene.kind !== STUDIO_VRM_SCENE_DOCUMENT_KIND
        || (
          element.vrmScene.version !== 1
          && element.vrmScene.version !== 2
          && element.vrmScene.version !== 3
          && element.vrmScene.version !== 4
        )
      ) return element;
      const migrated = migrateStudioVrmSceneDocument(element.vrmScene);
      const serialized = serializeStudioVrmSceneDocument(migrated);
      const canonical = serialized ? parseStudioVrmSceneDocument(serialized) : null;
      if (!canonical) {
        invalid = true;
        return element;
      }
      changed = true;
      return { ...element, vrmScene: canonical };
    });
  };

  const pages = Array.isArray(project.pagesList)
    ? project.pagesList.map((page) => {
        if (!isRecord(page)) return page;
        const nextPage: Record<string, unknown> = {
          ...page,
          elements: visitElements(page.elements),
        };
        const historicalSharedStage = isRecord(page.shared3dStage)
          && (
            (
              page.shared3dStage.kind === STUDIO_SHARED_3D_STAGE_DOCUMENT_KIND
              && page.shared3dStage.version === 1
            )
            || (
              page.shared3dStage.kind === STUDIO_SHARED_3D_STAGE_COLLECTION_KIND
              && page.shared3dStage.version === 2
            )
          );
        if (historicalSharedStage) {
          const migrated = migrateStudioShared3dStageCollectionDocument(page.shared3dStage);
          if (!migrated) invalid = true;
          else {
            changed = true;
            nextPage.shared3dStage = migrated;
          }
        }
        return nextPage;
      })
    : project.pagesList;
  const master = isRecord(project.master)
    ? { ...project.master, elements: visitElements(project.master.elements) }
    : project.master;
  if (invalid) return null;
  if (!changed) return project;
  const promoted: Record<string, unknown> = { ...project, pagesList: pages };
  if (Object.hasOwn(project, "master")) promoted.master = master;
  return promoted;
}

export function parseCanonicalProject(
  bytes: Uint8Array,
  limits: StudioProjectArchiveLimits,
  diagnostics: StudioProjectArchiveDiagnostic[],
  manifestVersion: StudioProjectArchiveManifest["version"]
): { stored: StudioProjectFile; value: Record<string, unknown> } {
  let text: string;
  let decoded: unknown;
  try {
    text = fatalTextDecoder.decode(bytes);
    decoded = JSON.parse(text);
  } catch {
    fail("PROJECT_INVALID", "projectJsonParseFailed");
  }
  if (!isRecord(decoded)) {
    fail("CANONICAL_JSON_REQUIRED", "projectJsonNotCanonical");
  }
  assertDecodedProjectWithinLimits(decoded, limits);
  if (canonicalJson(decoded) !== text) {
    fail("CANONICAL_JSON_REQUIRED", "projectJsonNotCanonical");
  }
  const sanitized = canonicalizeProjectValue(decoded, "", 0, {
    seen: new WeakSet(),
    diagnostics,
    limits,
    nodes: 0,
  });
  if (!isRecord(sanitized) || canonicalJson(sanitized) !== text) {
    fail("PROJECT_INVALID", "projectJsonForbiddenField");
  }
  let stored: StudioProjectFile;
  try {
    stored = parseStudioProjectFile(sanitized);
  } catch {
    fail("PROJECT_INVALID", "projectJsonSchemaMismatch");
  }
  const writerCanonical = canonicalizeProjectValue(stored, "", 0, {
    seen: new WeakSet(),
    diagnostics,
    limits,
    nodes: 0,
  });
  const historicalProjection = manifestVersion === STUDIO_PROJECT_ARCHIVE_VERSION
    ? promoteStrictHistoricalProjectSchema(sanitized)
    : null;
  const writerMatchesStored = isRecord(writerCanonical)
    && canonicalJson(writerCanonical) === text;
  const writerMatchesHistoricalProjection = isRecord(writerCanonical)
    && historicalProjection !== null
    && canonicalJson(writerCanonical) === canonicalJson(historicalProjection);
  if (
    !isRecord(writerCanonical)
    || (
      manifestVersion === STUDIO_PROJECT_ARCHIVE_VERSION
      && !writerMatchesStored
      && !writerMatchesHistoricalProjection
    )
  ) {
    fail("PROJECT_INVALID", "projectJsonStructureMismatch");
  }
  return { stored, value: sanitized };
}
