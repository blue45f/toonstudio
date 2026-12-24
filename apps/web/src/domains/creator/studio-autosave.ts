import { assertStudioAuthoringDocument } from "@toonstudio/contracts/studio-authoring-reader";
import { assertStudioAutoColorLayerPairElement } from "@toonstudio/contracts/studio-auto-color-layer-pair";
import { assertStudioNormalLightingElement } from "./shading/studio-normal-lighting-document";
import { assertStudioLegacyPigmentArchiveElement } from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { hasStudioBg3dSixPassImageMarker } from "./studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-persistence-markers";
import {
  hydrateStudioAiImageReferenceDocument,
  type StudioAiImageReferenceDocument,
} from "./ai/studio-ai-image-reference-roles";
import {
  normalizeStudioAiProvenanceDocument,
  type StudioAiProvenanceDocument,
} from "./ai/studio-ai-provenance";
import { studioDrawingAssistHasContent } from "./brush/studio-drawing-assist-document";
import { isStudioCanvasWidth } from "@toonstudio/contracts/studio-authoring-geometry";
import { studioPageCanvasWidth } from "./canvas/studio-page-canvas-size";
import {
  parseStudioDrawingPracticeDocument,
  studioDrawingPracticeHasContent,
} from "./drawing/drawing-practice-document";
import { parseStudioLayerComps } from "./layer/studio-layer-comps-document";
import { normalizeStudioPublishPackageSettings } from "./publishing/release-package/settings";
import { normalizeStudioPublishPackSettings } from "./studio-publish-preflight";
import { hasStudioSixPassBundleProjectContent, type StudioProjectFileVersion } from "./studio-project-version";
import { minimumStudioProjectFileVersion, resolveStudioProjectFileVersion } from "./save-first/studio-project-reader-version";
import { hasStudioBg3dSixPassBundleStateEnvelope } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";
import {
  normalizeStudioReferenceBoardDocument,
  studioReferenceBoardHasContent,
  type StudioReferenceBoardDocument,
} from "./studio-reference-board";
import { migrateStudioShared3dStageCollectionDocument } from "./contracts/studio-shared-3d-stage-collection-normalize";
import { joinStudioJsonSegments, stringifyStudioJsonSegments, type StudioJsonSegments } from "./storage/studio-json-segments";

export const LEGACY_STUDIO_AUTOSAVE_KEY = "toonstudio-studio-autosave";
const STUDIO_AUTOSAVE_PREFIX = "toonstudio-studio-autosave:v12";
const TAPER_SPACING_AUTOSAVE_KIND = "studio-taper-spacing-autosave";
const SIX_PASS_AUTOSAVE_KIND = "studio-six-pass-lt-autosave";
const SIX_PASS_BUNDLE_AUTOSAVE_KIND = "studio-six-pass-bundle-autosave";
const LEGACY_PIGMENT_ARCHIVE_AUTOSAVE_KIND = "studio-legacy-pigment-archive-autosave";
const AUTHORING_GEOMETRY_AUTOSAVE_KIND = "studio-authoring-geometry-autosave";
const PRINT_GUIDE_AUTOSAVE_KIND = "studio-print-guide-autosave";

export class StudioAutosaveUnsupportedVersionError extends Error {
  constructor(readonly version: number) {
    super("더 최신 ToonStudio에서 저장한 복구 문서예요. 앱을 업데이트해 주세요.");
    this.name = "StudioAutosaveUnsupportedVersionError";
  }
}

/** wrapper와 lifecycle journal 후보까지 검사해 미지원 원본의 재직렬화를 막는다. */
function futureAutosaveVersion(raw: string | null): number | null {
  if (!raw) return null;
  try {
    return futureAutosaveVersionIn(JSON.parse(raw));
  } catch { return null; }
}

function isDurableAutosaveEnvelope(record: Record<string, unknown>): boolean {
  return record.kind === "toonspectrum:studio-autosave-sqlite" || record.kind === "toonspectrum:studio-autosave-opfs-checkpoint";
}

function futureAutosaveVersionIn(root: unknown): number | null {
  try {
    const pending: unknown[] = [root];
    while (pending.length > 0) {
      const value = pending.pop();
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const record = value as Record<string, unknown>;
      if (Array.isArray(record.pagesList) && record.pagesList.some((page) => page !== null && typeof page === "object"
        && ((Object.hasOwn(page, "bg3dLtBundles") && !hasStudioBg3dSixPassBundleStateEnvelope(Reflect.get(page, "bg3dLtBundles")))
          || (Array.isArray(Reflect.get(page, "elements")) && (Reflect.get(page, "elements") as unknown[]).some(hasStudioBg3dSixPassImageMarker)
            && !hasStudioSixPassBundleProjectContent([page], null))))) return 5;
      const durableEnvelope = isDurableAutosaveEnvelope(record);
      const maximum = record.kind === "toonstudio-lifecycle-recovery-journal" || durableEnvelope ? 1
        : record.kind === SIX_PASS_AUTOSAVE_KIND ? 4 : record.kind === TAPER_SPACING_AUTOSAVE_KIND ? 3
          : record.kind === SIX_PASS_BUNDLE_AUTOSAVE_KIND ? 5 : record.kind === LEGACY_PIGMENT_ARCHIVE_AUTOSAVE_KIND ? 6 : record.kind === AUTHORING_GEOMETRY_AUTOSAVE_KIND ? 7 : 8;
      if (typeof record.version === "number" && Number.isSafeInteger(record.version) && record.version > maximum) return record.version;
      if ((record.kind === SIX_PASS_AUTOSAVE_KIND || record.kind === TAPER_SPACING_AUTOSAVE_KIND || record.kind === SIX_PASS_BUNDLE_AUTOSAVE_KIND || record.kind === LEGACY_PIGMENT_ARCHIVE_AUTOSAVE_KIND || record.kind === AUTHORING_GEOMETRY_AUTOSAVE_KIND || record.kind === PRINT_GUIDE_AUTOSAVE_KIND)
        && record.payload && typeof record.payload === "object" && "version" in record.payload
        && typeof record.payload.version === "number" && record.payload.version > maximum) return record.payload.version;
      if (record.payload && typeof record.payload === "object") pending.push(record.payload);
      if (durableEnvelope && typeof record.payload === "string") { try { pending.push(JSON.parse(record.payload)); } catch { /* 손상 판정은 기존 envelope parser가 담당한다. */ } }
      if (record.kind === "toonstudio-lifecycle-recovery-journal" && Array.isArray(record.candidates)) { for (const candidate of record.candidates) pending.push(candidate); }
    }
    return null;
  } catch { return null; }
}

export function assertStudioAutosaveReaderSupported(raw: string | null): void {
  const version = futureAutosaveVersion(raw);
  if (version !== null) throw new StudioAutosaveUnsupportedVersionError(version);
}

/**
 * 저장소 봉투와 그 안에 글로 담긴 원고를 한 번씩만 해석한다. 더 최신 앱이 쓴 것이면 `assertStudioAutosaveReaderSupported` 처럼
 * 거절하고, 봉투가 JSON 이 아니면 해석 오류를 그대로 던진다. 원고를 읽을 수 없으면 `document` 는 null 이다.
 */
export function parseStudioAutosaveEnvelope(raw: string): { readonly value: unknown; readonly document: unknown } {
  const value: unknown = JSON.parse(raw);
  const record = typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  let document: unknown = null;
  if (record && isDurableAutosaveEnvelope(record) && typeof record.payload === "string") {
    try { document = JSON.parse(record.payload); } catch { /* 손상 판정은 각 저장소의 봉투 검사가 담당한다. */ }
  }
  const version = futureAutosaveVersionIn(typeof document === "object" && document !== null ? { ...record, payload: document } : value);
  if (version !== null) throw new StudioAutosaveUnsupportedVersionError(version);
  return { value, document };
}

export interface StudioAutosaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Why an autosave bypassed the normal debounced loop and entered durable storage immediately.
 * The marker is private recovery metadata; it is never projected into a creator document.
 */
export type StudioPendingStrokeDurabilityReason =
  | "pointerup"
  | "route-change"
  | "pagehide"
  | "visibility-hidden"
  | "unmount";

export type StudioPendingStrokeDurabilityMarker = {
  kind: "pending-strokes";
  reason: StudioPendingStrokeDurabilityReason;
  pageId: string;
  strokeIds: string[];
  savedAt: string;
};

/**
 * Receipt for a synchronous lifecycle snapshot. Unlike the pending-stroke receipt above, this
 * marker also covers already-committed React state that has not reached the 1.5s autosave yet.
 */
export type StudioLifecycleDurabilityMarker = {
  kind: "lifecycle-snapshot";
  reason: StudioPendingStrokeDurabilityReason;
  savedAt: string;
  pendingStrokePageId?: string;
  pendingStrokeIds?: string[];
};

export type StudioAutosavePayload = {
  version: StudioProjectFileVersion;
  savedAt: string;
  pagesList: Array<{
    id?: unknown;
    elements?: unknown[];
    canvasW?: unknown;
    canvasH?: unknown;
    drawingAssist?: unknown;
    drawingPractice?: unknown;
    layerComps?: unknown;
    shared3dStage?: unknown;
    bg3dLtBundles?: unknown;
  }>;
  master?: { elements?: unknown[] } | unknown;
  characterBible?: unknown;
  /** Private story planning/review state. Never projected into public creator documents. */
  writerRoom?: unknown;
  comments?: unknown;
  releaseSchedule?: unknown;
  publicationAnalytics?: unknown;
  /** Project-owned reference composition. Image bytes are content-addressed outside this JSON. */
  referenceBoard?: StudioReferenceBoardDocument;
  /** Private, document-scoped AI operation history. Prompt text is redacted during hydration. */
  aiProvenance?: StudioAiProvenanceDocument;
  /** Metadata-only project references; image bytes remain in the asset CAS. */
  aiImageReferences?: StudioAiImageReferenceDocument;
  title?: string;
  description?: string;
  tagsText?: string;
  /** New-work relationship intent. `null` explicitly means this project is not linked. */
  linkedTitleId?: string | null;
  linkedSeriesId?: string | null;
  linkedChallengeId?: string | null;
  webtoonTheme?: unknown;
  panelGutter?: unknown;
  currentPageId?: string;
  publishPack?: unknown;
  /** Shared-work optimistic-concurrency source. Both fields are required for safe shared restore. */
  sourceWorkId?: string;
  sourceRevision?: number;
  /** Immediate recovery receipt for strokes that had not reached React state before navigation. */
  pendingStrokeDurability?: StudioPendingStrokeDurabilityMarker;
  /** Immediate route/page lifecycle receipt, including stable edits inside the debounce window. */
  lifecycleDurability?: StudioLifecycleDurabilityMarker;
};

const STUDIO_PENDING_STROKE_DURABILITY_REASONS = new Set<StudioPendingStrokeDurabilityReason>([
  "pointerup",
  "route-change",
  "pagehide",
  "visibility-hidden",
  "unmount",
]);

function normalizeStudioPendingStrokeDurabilityMarker(
  value: unknown
): StudioPendingStrokeDurabilityMarker | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.kind !== "pending-strokes") return undefined;
  if (
    typeof record.reason !== "string"
    || !STUDIO_PENDING_STROKE_DURABILITY_REASONS.has(
      record.reason as StudioPendingStrokeDurabilityReason
    )
  ) {
    return undefined;
  }
  if (typeof record.pageId !== "string" || record.pageId.trim().length === 0) return undefined;
  if (typeof record.savedAt !== "string" || record.savedAt.trim().length === 0) return undefined;
  if (!Array.isArray(record.strokeIds)) return undefined;
  const strokeIds = [
    ...new Set(
      record.strokeIds.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    ),
  ];
  if (strokeIds.length === 0) return undefined;
  return {
    kind: "pending-strokes",
    reason: record.reason as StudioPendingStrokeDurabilityReason,
    pageId: record.pageId,
    strokeIds,
    savedAt: record.savedAt,
  };
}

function normalizeStudioLifecycleDurabilityMarker(
  value: unknown
): StudioLifecycleDurabilityMarker | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.kind !== "lifecycle-snapshot") return undefined;
  if (
    typeof record.reason !== "string"
    || !STUDIO_PENDING_STROKE_DURABILITY_REASONS.has(
      record.reason as StudioPendingStrokeDurabilityReason
    )
  ) {
    return undefined;
  }
  if (typeof record.savedAt !== "string" || record.savedAt.trim().length === 0) return undefined;

  const hasPendingPage = Object.hasOwn(record, "pendingStrokePageId");
  const hasPendingIds = Object.hasOwn(record, "pendingStrokeIds");
  if (hasPendingPage !== hasPendingIds) return undefined;
  if (!hasPendingPage) {
    return {
      kind: "lifecycle-snapshot",
      reason: record.reason as StudioPendingStrokeDurabilityReason,
      savedAt: record.savedAt,
    };
  }
  if (
    typeof record.pendingStrokePageId !== "string"
    || record.pendingStrokePageId.trim().length === 0
    || !Array.isArray(record.pendingStrokeIds)
  ) {
    return undefined;
  }
  const pendingStrokeIds = [
    ...new Set(
      record.pendingStrokeIds.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    ),
  ];
  if (pendingStrokeIds.length === 0) return undefined;
  return {
    kind: "lifecycle-snapshot",
    reason: record.reason as StudioPendingStrokeDurabilityReason,
    savedAt: record.savedAt,
    pendingStrokePageId: record.pendingStrokePageId,
    pendingStrokeIds,
  };
}

export type StudioSharedAutosaveCompatibility =
  | { compatible: true; reason: "match" }
  | {
      compatible: false;
      reason: "legacy-unversioned" | "work-mismatch" | "revision-mismatch";
    };

export function studioSharedAutosaveCompatibility(
  payload: StudioAutosavePayload,
  current: { workId: string; revision: number }
): StudioSharedAutosaveCompatibility {
  if (payload.sourceWorkId === undefined || payload.sourceRevision === undefined) {
    return { compatible: false, reason: "legacy-unversioned" };
  }
  if (payload.sourceWorkId !== current.workId) {
    return { compatible: false, reason: "work-mismatch" };
  }
  if (payload.sourceRevision !== current.revision) {
    return { compatible: false, reason: "revision-mismatch" };
  }
  return { compatible: true, reason: "match" };
}

export function studioAutosaveKey(input: {
  userId?: string | null;
  workId?: string | null;
  remixId?: string | null;
}): string {
  const owner = encodeURIComponent(input.userId?.trim() || "guest");
  const documentId = input.workId
    ? `work:${encodeURIComponent(input.workId)}`
    : input.remixId
      ? `remix:${encodeURIComponent(input.remixId)}`
      : "new";
  return `${STUDIO_AUTOSAVE_PREFIX}:${owner}:${documentId}`;
}

export function parseStudioAutosave(raw: string | null): StudioAutosavePayload | null {
  if (!raw) return null;
  try {
    return readStudioAutosaveDocument(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** 이미 JSON 으로 읽은 복구 문서를 현재 형식으로 맞춘다. 되살릴 수 없는 문서면 null 이다. */
export function readStudioAutosaveDocument(value: unknown): StudioAutosavePayload | null {
  try {
    if (!value || typeof value !== "object") return null;
    let record = value as Record<string, unknown>;
    if (record.kind === TAPER_SPACING_AUTOSAVE_KIND || record.kind === SIX_PASS_AUTOSAVE_KIND || record.kind === SIX_PASS_BUNDLE_AUTOSAVE_KIND || record.kind === LEGACY_PIGMENT_ARCHIVE_AUTOSAVE_KIND || record.kind === AUTHORING_GEOMETRY_AUTOSAVE_KIND || record.kind === PRINT_GUIDE_AUTOSAVE_KIND) {
      const requiredVersion = record.kind === PRINT_GUIDE_AUTOSAVE_KIND ? 8 : record.kind === AUTHORING_GEOMETRY_AUTOSAVE_KIND ? 7 : record.kind === LEGACY_PIGMENT_ARCHIVE_AUTOSAVE_KIND ? 6 : record.kind === SIX_PASS_BUNDLE_AUTOSAVE_KIND ? 5 : record.kind === SIX_PASS_AUTOSAVE_KIND ? 4 : 3;
      const payload = record.payload;
      if (record.version !== requiredVersion || !payload || typeof payload !== "object" || Array.isArray(payload)) return null;
      record = payload as Record<string, unknown>;
      if (record.version !== requiredVersion) return null;
    }
    if (typeof record.version === "number" && record.version > 8) return null;
    if (!Array.isArray(record.pagesList) || record.pagesList.length === 0) return null;
    assertStudioAuthoringDocument(record);
    assertLegacyPigmentArchiveArrays(record.pagesList, record.master);
    const pagesList = normalizeStudioAutosavePages(record.pagesList) as StudioAutosavePayload["pagesList"];
    return {
      version: resolveStudioProjectFileVersion(pagesList, record.master, record.version),
      savedAt: typeof record.savedAt === "string" ? record.savedAt : new Date(0).toISOString(),
      pagesList,
      master: record.master,
      characterBible: record.characterBible,
      writerRoom: record.writerRoom,
      comments: record.comments,
      releaseSchedule: record.releaseSchedule,
      publicationAnalytics: record.publicationAnalytics,
      referenceBoard: Object.hasOwn(record, "referenceBoard")
        ? normalizeStudioReferenceBoardDocument(record.referenceBoard)
        : undefined,
      aiProvenance: Object.hasOwn(record, "aiProvenance")
        ? normalizeStudioAiProvenanceDocument(record.aiProvenance)
        : undefined,
      aiImageReferences: Object.hasOwn(record, "aiImageReferences")
        ? hydrateStudioAiImageReferenceDocument(record.aiImageReferences)
        : undefined,
      title: typeof record.title === "string" ? record.title : undefined,
      description: typeof record.description === "string" ? record.description : undefined,
      tagsText: typeof record.tagsText === "string" ? record.tagsText : undefined,
      linkedTitleId:
        record.linkedTitleId === null
          ? null
          : typeof record.linkedTitleId === "string" && record.linkedTitleId.trim().length > 0
            ? record.linkedTitleId
            : undefined,
      linkedSeriesId:
        record.linkedSeriesId === null
          ? null
          : typeof record.linkedSeriesId === "string" && record.linkedSeriesId.trim().length > 0
            ? record.linkedSeriesId
            : undefined,
      linkedChallengeId:
        record.linkedChallengeId === null
          ? null
          : typeof record.linkedChallengeId === "string" && record.linkedChallengeId.trim().length > 0
            ? record.linkedChallengeId
            : undefined,
      webtoonTheme: record.webtoonTheme,
      panelGutter: record.panelGutter,
      currentPageId: typeof record.currentPageId === "string" ? record.currentPageId : undefined,
      publishPack: record.publishPack,
      sourceWorkId:
        typeof record.sourceWorkId === "string" && record.sourceWorkId.trim().length > 0
          ? record.sourceWorkId
          : undefined,
      sourceRevision:
        typeof record.sourceRevision === "number" &&
        Number.isSafeInteger(record.sourceRevision) &&
        record.sourceRevision >= 1
          ? record.sourceRevision
          : undefined,
      pendingStrokeDurability: normalizeStudioPendingStrokeDurabilityMarker(
        record.pendingStrokeDurability
      ),
      lifecycleDurability: normalizeStudioLifecycleDurabilityMarker(
        record.lifecycleDurability
      ),
    };
  } catch {
    return null;
  }
}

/**
 * Serializes a private autosave while enforcing the same privacy boundary as hydration. Even if
 * a caller passes an explicitly raw-retaining provenance document, browser storage receives only
 * its canonical hash-only representation.
 */
function normalizeStudioAutosavePages(pages: readonly unknown[]): unknown[] {
  return pages.map((page) => {
    if (!page || typeof page !== "object" || Array.isArray(page)) return page;
    const pageRecord = page as Record<string, unknown>;
    if (Object.hasOwn(pageRecord, "canvasW") && !isStudioCanvasWidth(pageRecord.canvasW)) throw new Error("복구 문서의 대지 폭이 올바르지 않아요.");
    if ((pageRecord.bg3dLtBundles !== undefined && !hasStudioBg3dSixPassBundleStateEnvelope(pageRecord.bg3dLtBundles))
      || (Array.isArray(pageRecord.elements) && pageRecord.elements.some(hasStudioBg3dSixPassImageMarker)
        && !hasStudioSixPassBundleProjectContent([pageRecord], null))) throw new Error("6패스 묶음 복구 형식이 올바르지 않아요.");
    const {
      drawingPractice: rawDrawingPractice,
      shared3dStage: rawSharedStage,
      ...rest
    } = pageRecord;
    const drawingPractice = Object.hasOwn(pageRecord, "drawingPractice")
      ? parseStudioDrawingPracticeDocument(rawDrawingPractice)
      : undefined;
    const shared3dStage = Object.hasOwn(pageRecord, "shared3dStage")
      ? migrateStudioShared3dStageCollectionDocument(rawSharedStage)
      : undefined;
    return {
      ...rest,
      ...(drawingPractice ? { drawingPractice } : {}),
      ...(shared3dStage ? { shared3dStage } : {}),
    };
  });
}

function assertLegacyPigmentArchiveArrays(pages: readonly unknown[], master: unknown): void {
  for (const value of [...pages, master]) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const elements: unknown = Reflect.get(value, "elements");
    if (Array.isArray(elements)) elements.forEach((element) => { assertStudioLegacyPigmentArchiveElement(element); assertStudioNormalLightingElement(element); assertStudioAutoColorLayerPairElement(element); });
  }
}

function normalizedStudioAutosavePayload(payload: StudioAutosavePayload) {
  assertStudioAuthoringDocument(payload);
  assertLegacyPigmentArchiveArrays(payload.pagesList, payload.master);
  const pagesList = normalizeStudioAutosavePages(payload.pagesList);
  return {
    ...payload,
    version: resolveStudioProjectFileVersion(pagesList, payload.master, payload.version),
    pagesList,
    ...(payload.referenceBoard === undefined
      ? {}
      : { referenceBoard: normalizeStudioReferenceBoardDocument(payload.referenceBoard) }),
    ...(payload.aiProvenance === undefined
      ? {}
      : { aiProvenance: normalizeStudioAiProvenanceDocument(payload.aiProvenance) }),
    ...(payload.aiImageReferences === undefined
      ? {}
      : { aiImageReferences: hydrateStudioAiImageReferenceDocument(payload.aiImageReferences) }),
  };
}

export function serializeStudioAutosave(payload: StudioAutosavePayload): string {
  return joinStudioJsonSegments(serializeStudioAutosaveSegments(payload));
}

/** 저장소가 바이트나 봉투로 바로 옮겨 담도록 조각으로 낸다. 이은 글은 `serializeStudioAutosave` 와 같다. */
export function serializeStudioAutosaveSegments(payload: StudioAutosavePayload): StudioJsonSegments {
  const safePayload = normalizedStudioAutosavePayload(payload);
  // Historical recovery readers ignore a top-level version, but require pagesList. Keep new
  // brush snapshots behind an envelope they cannot silently interpret as an old drawing.
  return stringifyStudioJsonSegments(safePayload.version === 8
    ? { kind: PRINT_GUIDE_AUTOSAVE_KIND, version: 8, payload: safePayload }
    : safePayload.version === 7
    ? { kind: AUTHORING_GEOMETRY_AUTOSAVE_KIND, version: 7, payload: safePayload }
    : safePayload.version === 6
    ? { kind: LEGACY_PIGMENT_ARCHIVE_AUTOSAVE_KIND, version: 6, payload: safePayload }
    : safePayload.version === 5
    ? { kind: SIX_PASS_BUNDLE_AUTOSAVE_KIND, version: 5, payload: safePayload }
    : safePayload.version === 4
    ? { kind: SIX_PASS_AUTOSAVE_KIND, version: 4, payload: safePayload }
    : safePayload.version === 3
    ? { kind: TAPER_SPACING_AUTOSAVE_KIND, version: 3, payload: safePayload }
    : safePayload);
}

/** Downloaded recovery files use the public project reader, which enforces its V3 file version. */
export function serializeStudioAutosaveBackup(payload: StudioAutosavePayload): string {
  return JSON.stringify(normalizedStudioAutosavePayload(payload));
}

function studioWriterRoomHasContent(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.suggestions) && record.suggestions.length > 0) return true;
  const completion = record.completion;
  if (
    completion &&
    typeof completion === "object" &&
    !Array.isArray(completion) &&
    Object.values(completion).some((item) => item === true)
  ) return true;
  const stages = record.stages;
  if (!stages || typeof stages !== "object" || Array.isArray(stages)) return false;
  for (const stage of Object.values(stages)) {
    if (!stage || typeof stage !== "object" || Array.isArray(stage)) continue;
    const stageRecord = stage as Record<string, unknown>;
    if (["text", "title", "summary"].some(
      (key) => typeof stageRecord[key] === "string" && stageRecord[key].trim().length > 0
    )) return true;
    if (["items", "dialogue", "sfx"].some(
      (key) => Array.isArray(stageRecord[key]) && stageRecord[key].length > 0
    )) return true;
  }
  return false;
}

/**
 * Mirrors the editor snapshot's recovery-worthiness policy for publish-only work. Older payloads
 * can omit every field, while malformed/future nested settings must never make recovery discovery
 * throw and hide otherwise valid candidates.
 */
function studioAutosavePublishPackHasContent(value: unknown): boolean {
  const publishPack = normalizeStudioPublishPackSettings(value);
  const record = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const packageCredits = typeof record.packageCredits === "string"
    ? record.packageCredits.trim()
    : "";

  let packageSettings;
  try {
    packageSettings = normalizeStudioPublishPackageSettings(
      record.packageSettings ?? {
        destination: record.profile,
        aiUsage: record.aiUsage,
        aiDisclosure: record.disclosure,
      }
    );
  } catch {
    // The raw value remains available for backup/export, but unsupported future settings do not
    // become a false-positive recovery candidate in an older client.
    return (
      publishPack.profile !== "generic"
      || publishPack.aiUsage !== "none"
      || publishPack.disclosure.trim() !== ""
      || packageCredits !== ""
    );
  }

  return (
    publishPack.profile !== "generic"
    || publishPack.aiUsage !== "none"
    || publishPack.disclosure.trim() !== ""
    || packageCredits !== ""
    || packageSettings.includeReviewPdf
    || !packageSettings.includeCredits
    || packageSettings.requestedThumbnailSlots.join(",") !== "episode"
  );
}

export function studioAutosaveHasContent(payload: StudioAutosavePayload): boolean {
  return (
    minimumStudioProjectFileVersion(payload.pagesList, payload.master) >= 5 ||
    // A lifecycle receipt is an explicit dirty snapshot. It can intentionally represent deleting
    // the final element or changing page/background metadata that older content heuristics omit.
    payload.lifecycleDurability !== undefined ||
    payload.pagesList.some((page) => (parseStudioLayerComps(page?.layerComps)?.length ?? 0) > 0) ||
    payload.pagesList.some((page) => Array.isArray(page?.elements) && page.elements.length > 0) ||
    payload.pagesList.some((page) => studioDrawingAssistHasContent(page?.drawingAssist, {
      canvasWidth: studioPageCanvasWidth(page),
      canvasHeight: typeof page?.canvasH === "number" && Number.isFinite(page.canvasH)
        ? page.canvasH
        : 1_080,
    })) ||
    payload.pagesList.some((page) => studioDrawingPracticeHasContent(page?.drawingPractice)) ||
    (typeof payload.master === "object" &&
      payload.master !== null &&
      Array.isArray((payload.master as { elements?: unknown[] }).elements) &&
      ((payload.master as { elements: unknown[] }).elements.length > 0)) ||
    (typeof payload.characterBible === "object" &&
      payload.characterBible !== null &&
      Array.isArray((payload.characterBible as { characters?: unknown[] }).characters) &&
      ((payload.characterBible as { characters: unknown[] }).characters.length > 0)) ||
    studioWriterRoomHasContent(payload.writerRoom) ||
    (typeof payload.comments === "object" &&
      payload.comments !== null &&
      Array.isArray((payload.comments as { threads?: unknown[] }).threads) &&
      ((payload.comments as { threads: unknown[] }).threads.length > 0)) ||
    (typeof payload.releaseSchedule === "object" &&
      payload.releaseSchedule !== null &&
      Array.isArray((payload.releaseSchedule as { items?: unknown[] }).items) &&
      ((payload.releaseSchedule as { items: unknown[] }).items.length > 0)) ||
    (typeof payload.publicationAnalytics === "object" &&
      payload.publicationAnalytics !== null &&
      Array.isArray((payload.publicationAnalytics as { records?: unknown[] }).records) &&
      ((payload.publicationAnalytics as { records: unknown[] }).records.length > 0)) ||
    studioReferenceBoardHasContent(payload.referenceBoard) ||
    (payload.aiProvenance?.operations.length ?? 0) > 0 ||
    (payload.aiImageReferences?.references.length ?? 0) > 0 ||
    studioAutosavePublishPackHasContent(payload.publishPack) ||
    (payload.title ?? "").trim().length > 0 ||
    (payload.description ?? "").trim().length > 0 ||
    (payload.tagsText ?? "").trim().length > 0
  );
}

/** A second deterministic slot protects an unresolved primary recovery from lifecycle writes. */
export function studioLifecycleAutosaveSidecarKey(primaryKey: string): string {
  return `${primaryKey}:lifecycle`;
}

export type StudioLifecycleAutosaveWriteResult = {
  key: string;
  disposition: "primary" | "preserved-primary-sidecar";
};

const STUDIO_LIFECYCLE_AUTOSAVE_JOURNAL_KIND = "toonstudio-lifecycle-recovery-journal";

function parseStudioLifecycleAutosaveJournal(raw: string | null): StudioAutosavePayload[] {
  if (!raw) return [];
  const direct = parseStudioAutosave(raw);
  if (direct && studioAutosaveHasContent(direct)) return [direct];
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const record = value as Record<string, unknown>;
    if (
      record.kind !== STUDIO_LIFECYCLE_AUTOSAVE_JOURNAL_KIND
      || record.version !== 1
      || !Array.isArray(record.candidates)
    ) {
      return [];
    }
    return record.candidates.flatMap((candidate) => {
      const parsed = parseStudioAutosave(JSON.stringify(candidate));
      return parsed && studioAutosaveHasContent(parsed) ? [parsed] : [];
    });
  } catch {
    return [];
  }
}

function serializeStudioLifecycleAutosaveJournal(
  candidates: readonly StudioAutosavePayload[]
): string {
  return JSON.stringify({
    kind: STUDIO_LIFECYCLE_AUTOSAVE_JOURNAL_KIND,
    version: 1,
    candidates: candidates.map((candidate) => JSON.parse(serializeStudioAutosave(candidate))),
  });
}

/**
 * Writes a lifecycle recovery without ever replacing an unresolved primary recovery. The sidecar
 * is an append-only journal read by `readStudioAutosave`, so startup can select the newest candidate
 * while every older candidate remains available until the artist explicitly resolves recovery.
 */
export function writeStudioLifecycleAutosave(
  storage: StudioAutosaveStorage,
  primaryKey: string,
  payload: StudioAutosavePayload,
  options: { preservePrimary: boolean }
): StudioLifecycleAutosaveWriteResult {
  const sidecarRaw = storage.getItem(studioLifecycleAutosaveSidecarKey(primaryKey));
  assertStudioAutosaveReaderSupported(sidecarRaw);
  const primaryRaw = storage.getItem(primaryKey);
  const primary = parseStudioAutosave(primaryRaw);
  const preservePrimary =
    futureAutosaveVersion(primaryRaw) !== null || (options.preservePrimary && primary !== null && studioAutosaveHasContent(primary));
  const key = preservePrimary ? studioLifecycleAutosaveSidecarKey(primaryKey) : primaryKey;
  if (preservePrimary) {
    const journal = parseStudioLifecycleAutosaveJournal(sidecarRaw);
    // The journal is append-only until explicit restore/clear. Thus a recovery that was itself
    // selected from the sidecar can never be overwritten by edits from a later unresolved visit.
    storage.setItem(key, serializeStudioLifecycleAutosaveJournal([...journal, payload]));
  } else {
    storage.setItem(key, serializeStudioAutosave(payload));
  }
  if (!preservePrimary) storage.removeItem(studioLifecycleAutosaveSidecarKey(primaryKey));
  return {
    key,
    disposition: preservePrimary ? "preserved-primary-sidecar" : "primary",
  };
}

function autosaveTimestamp(payload: StudioAutosavePayload): number {
  const parsed = Date.parse(payload.savedAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function readStudioAutosave(
  storage: Pick<StudioAutosaveStorage, "getItem">,
  key: string,
  allowLegacy = false
): { key: string; payload: StudioAutosavePayload } | null {
  const raw = storage.getItem(key);
  assertStudioAutosaveReaderSupported(raw);
  const current = parseStudioAutosave(raw);
  const sidecarKey = studioLifecycleAutosaveSidecarKey(key);
  const sidecarRaw = storage.getItem(sidecarKey);
  assertStudioAutosaveReaderSupported(sidecarRaw);
  const sidecarCandidates = parseStudioLifecycleAutosaveJournal(sidecarRaw);
  const sidecar = sidecarCandidates.reduce<StudioAutosavePayload | null>(
    (latest, candidate) =>
      latest === null || autosaveTimestamp(candidate) >= autosaveTimestamp(latest)
        ? candidate
        : latest,
    null
  );
  const currentCandidate = current && studioAutosaveHasContent(current)
    ? { key, payload: current }
    : null;
  const sidecarCandidate = sidecar && studioAutosaveHasContent(sidecar)
    ? { key: sidecarKey, payload: sidecar }
    : null;
  if (currentCandidate && sidecarCandidate) {
    return autosaveTimestamp(sidecarCandidate.payload) >= autosaveTimestamp(currentCandidate.payload)
      ? sidecarCandidate
      : currentCandidate;
  }
  if (currentCandidate) return currentCandidate;
  if (sidecarCandidate) return sidecarCandidate;
  if (!allowLegacy) return null;
  const legacyRaw = storage.getItem(LEGACY_STUDIO_AUTOSAVE_KEY);
  assertStudioAutosaveReaderSupported(legacyRaw);
  const legacy = parseStudioAutosave(legacyRaw);
  return legacy && studioAutosaveHasContent(legacy)
    ? { key: LEGACY_STUDIO_AUTOSAVE_KEY, payload: legacy }
    : null;
}
