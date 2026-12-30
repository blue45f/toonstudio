import {
  resolveExactStudioShared3dCharacterIdentity,
} from "../runtime-leaves/studio-shared-3d-character-identity";
import { normalizedId } from "./studio-bg3d-scene-document-primitives";
import { STUDIO_BG3D_GLB_MIME } from "./studio-bg3d-scene-document-constants";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import {
  parseStudioShared3dCharacterStageTransform,
} from "../workspace/shared-3d-scene-runtime";
import type {
  StudioShared3dCharacterStageTransform,
} from "../workspace/shared-3d-scene-bridge";
import {
  STUDIO_SHARED_3D_STAGE_DOCUMENT_KIND,
  STUDIO_SHARED_3D_STAGE_DOCUMENT_VERSION,
  hashStudioShared3dStageBackground,
  parseStudioShared3dStageDocument,
  type StudioShared3dStageCapturePolicy,
  type StudioShared3dStageCharacterLink,
  type StudioShared3dStageDccSource,
  type StudioShared3dStageDocument,
  type StudioShared3dStageElementSource,
} from "../workspace/shared-3d-stage-document";

export const STUDIO_SHARED_3D_STAGE_COLLECTION_KIND =
  "toonstudio.studio-shared-3d-stage-collection" as const;
export const STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION = 3 as const;
export const STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION = 4 as const;
const STUDIO_SHARED_3D_STAGE_COLLECTION_LEGACY_VERSION = 2 as const;
/** v4 page size, retained under the historical export name for source compatibility. */
export const STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE = 64;
export const STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_STAGES =
  STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE;
export const STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_BYTES = 1024 * 1024;

const STUDIO_SHARED_3D_STAGE_ENTRY_MAX_BYTES = 12 * 1024;
const STUDIO_SHARED_3D_STAGE_RECEIPT_PAGE_SIZE = 256;
const STUDIO_SHARED_3D_STAGE_MAX_PAGE_COUNT = 1_024;
const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/u;
const MODEL_RUNTIME_KEY_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}:sha256:[a-f0-9]{64}$/u;
const FORBIDDEN_IDS = new Set(["__proto__", "constructor", "prototype"]);
const TEXT_ENCODER = new TextEncoder();

/** 이 장면에서만 손에 쥔 원화 소품. 파일과 이용 조건은 배경의 기존 모델 첨부가 소유한다. */
export interface StudioShared3dHeldArtwork {
  readonly propNodeId: string;
  readonly hash: `sha256:${string}`;
  readonly side: "left" | "right";
}

export interface StudioShared3dStageCharacterInstanceLink extends
Omit<StudioShared3dStageCharacterLink, "hiddenByStage"> {
  /** Absolute root placement for this background only; pose/wardrobe/model stay source-owned. */
  readonly placement?: StudioShared3dCharacterStageTransform;
  readonly heldArtwork?: StudioShared3dHeldArtwork;
}

export interface StudioShared3dStageEntry {
  /** Stable page-local identity. v1 migration deterministically uses the LT bundle id. */
  readonly id: string;
  readonly capturePolicy: StudioShared3dStageCapturePolicy;
  readonly background: StudioShared3dStageDocument["background"];
  readonly characters: readonly StudioShared3dStageCharacterInstanceLink[];
  readonly dccSource?: StudioShared3dStageDccSource;
}

export interface StudioShared3dStageVisibilityReceipt {
  readonly elementId: string;
  /** Exact model authority hidden by Studio; a replacement model is never unhidden on its behalf. */
  readonly modelRuntimeKey: string;
}

export interface StudioShared3dStageCollectionDocumentV3 {
  readonly kind: typeof STUDIO_SHARED_3D_STAGE_COLLECTION_KIND;
  readonly version: typeof STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION;
  readonly authority: "page-shared-3d-stage-collection";
  readonly stages: readonly StudioShared3dStageEntry[];
  readonly visibilityReceipts: readonly StudioShared3dStageVisibilityReceipt[];
}

export interface StudioShared3dStagePage {
  readonly id: string;
  readonly items: readonly StudioShared3dStageEntry[];
}

export interface StudioShared3dStageVisibilityReceiptPage {
  readonly id: string;
  readonly items: readonly StudioShared3dStageVisibilityReceipt[];
}

export interface StudioShared3dStageCollectionDocumentV4 {
  readonly kind: typeof STUDIO_SHARED_3D_STAGE_COLLECTION_KIND;
  readonly version: typeof STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION;
  readonly authority: "page-shared-3d-stage-collection";
  readonly stagePages: readonly StudioShared3dStagePage[];
  readonly visibilityReceiptPages: readonly StudioShared3dStageVisibilityReceiptPage[];
  /** Frozen non-enumerable runtime view; persisted authority remains `stagePages`. */
  readonly stages: readonly StudioShared3dStageEntry[];
  /** Frozen non-enumerable runtime view; persisted authority remains `visibilityReceiptPages`. */
  readonly visibilityReceipts: readonly StudioShared3dStageVisibilityReceipt[];
}

export type StudioShared3dStageCollectionDocument =
  | StudioShared3dStageCollectionDocumentV3
  | StudioShared3dStageCollectionDocumentV4;

/** Historical singular v1 and plural v2 remain readable; mutations write v3 or paged v4 by size. */
export type StudioShared3dStagePersistedState =
  | StudioShared3dStageDocument
  | StudioShared3dStageCollectionDocument;

export interface StudioShared3dStageCollectionMutation<
  T extends StudioShared3dStageElementSource,
> {
  readonly nextState: StudioShared3dStageCollectionDocument | undefined;
  readonly nextElements: readonly T[];
  readonly restoredElementIds: readonly string[];
}

export interface StudioShared3dStageVisibilityReceiptReconciliation {
  readonly nextState: StudioShared3dStageCollectionDocument;
  readonly consumedElementIds: readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function isArtworkHash(hash: unknown): hash is StudioShared3dHeldArtwork["hash"] {
  return typeof hash === "string" && /^sha256:[0-9a-f]{64}$/u.test(hash);
}

export function parseStudioShared3dHeldArtwork(value: unknown): StudioShared3dHeldArtwork | null {
  try {
    if (!isRecord(value) || !hasOnlyKeys(value, ["propNodeId", "hash", "side"])) return null;
    const propNodeId = normalizedId(value.propNodeId);
    const { hash, side } = value;
    if (!propNodeId || !isArtworkHash(hash) || (side !== "left" && side !== "right")) return null;
    return Object.freeze({ propNodeId, hash, side });
  } catch {
    return null;
  }
}

/** 정본의 참조만 대조한다. 원본 출처와 실제 메시의 쥐기 가능 여부는 3D 런타임이 다시 검사한다. */
export function matchesStudioShared3dHeldArtwork(held: StudioShared3dHeldArtwork, scene: StudioBg3dSceneDocument): boolean {
  if (scene.pinnedVersionedCut || scene.output.sixPassLt) return false;
  const nodes = scene.nodes.filter(node => node.id === held.propNodeId);
  const node = nodes[0];
  if (nodes.length !== 1 || node?.kind !== "model" || node.locked || !node.visible
    || node.parentId != null || node.handGrip || node.linkedSourceId || node.animation
    || (node.constraints?.enabled && (node.constraints.aims.length || node.constraints.twoBoneIks.length))
    || scene.nodes.some(other => other.parentId === node.id)) return false;
  const { scale } = node.transform;
  if (scale.length !== 3 || !scale.every(axis => axis > 0 && Math.abs(axis - scale[0]) < 1e-8)) return false;
  const attachments = scene.attachments.filter(file => file.id === node.attachmentId || file.hash === held.hash);
  const file = attachments[0];
  if (attachments.length !== 1 || file?.id !== node.attachmentId || file.hash !== held.hash
    || file.mime !== STUDIO_BG3D_GLB_MIME || file.source !== "local-library" || file.metricPolicy !== "authored-metres") return false;
  const workflow = parseStudioGeneric3dWorkflowMetadata(file);
  if ((file.generic3dWorkflow && !workflow) || (workflow?.classification ?? "prop") !== "prop"
    || (workflow?.sourceFormat ?? "glb") !== "glb") return false;
  return file.rights.status === "owned" || file.rights.status === "public-domain"
    || (file.rights.status === "unknown" && file.rights.commercialUse === false);
}

export function matchesStudioShared3dStageArtwork(
  entry: StudioShared3dStageEntry,
  elements: readonly StudioShared3dStageElementSource[],
): boolean {
  if (!entry.characters.some(actor => actor.heldArtwork)) return true;
  const anchors = elements.filter(el => el.type === "image" && el.bg3dLtBundleId === entry.background.bundleId && el.bg3dScene);
  const scene = anchors[0]?.bg3dScene;
  return anchors.length === 1 && !!scene && hashStudioShared3dStageBackground(scene) === entry.background.sourceHash
    && entry.characters.every(actor => !actor.heldArtwork || matchesStudioShared3dHeldArtwork(actor.heldArtwork, scene));
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const point = character.codePointAt(0) ?? 0;
    if (
      point <= 0x1f
      || (point >= 0x7f && point <= 0x9f)
      || (point >= 0x202a && point <= 0x202e)
      || (point >= 0x2066 && point <= 0x2069)
    ) return true;
  }
  return false;
}

export function safeId(value: unknown): string | null {
  if (
    typeof value !== "string"
    || value.length < 1
    || value.length > 128
    || hasControlCharacter(value)
  ) return null;
  if (!SAFE_ID_PATTERN.test(value) || FORBIDDEN_IDS.has(value.toLowerCase())) return null;
  return value;
}

function safeRuntimeKey(value: unknown, elementId: string): string | null {
  return typeof value === "string"
    && value.length <= 200
    && MODEL_RUNTIME_KEY_PATTERN.test(value)
    && value.startsWith(`${elementId}:`)
    ? value
    : null;
}

function snapshotArray(value: unknown, maxLength: number): readonly unknown[] | null {
  if (!Array.isArray(value)) return null;
  try {
    const length = value.length;
    if (!Number.isSafeInteger(length) || length < 0 || length > maxLength) return null;
    const snapshot: unknown[] = [];
    for (let index = 0; index < length; index += 1) snapshot.push(value[index]);
    return value.length === length ? Object.freeze(snapshot) : null;
  } catch {
    return null;
  }
}

export function stageEntryAsV1Document(
  entry: StudioShared3dStageEntry,
  receiptAuthorities: ReadonlySet<string> = new Set(),
): StudioShared3dStageDocument | null {
  return parseStudioShared3dStageDocument({
    kind: STUDIO_SHARED_3D_STAGE_DOCUMENT_KIND,
    version: STUDIO_SHARED_3D_STAGE_DOCUMENT_VERSION,
    authority: "page-background-with-linked-character-sources",
    capturePolicy: entry.capturePolicy,
    background: entry.background,
    characters: entry.characters.map(({ placement: _placement, heldArtwork: _heldArtwork, ...character }) => ({
      ...character,
      ...(receiptAuthorities.has(
        `${character.elementId}\u0000${character.modelRuntimeKey}`,
      ) ? { hiddenByStage: true as const } : {}),
    })),
    ...(entry.dccSource ? { dccSource: entry.dccSource } : {}),
  });
}

export function parseStageEntry(value: unknown): StudioShared3dStageEntry | null {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "id",
    "capturePolicy",
    "background",
    "characters",
    "dccSource",
  ])) return null;
  try {
    const id = safeId(value.id);
    const capturePolicy = value.capturePolicy;
    const background = value.background;
    const characters = snapshotArray(value.characters, 12);
    const dccSource = value.dccSource;
    if (!id || !characters) return null;
    const legacyCharacters: Array<{
      readonly elementId: unknown;
      readonly modelRuntimeKey: unknown;
      readonly sourceHash: unknown;
    }> = [];
    const placements: Array<StudioShared3dCharacterStageTransform | undefined> = [];
    const heldByActor = new Map<string, StudioShared3dHeldArtwork>();
    const occupied = new Set<string>();
    for (const candidate of characters) {
      if (!isRecord(candidate) || !hasOnlyKeys(candidate, [
        "elementId",
        "modelRuntimeKey",
        "sourceHash",
        "placement",
        "heldArtwork",
      ])) return null;
      const placementValue = candidate.placement;
      const placement = placementValue === undefined
        ? undefined
        : parseStudioShared3dCharacterStageTransform(placementValue) ?? null;
      if (placement === null) return null;
      const rawHeld = candidate.heldArtwork;
      if (rawHeld !== undefined) {
        const held = parseStudioShared3dHeldArtwork(rawHeld);
        if (!held || !placement || typeof candidate.elementId !== "string" || occupied.has(held.propNodeId)) return null;
        occupied.add(held.propNodeId);
        heldByActor.set(candidate.elementId, held);
      }
      legacyCharacters.push({
        elementId: candidate.elementId,
        modelRuntimeKey: candidate.modelRuntimeKey,
        sourceHash: candidate.sourceHash,
      });
      placements.push(placement);
    }
    const legacy = parseStudioShared3dStageDocument({
      kind: STUDIO_SHARED_3D_STAGE_DOCUMENT_KIND,
      version: STUDIO_SHARED_3D_STAGE_DOCUMENT_VERSION,
      authority: "page-background-with-linked-character-sources",
      capturePolicy,
      background,
      characters: legacyCharacters,
      ...(dccSource === undefined ? {} : { dccSource }),
    });
    if (!legacy || legacy.characters.some(({ hiddenByStage }) => hiddenByStage === true)) {
      return null;
    }
    const entry: StudioShared3dStageEntry = Object.freeze({
      id,
      capturePolicy: legacy.capturePolicy,
      background: legacy.background,
      characters: Object.freeze(legacy.characters.map((character, index) => Object.freeze({
        elementId: character.elementId,
        modelRuntimeKey: character.modelRuntimeKey,
        sourceHash: character.sourceHash,
        ...(placements[index] ? { placement: placements[index] } : {}),
        ...(heldByActor.has(character.elementId) ? { heldArtwork: heldByActor.get(character.elementId) } : {}),
      }))),
      ...(legacy.dccSource ? { dccSource: legacy.dccSource } : {}),
    });
    return TEXT_ENCODER.encode(JSON.stringify(entry)).byteLength
      <= STUDIO_SHARED_3D_STAGE_ENTRY_MAX_BYTES
      ? entry
      : null;
  } catch {
    return null;
  }
}

export function parseVisibilityReceipt(value: unknown): StudioShared3dStageVisibilityReceipt | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ["elementId", "modelRuntimeKey"])) return null;
  try {
    const elementId = safeId(value.elementId);
    const modelRuntimeKey = elementId
      ? safeRuntimeKey(value.modelRuntimeKey, elementId)
      : null;
    return elementId && modelRuntimeKey
      ? Object.freeze({ elementId, modelRuntimeKey })
      : null;
  } catch {
    return null;
  }
}

export function entryFromV1Document(
  document: StudioShared3dStageDocument,
  id = document.background.bundleId,
): StudioShared3dStageEntry | null {
  return parseStageEntry({
    id,
    capturePolicy: document.capturePolicy,
    background: document.background,
    characters: document.characters.map(({ hiddenByStage: _hiddenByStage, ...character }) =>
      character),
    ...(document.dccSource ? { dccSource: document.dccSource } : {}),
  });
}

interface ParsedStudioShared3dStageCollectionEntries {
  readonly stages: readonly StudioShared3dStageEntry[];
  readonly visibilityReceipts: readonly StudioShared3dStageVisibilityReceipt[];
}

function parseCollectionEntries(
  stageCandidates: readonly unknown[],
  receiptCandidates: readonly unknown[],
): ParsedStudioShared3dStageCollectionEntries | null {
  if (stageCandidates.length === 0) return null;
  const stages: StudioShared3dStageEntry[] = [];
  const stageIds = new Set<string>();
  const bundleIds = new Set<string>();
  const characterRuntimeKeys = new Map<string, Set<string>>();
  for (const candidate of stageCandidates) {
    const stage = parseStageEntry(candidate);
    if (
      !stage
      || stageIds.has(stage.id)
      || bundleIds.has(stage.background.bundleId)
    ) return null;
    stageIds.add(stage.id);
    bundleIds.add(stage.background.bundleId);
    for (const character of stage.characters) {
      const runtimeKeys = characterRuntimeKeys.get(character.elementId) ?? new Set<string>();
      runtimeKeys.add(character.modelRuntimeKey);
      characterRuntimeKeys.set(character.elementId, runtimeKeys);
    }
    stages.push(stage);
  }

  const visibilityReceipts: StudioShared3dStageVisibilityReceipt[] = [];
  const receiptIds = new Set<string>();
  for (const candidate of receiptCandidates) {
    const receipt = parseVisibilityReceipt(candidate);
    if (
      !receipt
      || receiptIds.has(receipt.elementId)
      || !characterRuntimeKeys.get(receipt.elementId)?.has(receipt.modelRuntimeKey)
    ) return null;
    receiptIds.add(receipt.elementId);
    visibilityReceipts.push(receipt);
  }
  return Object.freeze({
    stages: Object.freeze(stages),
    visibilityReceipts: Object.freeze(visibilityReceipts),
  });
}

export function serializedFingerprint(serialized: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function pageFingerprint(value: unknown): string {
  return serializedFingerprint(JSON.stringify(value));
}

function pageId(prefix: "stage" | "receipt", index: number, items: unknown): string {
  return `${prefix}-page-${index.toString(36).padStart(4, "0")}-${pageFingerprint(items)}`;
}

export function chunkPages<T>(
  values: readonly T[],
  pageSize: number,
  prefix: "stage" | "receipt",
): readonly Readonly<{ readonly id: string; readonly items: readonly T[] }>[] {
  const pages: Array<Readonly<{ readonly id: string; readonly items: readonly T[] }>> = [];
  for (let offset = 0; offset < values.length; offset += pageSize) {
    const items = Object.freeze(values.slice(offset, offset + pageSize));
    pages.push(Object.freeze({
      id: pageId(prefix, pages.length, items),
      items,
    }));
  }
  return Object.freeze(pages);
}

function buildPagedCollectionDocument(
  entries: ParsedStudioShared3dStageCollectionEntries,
): StudioShared3dStageCollectionDocumentV4 | null {
  const stagePages = chunkPages(
    entries.stages,
    STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE,
    "stage",
  ) as readonly StudioShared3dStagePage[];
  const visibilityReceiptPages = chunkPages(
    entries.visibilityReceipts,
    STUDIO_SHARED_3D_STAGE_RECEIPT_PAGE_SIZE,
    "receipt",
  ) as readonly StudioShared3dStageVisibilityReceiptPage[];
  if (
    stagePages.length === 0
    || stagePages.length > STUDIO_SHARED_3D_STAGE_MAX_PAGE_COUNT
    || visibilityReceiptPages.length > STUDIO_SHARED_3D_STAGE_MAX_PAGE_COUNT
  ) return null;
  const document = {
    kind: STUDIO_SHARED_3D_STAGE_COLLECTION_KIND,
    version: STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION,
    authority: "page-shared-3d-stage-collection" as const,
    stagePages,
    visibilityReceiptPages,
  } as StudioShared3dStageCollectionDocumentV4;
  Object.defineProperties(document, {
    stages: { enumerable: false, value: entries.stages },
    visibilityReceipts: { enumerable: false, value: entries.visibilityReceipts },
  });
  Object.freeze(document);
  return TEXT_ENCODER.encode(JSON.stringify(document)).byteLength
    <= STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_BYTES
    ? document
    : null;
}

function parseFlatCollectionV3(
  value: Record<string, unknown>,
): StudioShared3dStageCollectionDocumentV3 | null {
  if (!hasOnlyKeys(value, [
    "kind",
    "version",
    "authority",
    "stages",
    "visibilityReceipts",
  ])) return null;
  if (
    value.kind !== STUDIO_SHARED_3D_STAGE_COLLECTION_KIND
    || value.version !== STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION
    || value.authority !== "page-shared-3d-stage-collection"
  ) return null;
  const stageCandidates = snapshotArray(
    value.stages,
    STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE,
  );
  const receiptCandidates = snapshotArray(
    value.visibilityReceipts,
    STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE * 12,
  );
  if (!stageCandidates || !receiptCandidates) return null;
  const entries = parseCollectionEntries(stageCandidates, receiptCandidates);
  if (!entries) return null;
  const document: StudioShared3dStageCollectionDocumentV3 = Object.freeze({
    kind: STUDIO_SHARED_3D_STAGE_COLLECTION_KIND,
    version: STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION,
    authority: "page-shared-3d-stage-collection",
    stages: entries.stages,
    visibilityReceipts: entries.visibilityReceipts,
  });
  return TEXT_ENCODER.encode(JSON.stringify(document)).byteLength
    <= STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_BYTES
    ? document
    : null;
}

function parsePageItems(
  value: unknown,
  maximum: number,
  prefix: "stage" | "receipt",
): readonly unknown[] | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ["id", "items"])) return null;
  if (typeof value.id !== "string" || !value.id.startsWith(`${prefix}-page-`)) return null;
  const items = snapshotArray(value.items, maximum);
  return items && items.length > 0 ? items : null;
}

function parsePagedCollectionV4(
  value: Record<string, unknown>,
): StudioShared3dStageCollectionDocumentV4 | null {
  if (!hasOnlyKeys(value, [
    "kind",
    "version",
    "authority",
    "stagePages",
    "visibilityReceiptPages",
  ])) return null;
  if (
    value.kind !== STUDIO_SHARED_3D_STAGE_COLLECTION_KIND
    || value.version !== STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION
    || value.authority !== "page-shared-3d-stage-collection"
  ) return null;
  const serialized = JSON.stringify(value);
  if (TEXT_ENCODER.encode(serialized).byteLength > STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_BYTES) {
    return null;
  }
  const rawStagePages = snapshotArray(value.stagePages, STUDIO_SHARED_3D_STAGE_MAX_PAGE_COUNT);
  const rawReceiptPages = snapshotArray(
    value.visibilityReceiptPages,
    STUDIO_SHARED_3D_STAGE_MAX_PAGE_COUNT,
  );
  if (!rawStagePages || rawStagePages.length === 0 || !rawReceiptPages) return null;
  const stageCandidates: unknown[] = [];
  for (const rawPage of rawStagePages) {
    const items = parsePageItems(
      rawPage,
      STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE,
      "stage",
    );
    if (!items) return null;
    stageCandidates.push(...items);
  }
  const receiptCandidates: unknown[] = [];
  for (const rawPage of rawReceiptPages) {
    const items = parsePageItems(
      rawPage,
      STUDIO_SHARED_3D_STAGE_RECEIPT_PAGE_SIZE,
      "receipt",
    );
    if (!items) return null;
    receiptCandidates.push(...items);
  }
  const entries = parseCollectionEntries(stageCandidates, receiptCandidates);
  const canonical = entries ? buildPagedCollectionDocument(entries) : null;
  return canonical && JSON.stringify(canonical) === serialized ? canonical : null;
}

export function parseStudioShared3dStageCollectionDocument(
  value: unknown,
): StudioShared3dStageCollectionDocument | null {
  try {
    if (!isRecord(value)) return null;
    return value.version === STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION
      ? parsePagedCollectionV4(value)
      : parseFlatCollectionV3(value);
  } catch {
    return null;
  }
}

/** Strictly migrates historical singular v1 or plural v2 into canonical placement-aware v3. */
export function migrateStudioShared3dStageCollectionDocument(
  value: unknown,
): StudioShared3dStageCollectionDocument | null {
  const current = parseStudioShared3dStageCollectionDocument(value);
  if (current) return current;
  if (
    isRecord(value)
    && value.kind === STUDIO_SHARED_3D_STAGE_COLLECTION_KIND
    && value.version === STUDIO_SHARED_3D_STAGE_COLLECTION_LEGACY_VERSION
  ) {
    const migratedPlural = parseStudioShared3dStageCollectionDocument({
      ...value,
      version: STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION,
    });
    if (migratedPlural) return migratedPlural;
  }
  const legacy = parseStudioShared3dStageDocument(value);
  if (!legacy) return null;
  const entry = entryFromV1Document(legacy);
  if (!entry) return null;
  return parseStudioShared3dStageCollectionDocument({
    kind: STUDIO_SHARED_3D_STAGE_COLLECTION_KIND,
    version: STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION,
    authority: "page-shared-3d-stage-collection",
    stages: [entry],
    visibilityReceipts: legacy.characters.flatMap((character) =>
      character.hiddenByStage === true
        ? [{
            elementId: character.elementId,
            modelRuntimeKey: character.modelRuntimeKey,
          }]
        : []),
  });
}

export function studioShared3dStageCollectionEntries(
  value: unknown,
): readonly StudioShared3dStageEntry[] | null {
  if (value === undefined || value === null) return Object.freeze([]);
  return migrateStudioShared3dStageCollectionDocument(value)?.stages ?? null;
}

export function buildCollection(
  stages: readonly StudioShared3dStageEntry[],
  receipts: readonly StudioShared3dStageVisibilityReceipt[],
): StudioShared3dStageCollectionDocument | null {
  const flatCandidate = {
    kind: STUDIO_SHARED_3D_STAGE_COLLECTION_KIND,
    version: STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION,
    authority: "page-shared-3d-stage-collection",
    stages,
    visibilityReceipts: receipts,
  } as const;
  if (stages.length <= STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE) {
    return parseStudioShared3dStageCollectionDocument(flatCandidate);
  }
  const entries = parseCollectionEntries(stages, receipts);
  return entries ? buildPagedCollectionDocument(entries) : null;
}

export function exactRuntimeKey<T extends StudioShared3dStageElementSource>(
  elements: readonly T[],
  elementId: string,
): string | null {
  return resolveExactStudioShared3dCharacterIdentity(elements, elementId)?.modelRuntimeKey ?? null;
}

export function hasExactHiddenRuntimeAuthority<T extends StudioShared3dStageElementSource>(
  elements: readonly T[],
  receipt: StudioShared3dStageVisibilityReceipt,
): boolean {
  const matches = elements.filter((element) => element.id === receipt.elementId);
  const element = matches[0];
  return matches.length === 1
    && element?.type === "image"
    && element.vrmScene !== undefined
    && element.hidden === true
    && exactRuntimeKey(elements, receipt.elementId) === receipt.modelRuntimeKey;
}

export function releaseOrphanedVisibilityReceipts<T extends StudioShared3dStageElementSource>(
  elements: readonly T[],
  receipts: readonly StudioShared3dStageVisibilityReceipt[],
): { readonly nextElements: readonly T[]; readonly restoredElementIds: readonly string[] } {
  if (receipts.length === 0) {
    return Object.freeze({ nextElements: elements, restoredElementIds: Object.freeze([]) });
  }
  const receiptById = new Map(receipts.map((receipt) => [receipt.elementId, receipt] as const));
  const counts = new Map<string, number>();
  for (const element of elements) {
    if (receiptById.has(element.id)) counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
  }
  const restoredElementIds: string[] = [];
  const nextElements = elements.map((element) => {
    const receipt = receiptById.get(element.id);
    if (
      !receipt
      || counts.get(element.id) !== 1
      || element.type !== "image"
      || !element.vrmScene
      || element.hidden !== true
      || exactRuntimeKey(elements, element.id) !== receipt.modelRuntimeKey
    ) return element;
    restoredElementIds.push(element.id);
    return { ...element, hidden: false };
  });
  return Object.freeze({
    nextElements: restoredElementIds.length > 0 ? Object.freeze(nextElements) : elements,
    restoredElementIds: Object.freeze(restoredElementIds),
  });
}
