import {
  resolveExactStudioShared3dCharacterIdentity,
  type StudioShared3dCharacterIdentity,
} from "../runtime-leaves/studio-shared-3d-character-identity";
import {
  parseStudioShared3dCharacterStageTransform,
  studioShared3dCharacterStageTransformHash,
} from "./shared-3d-scene-runtime";
import type {
  StudioShared3dCharacterStageTransform,
  StudioShared3dCharacterTransformCommitResult,
  StudioShared3dCharacterTransformReceipt,
  StudioShared3dCharacterTransformUpdateRequest,
} from "./shared-3d-scene-bridge";
import {
  parseStudioShared3dStageDocument,
  refreshStudioShared3dStageDocument,
  type StudioShared3dStageDocument,
  type StudioShared3dStageElementSource,
} from "./shared-3d-stage-document";
import {
  STUDIO_SHARED_3D_STAGE_COLLECTION_KIND,
  STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_BYTES,
  STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_STAGES,
  STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE,
  STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION,
  STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION,
  buildCollection,
  chunkPages,
  entryFromV1Document,
  exactRuntimeKey,
  hasExactHiddenRuntimeAuthority,
  matchesStudioShared3dStageArtwork,
  migrateStudioShared3dStageCollectionDocument,
  parseStageEntry,
  parseStudioShared3dStageCollectionDocument,
  releaseOrphanedVisibilityReceipts,
  safeId,
  serializedFingerprint,
  studioShared3dStageCollectionEntries,
  type StudioShared3dHeldArtwork,
  type StudioShared3dStageCharacterInstanceLink,
  type StudioShared3dStageCollectionDocument,
  type StudioShared3dStageCollectionDocumentV3,
  type StudioShared3dStageCollectionDocumentV4,
  type StudioShared3dStageCollectionMutation,
  type StudioShared3dStageEntry,
  type StudioShared3dStagePage,
  type StudioShared3dStagePersistedState,
  type StudioShared3dStageVisibilityReceipt,
  type StudioShared3dStageVisibilityReceiptPage,
  type StudioShared3dStageVisibilityReceiptReconciliation,
} from "../contracts/studio-shared-3d-stage-collection-normalize";
import {
  findStudioShared3dStageEntryByBundleId,
  planStudioShared3dStageCollectionRemoval,
  reconcileStudioShared3dStageVisibilityReceiptsAfterElementMutation,
  remapStudioShared3dStageCollectionElementIds,
  resolveStudioShared3dStageCollectionForBundle,
  studioShared3dStageEntryAsDocument,
  studioShared3dStageLinkedCharacterElementIds,
  studioShared3dStageOwnedCharacterElementIds,
  studioShared3dStageReusableHiddenCharacterElementIds,
} from "../contracts/studio-shared-3d-stage-collection-eager-ops";

export {
  STUDIO_SHARED_3D_STAGE_COLLECTION_KIND,
  STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_BYTES,
  STUDIO_SHARED_3D_STAGE_COLLECTION_MAX_STAGES,
  STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE,
  STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION,
  STUDIO_SHARED_3D_STAGE_COLLECTION_VERSION,
  migrateStudioShared3dStageCollectionDocument,
  parseStudioShared3dStageCollectionDocument,
  studioShared3dStageCollectionEntries,
  type StudioShared3dStageCharacterInstanceLink,
  type StudioShared3dStageCollectionDocument,
  type StudioShared3dStageCollectionDocumentV3,
  type StudioShared3dStageCollectionDocumentV4,
  type StudioShared3dStageCollectionMutation,
  type StudioShared3dStageEntry,
  type StudioShared3dStagePage,
  type StudioShared3dStagePersistedState,
  type StudioShared3dStageVisibilityReceipt,
  type StudioShared3dStageVisibilityReceiptPage,
  type StudioShared3dStageVisibilityReceiptReconciliation,
};
export {
  findStudioShared3dStageEntryByBundleId,
  planStudioShared3dStageCollectionRemoval,
  reconcileStudioShared3dStageVisibilityReceiptsAfterElementMutation,
  remapStudioShared3dStageCollectionElementIds,
  resolveStudioShared3dStageCollectionForBundle,
  studioShared3dStageEntryAsDocument,
  studioShared3dStageLinkedCharacterElementIds,
  studioShared3dStageOwnedCharacterElementIds,
  studioShared3dStageReusableHiddenCharacterElementIds,
};

export interface StudioShared3dStageCharacterPlacementCapture {
  readonly elementId: string;
  readonly expectedRuntimeKey: string;
  readonly transform: StudioShared3dCharacterStageTransform;
  readonly heldArtwork?: StudioShared3dHeldArtwork | null;
}

export type StudioShared3dStageCharacterPlacementMutation =
  | {
      readonly ok: true;
      readonly changed: boolean;
      readonly nextState: StudioShared3dStageCollectionDocument;
      readonly receipt: StudioShared3dCharacterTransformReceipt;
    }
  | Exclude<StudioShared3dCharacterTransformCommitResult, { readonly ok: true }>;

export type StudioShared3dStagePageCursor = string & {
  readonly __studioShared3dStagePageCursor: unique symbol;
};

export interface StudioShared3dStageCollectionPageResult {
  readonly items: readonly StudioShared3dStageEntry[];
  readonly cursor: StudioShared3dStagePageCursor;
  readonly nextCursor: StudioShared3dStagePageCursor | null;
  readonly pageIndex: number;
  readonly pageCount: number;
  readonly totalCount: number;
}

function collectionCursorGeneration(
  collection: StudioShared3dStageCollectionDocument,
): string {
  const serialized = JSON.stringify(collection);
  return `${serialized.length.toString(36)}-${serializedFingerprint(serialized)}`;
}

export function serializeStudioShared3dStageCollectionDocument(value: unknown): string | null {
  const document = migrateStudioShared3dStageCollectionDocument(value);
  return document ? JSON.stringify(document) : null;
}

/** Reads one canonical metadata page. A cursor from an older collection fails closed. */
export function queryStudioShared3dStageCollectionPage(
  value: unknown,
  options: { readonly cursor?: string | null } = {},
): StudioShared3dStageCollectionPageResult | null {
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  if (!collection) return null;
  const pages = collection.version === STUDIO_SHARED_3D_STAGE_COLLECTION_PAGED_VERSION
    ? collection.stagePages
    : chunkPages(
        collection.stages,
        STUDIO_SHARED_3D_STAGE_COLLECTION_PAGE_SIZE,
        "stage",
      ) as readonly StudioShared3dStagePage[];
  const generation = collectionCursorGeneration(collection);
  const cursorForPage = (page: StudioShared3dStagePage) =>
    `stage-cursor-${generation}-${page.id}` as StudioShared3dStagePageCursor;
  const pageIndex = options.cursor === undefined || options.cursor === null
    ? 0
    : pages.findIndex((page) => cursorForPage(page) === options.cursor);
  const page = pages[pageIndex];
  if (pageIndex < 0 || !page) return null;
  return Object.freeze({
    items: page.items,
    cursor: cursorForPage(page),
    nextCursor: pages[pageIndex + 1] ? cursorForPage(pages[pageIndex + 1]) : null,
    pageIndex,
    pageCount: pages.length,
    totalCount: collection.stages.length,
  });
}

function exactCharacterSource<T extends StudioShared3dStageElementSource>(
  elements: readonly T[],
  elementId: string,
): StudioShared3dCharacterIdentity | null {
  return resolveExactStudioShared3dCharacterIdentity(elements, elementId);
}

function entryWithCharacterPlacements<T extends StudioShared3dStageElementSource>(input: {
  readonly entry: StudioShared3dStageEntry;
  readonly elements: readonly T[];
  readonly priorTarget?: StudioShared3dStageEntry;
  readonly placementCaptures?: readonly StudioShared3dStageCharacterPlacementCapture[];
}): StudioShared3dStageEntry | null {
  const captures = input.placementCaptures ?? [];
  if (
    captures.length > 12
    || new Set(captures.map(({ elementId }) => elementId)).size !== captures.length
    || (
      input.placementCaptures !== undefined
      && captures.length !== input.entry.characters.length
    )
  ) return null;
  const entryIds = new Set(input.entry.characters.map(({ elementId }) => elementId));
  const captureById = new Map<string, StudioShared3dStageCharacterPlacementCapture>();
  for (const capture of captures) {
    const elementId = safeId(capture?.elementId);
    const transform = parseStudioShared3dCharacterStageTransform(capture?.transform);
    if (
      !elementId
      || !entryIds.has(elementId)
      || typeof capture?.expectedRuntimeKey !== "string"
      || capture.expectedRuntimeKey.length < 1
      || capture.expectedRuntimeKey.length > 256
      || !transform
    ) return null;
    captureById.set(elementId, {
      elementId,
      expectedRuntimeKey: capture.expectedRuntimeKey,
      transform,
      heldArtwork: capture.heldArtwork,
    });
  }

  const priorById = new Map(input.priorTarget?.characters.map((character) =>
    [character.elementId, character] as const) ?? []);
  const characters: StudioShared3dStageCharacterInstanceLink[] = [];
  for (const character of input.entry.characters) {
    const source = exactCharacterSource(input.elements, character.elementId);
    if (!source || source.modelRuntimeKey !== character.modelRuntimeKey) return null;
    const captured = captureById.get(character.elementId);
    if (captured && captured.expectedRuntimeKey !== source.runtimeKey) return null;
    const prior = priorById.get(character.elementId);
    const priorInstance = prior?.modelRuntimeKey === character.modelRuntimeKey ? prior : undefined;
    const heldArtwork = captured?.heldArtwork !== undefined ? captured.heldArtwork : priorInstance?.heldArtwork;
    if (heldArtwork && character.sourceHash !== source.sourceHash) return null;
    const placement = captured?.transform ?? priorInstance?.placement ?? source.stageTransform;
    characters.push(Object.freeze({
      elementId: character.elementId,
      modelRuntimeKey: character.modelRuntimeKey,
      sourceHash: character.sourceHash,
      placement,
      ...(heldArtwork != null ? { heldArtwork } : {}),
    }));
  }
  return parseStageEntry({
    id: input.entry.id,
    capturePolicy: input.entry.capturePolicy,
    background: input.entry.background,
    characters,
    ...(input.entry.dccSource ? { dccSource: input.entry.dccSource } : {}),
  });
}

/**
 * Resolves the exact sources whose visibility is currently owned by an active Stage receipt.
 * Unlike `studioShared3dStageReusableHiddenCharacterElementIds`, this intentionally ignores the
 * element's scalar `hidden` value: realtime collaboration stores the artist-authored visibility as
 * the scalar and derives Stage-owned hiding from this receipt authority.
 */
export function studioShared3dStageVisibilityOverlayElementIds<
  T extends StudioShared3dStageElementSource,
>(
  value: unknown,
  elements: readonly T[],
): ReadonlySet<string> {
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  if (!collection) return new Set();
  const counts = new Map<string, number>();
  for (const element of elements) {
    counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
  }
  const result = new Set<string>();
  for (const receipt of collection.visibilityReceipts) {
    const element = elements.find((candidate) => candidate.id === receipt.elementId);
    if (
      counts.get(receipt.elementId) === 1
      && element?.type === "image"
      && element.vrmScene !== undefined
      && exactRuntimeKey(elements, receipt.elementId) === receipt.modelRuntimeKey
    ) {
      result.add(receipt.elementId);
    }
  }
  return result;
}

/**
 * Validates page-owned Stage metadata and selects flat v3 or paged v4 without changing authority.
 */
export function createStudioShared3dStageCollectionDocument(input: {
  readonly stages: readonly StudioShared3dStageEntry[];
  readonly visibilityReceipts: readonly StudioShared3dStageVisibilityReceipt[];
}): StudioShared3dStageCollectionDocument | null {
  return buildCollection(input.stages, input.visibilityReceipts);
}

/**
 * Adds or replaces one exact background Stage and updates Studio-owned source visibility as one
 * immutable plan. The caller commits both arrays in the same undo transaction.
 */
export function planStudioShared3dStageCollectionUpsert<
  T extends StudioShared3dStageElementSource,
>(input: {
  readonly value: unknown;
  readonly stage: StudioShared3dStageDocument;
  readonly elements: readonly T[];
  readonly placementCaptures?: readonly StudioShared3dStageCharacterPlacementCapture[];
}): StudioShared3dStageCollectionMutation<T> | null {
  const collection = input.value === undefined || input.value === null
    ? null
    : migrateStudioShared3dStageCollectionDocument(input.value);
  if (input.value !== undefined && input.value !== null && !collection) return null;
  const document = parseStudioShared3dStageDocument(input.stage);
  if (!document) return null;
  const priorStages = collection?.stages ?? [];
  const priorTargetIndex = priorStages.findIndex((stage) =>
    stage.background.bundleId === document.background.bundleId);
  const priorTarget = priorStages[priorTargetIndex];
  const provisionalEntry = entryFromV1Document(document, priorTarget?.id);
  const entry = provisionalEntry
    ? entryWithCharacterPlacements({
        entry: provisionalEntry,
        elements: input.elements,
        ...(priorTarget ? { priorTarget } : {}),
        ...(input.placementCaptures
          ? { placementCaptures: input.placementCaptures }
          : {}),
      })
    : null;
  if (!entry || !matchesStudioShared3dStageArtwork(entry, input.elements)) return null;
  if (
    priorTargetIndex < 0
    && priorStages.some((stage) => stage.id === entry.id)
  ) return null;
  const nextStages = priorTargetIndex >= 0
    ? priorStages.map((stage, index) => index === priorTargetIndex ? entry : stage)
    : [...priorStages, entry];
  const referencedRuntimeKeys = new Set(nextStages.flatMap((stage) =>
    stage.characters.map((character) =>
      `${character.elementId}\u0000${character.modelRuntimeKey}`)));
  const receiptCandidates = new Map<string, StudioShared3dStageVisibilityReceipt>();
  for (const receipt of collection?.visibilityReceipts ?? []) {
    if (referencedRuntimeKeys.has(`${receipt.elementId}\u0000${receipt.modelRuntimeKey}`)) {
      receiptCandidates.set(receipt.elementId, receipt);
    }
  }
  for (const character of document.characters) {
    if (character.hiddenByStage === true) {
      const receipt = Object.freeze({
        elementId: character.elementId,
        modelRuntimeKey: character.modelRuntimeKey,
      });
      if (
        !receiptCandidates.has(character.elementId)
        && !hasExactHiddenRuntimeAuthority(input.elements, receipt)
      ) return null;
      receiptCandidates.set(character.elementId, receipt);
    }
  }
  const nextCollection = buildCollection(nextStages, [...receiptCandidates.values()]);
  if (!nextCollection) return null;
  const retainedReceiptIds = new Set(nextCollection.visibilityReceipts.map(({ elementId }) =>
    elementId));
  const orphaned = (collection?.visibilityReceipts ?? []).filter(({ elementId }) =>
    !retainedReceiptIds.has(elementId));
  const release = releaseOrphanedVisibilityReceipts(input.elements, orphaned);
  return Object.freeze({
    nextState: nextCollection,
    nextElements: release.nextElements,
    restoredElementIds: release.restoredElementIds,
  });
}

export function refreshStudioShared3dStageCollectionEntry<
  T extends StudioShared3dStageElementSource,
>(input: {
  readonly value: unknown;
  readonly bundleId: string;
  readonly elements: readonly T[];
}): StudioShared3dStageCollectionMutation<T> | null {
  const document = studioShared3dStageEntryAsDocument(input.value, input.bundleId);
  const refreshed = document
    ? refreshStudioShared3dStageDocument(document, input.elements)
    : null;
  return refreshed
    ? planStudioShared3dStageCollectionUpsert({
        value: input.value,
        stage: refreshed,
        elements: input.elements,
      })
    : null;
}

/**
 * Writes one character root placement into one exact background Stage only. The canonical VRM
 * source remains untouched, so the same model can appear in several shots with independent
 * position and yaw while sharing pose, wardrobe, expression, props and model provenance.
 */
export function planStudioShared3dStageCharacterPlacementUpdate<
  T extends StudioShared3dStageElementSource,
>(input: {
  readonly value: unknown;
  readonly bundleId: string;
  readonly elements: readonly T[];
  readonly request: StudioShared3dCharacterTransformUpdateRequest;
  /** Stage/background authority lock; a source-layer lock does not own Stage-local placement. */
  readonly stageLocked?: boolean;
}): StudioShared3dStageCharacterPlacementMutation {
  const collection = migrateStudioShared3dStageCollectionDocument(input.value);
  const bundleId = safeId(input.bundleId);
  const elementId = safeId(input.request?.elementId);
  const transform = parseStudioShared3dCharacterStageTransform(input.request?.transform);
  if (
    !collection
    || !bundleId
    || !elementId
    || typeof input.request?.expectedRuntimeKey !== "string"
    || input.request.expectedRuntimeKey.length < 1
    || input.request.expectedRuntimeKey.length > 256
    || (
      input.request.expectedPlacementHash !== undefined
      && !/^sha256:[a-f0-9]{64}$/u.test(input.request.expectedPlacementHash)
    )
    || !transform
  ) {
    return Object.freeze({
      ok: false as const,
      code: "invalid-request" as const,
      message: "이 배경의 캐릭터 위치·높이·방향 값이 올바르지 않아 바꾸지 않았어요.",
    });
  }

  const stageIndex = collection.stages.findIndex((stage) =>
    stage.background.bundleId === bundleId);
  const stage = collection.stages[stageIndex];
  if (!stage) {
    return Object.freeze({
      ok: false as const,
      code: "missing-source" as const,
      message: "연결된 3D 배경을 정확히 찾지 못해 캐릭터 배치를 바꾸지 않았어요.",
    });
  }
  const characterIndex = stage.characters.findIndex((character) =>
    character.elementId === elementId);
  const character = stage.characters[characterIndex];
  const matchingElements = input.elements.filter((element) => element.id === elementId);
  const sourceElement = matchingElements[0];
  const source = exactCharacterSource(input.elements, elementId);
  if (
    !character
    || matchingElements.length !== 1
    || !sourceElement
    || !source
    || source.modelRuntimeKey !== character.modelRuntimeKey
    || source.sourceHash !== character.sourceHash
    || !matchesStudioShared3dStageArtwork(stage, input.elements)
  ) {
    return Object.freeze({
      ok: false as const,
      code: character ? "stale-source" as const : "missing-source" as const,
      message: character
        ? "캐릭터 원본이 이 배경을 연 뒤 바뀌어 오래된 배치를 적용하지 않았어요. 현재 원본으로 다시 연결해 주세요."
        : "이 배경에 연결된 캐릭터 원본을 정확히 찾지 못해 배치를 바꾸지 않았어요.",
    });
  }
  if (input.stageLocked) {
    return Object.freeze({
      ok: false as const,
      code: "locked-source" as const,
      message: "이 3D 배경이 잠겨 있어 캐릭터 배치를 바꾸지 않았어요. 배경 잠금을 먼저 해제해 주세요.",
    });
  }
  if (source.runtimeKey !== input.request.expectedRuntimeKey) {
    return Object.freeze({
      ok: false as const,
      code: "stale-source" as const,
      message: "캐릭터 원본이 미리보기 이후 바뀌어 오래된 배치를 적용하지 않았어요. 현재 값을 다시 확인해 주세요.",
    });
  }

  const beforeTransform = character.placement ?? source.stageTransform;
  const beforePlacementHash = studioShared3dCharacterStageTransformHash(beforeTransform);
  if (
    input.request.expectedPlacementHash !== undefined
    && input.request.expectedPlacementHash !== beforePlacementHash
  ) {
    return Object.freeze({
      ok: false as const,
      code: "stale-source" as const,
      message: "이 배경의 캐릭터 배치가 미리보기 이후 바뀌어 오래된 값을 적용하지 않았어요. 현재 값을 다시 확인해 주세요.",
    });
  }

  const afterPlacementHash = studioShared3dCharacterStageTransformHash(transform);
  const receipt: StudioShared3dCharacterTransformReceipt = Object.freeze({
    kind: "toonstudio.shared-3d-character-transform-receipt" as const,
    version: 1 as const,
    elementId,
    beforeSourceHash: source.sourceHash,
    afterSourceHash: source.sourceHash,
    beforeRuntimeKey: source.runtimeKey,
    afterRuntimeKey: source.runtimeKey,
    authority: "stage-override" as const,
    stageId: stage.id,
    beforePlacementHash,
    afterPlacementHash,
    transform,
  });
  const changed = character.placement === undefined
    || beforePlacementHash !== afterPlacementHash;
  if (!changed) {
    return Object.freeze({
      ok: true as const,
      changed: false,
      nextState: collection,
      receipt,
    });
  }

  const nextCharacters = stage.characters.map((candidate, index) =>
    index === characterIndex
      ? Object.freeze({ ...candidate, placement: transform })
      : candidate);
  const nextStage = parseStageEntry({
    ...stage,
    characters: nextCharacters,
  });
  if (!nextStage) {
    return Object.freeze({
      ok: false as const,
      code: "commit-rejected" as const,
      message: "이 배경의 캐릭터 배치를 안전한 Stage 문서로 만들지 못해 변경하지 않았어요.",
    });
  }
  const nextState = buildCollection(
    collection.stages.map((candidate, index) => index === stageIndex ? nextStage : candidate),
    collection.visibilityReceipts,
  );
  return nextState
    ? Object.freeze({
        ok: true as const,
        changed: true,
        nextState,
        receipt,
      })
    : Object.freeze({
        ok: false as const,
        code: "commit-rejected" as const,
        message: "이 배경의 캐릭터 배치를 저장하지 못해 원본과 다른 배경은 그대로 유지했어요.",
      });
}
