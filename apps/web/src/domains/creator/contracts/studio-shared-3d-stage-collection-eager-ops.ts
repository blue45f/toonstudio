import {
  remapStudioShared3dStageDocumentElementIds,
  resolveStudioShared3dStageDocument,
  type StudioShared3dStageDocument,
  type StudioShared3dStageElementSource,
  type StudioShared3dStageResolution,
} from "../workspace/shared-3d-stage-document";
import {
  buildCollection,
  entryFromV1Document,
  exactRuntimeKey,
  hasExactHiddenRuntimeAuthority,
  matchesStudioShared3dStageArtwork,
  migrateStudioShared3dStageCollectionDocument,
  parseStageEntry,
  parseVisibilityReceipt,
  releaseOrphanedVisibilityReceipts,
  safeId,
  stageEntryAsV1Document,
  type StudioShared3dStageCollectionDocument,
  type StudioShared3dStageCollectionMutation,
  type StudioShared3dStageEntry,
  type StudioShared3dStageVisibilityReceipt,
  type StudioShared3dStageVisibilityReceiptReconciliation,
} from "./studio-shared-3d-stage-collection-normalize";

export function findStudioShared3dStageEntryByBundleId(
  value: unknown,
  bundleId: string | null | undefined,
): StudioShared3dStageEntry | null {
  if (!bundleId) return null;
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  return collection?.stages.find((stage) => stage.background.bundleId === bundleId) ?? null;
}

export function studioShared3dStageEntryAsDocument(
  value: unknown,
  bundleId: string | null | undefined,
): StudioShared3dStageDocument | null {
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  const stage = collection?.stages.find((candidate) =>
    candidate.background.bundleId === bundleId);
  if (!collection || !stage) return null;
  const receiptAuthorities = new Set(collection.visibilityReceipts.map((receipt) =>
    `${receipt.elementId}\u0000${receipt.modelRuntimeKey}`));
  return stageEntryAsV1Document(stage, receiptAuthorities);
}

export function resolveStudioShared3dStageCollectionForBundle(
  value: unknown,
  elements: readonly StudioShared3dStageElementSource[],
  bundleId: string | null | undefined,
): StudioShared3dStageResolution {
  if (value === undefined || value === null || !bundleId) {
    return resolveStudioShared3dStageDocument(undefined, elements);
  }
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  if (!collection) return resolveStudioShared3dStageDocument({}, elements);
  const document = studioShared3dStageEntryAsDocument(collection, bundleId);
  const resolution = resolveStudioShared3dStageDocument(document ?? undefined, elements);
  const entry = collection.stages.find(item => item.background.bundleId === bundleId);
  if (entry && (resolution.phase === "ready" || resolution.phase === "live-update")
    && !matchesStudioShared3dStageArtwork(entry, elements)) {
    return Object.freeze({
      ...resolution, phase: "invalid" as const,
      message: "손에 든 원화 소품과 배경 모델이 일치하지 않아요. 원본 장면과 소품을 확인해 주세요.",
    });
  }
  return resolution;
}

export function studioShared3dStageOwnedCharacterElementIds(
  value: unknown,
  exceptBundleId?: string | null,
): ReadonlySet<string> {
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  return new Set(collection?.stages.flatMap((stage) =>
    stage.background.bundleId === exceptBundleId
      ? []
      : stage.characters.map(({ elementId }) => elementId)) ?? []);
}

export function studioShared3dStageLinkedCharacterElementIds(
  value: unknown,
): readonly string[] | null {
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  return collection
    ? Object.freeze(collection.stages.flatMap((stage) =>
        stage.characters.map(({ elementId }) => elementId)))
    : null;
}

export function studioShared3dStageReusableHiddenCharacterElementIds<
  T extends StudioShared3dStageElementSource,
>(
  value: unknown,
  elements: readonly T[],
): ReadonlySet<string> {
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  return new Set(collection?.visibilityReceipts.flatMap((receipt) =>
    hasExactHiddenRuntimeAuthority(elements, receipt) ? [receipt.elementId] : []) ?? []);
}

function uniqueElementsById<T extends StudioShared3dStageElementSource>(
  elements: readonly T[],
): ReadonlyMap<string, T | null> {
  const byId = new Map<string, T | null>();
  for (const element of elements) {
    byId.set(element.id, byId.has(element.id) ? null : element);
  }
  return byId;
}

/**
 * Consumes Studio's visibility ownership when a generic element mutation explicitly reveals the
 * exact source that a Stage had hidden. Once consumed, a later user-authored hide is never undone
 * by Stage removal. Missing, duplicate and replacement authorities remain untouched tombstones.
 */
export function reconcileStudioShared3dStageVisibilityReceiptsAfterElementMutation<
  T extends StudioShared3dStageElementSource,
>(input: {
  readonly value: unknown;
  readonly beforeElements: readonly T[];
  readonly nextElements: readonly T[];
}): StudioShared3dStageVisibilityReceiptReconciliation | null {
  const collection = migrateStudioShared3dStageCollectionDocument(input.value);
  if (!collection) return null;
  const beforeById = uniqueElementsById(input.beforeElements);
  const nextById = uniqueElementsById(input.nextElements);
  const consumedElementIds: string[] = [];
  const retainedReceipts = collection.visibilityReceipts.filter((receipt) => {
    const before = beforeById.get(receipt.elementId);
    const next = nextById.get(receipt.elementId);
    if (
      !before
      || !next
      || before.type !== "image"
      || next.type !== "image"
      || !before.vrmScene
      || !next.vrmScene
      || before.hidden !== true
      || next.hidden === true
    ) return true;
    if (
      exactRuntimeKey([before], receipt.elementId) !== receipt.modelRuntimeKey
      || exactRuntimeKey([next], receipt.elementId) !== receipt.modelRuntimeKey
    ) return true;
    consumedElementIds.push(receipt.elementId);
    return false;
  });
  if (consumedElementIds.length === 0) {
    return Object.freeze({
      nextState: collection,
      consumedElementIds: Object.freeze([]),
    });
  }
  const nextState = buildCollection(collection.stages, retainedReceipts);
  return nextState
    ? Object.freeze({
        nextState,
        consumedElementIds: Object.freeze(consumedElementIds),
      })
    : null;
}

export function planStudioShared3dStageCollectionRemoval<
  T extends StudioShared3dStageElementSource,
>(input: {
  readonly value: unknown;
  readonly bundleIds: readonly string[];
  readonly elements: readonly T[];
}): StudioShared3dStageCollectionMutation<T> | null {
  const collection = migrateStudioShared3dStageCollectionDocument(input.value);
  if (!collection) return null;
  const remove = new Set(input.bundleIds);
  if (remove.size !== input.bundleIds.length) return null;
  const nextStages = collection.stages.filter((stage) =>
    !remove.has(stage.background.bundleId));
  const referencedAuthorities = new Set(nextStages.flatMap((stage) =>
    stage.characters.map(({ elementId, modelRuntimeKey }) =>
      `${elementId}\u0000${modelRuntimeKey}`)));
  const retainedReceipts = collection.visibilityReceipts.filter((receipt) =>
    referencedAuthorities.has(`${receipt.elementId}\u0000${receipt.modelRuntimeKey}`));
  const orphanedReceipts = collection.visibilityReceipts.filter((receipt) =>
    !referencedAuthorities.has(`${receipt.elementId}\u0000${receipt.modelRuntimeKey}`));
  let nextState: StudioShared3dStageCollectionDocument | undefined;
  if (nextStages.length > 0) {
    const built = buildCollection(nextStages, retainedReceipts);
    if (!built) return null;
    nextState = built;
  }
  const release = releaseOrphanedVisibilityReceipts(input.elements, orphanedReceipts);
  return Object.freeze({
    nextState,
    nextElements: release.nextElements,
    restoredElementIds: release.restoredElementIds,
  });
}

export function remapStudioShared3dStageCollectionElementIds(
  value: unknown,
  elementIdMap: ReadonlyMap<string, string>,
): StudioShared3dStageCollectionDocument | null {
  const collection = migrateStudioShared3dStageCollectionDocument(value);
  if (!collection) return null;
  const receiptAuthorities = new Set(collection.visibilityReceipts.map((receipt) =>
    `${receipt.elementId}\u0000${receipt.modelRuntimeKey}`));
  const stages: StudioShared3dStageEntry[] = [];
  for (const entry of collection.stages) {
    const legacy = stageEntryAsV1Document(entry, receiptAuthorities);
    const remapped = legacy
      ? remapStudioShared3dStageDocumentElementIds(legacy, elementIdMap)
      : null;
    const baseEntry = remapped ? entryFromV1Document(remapped, entry.id) : null;
    const instanceByRemappedId = new Map(entry.characters.flatMap((character) => {
      const remappedElementId = elementIdMap.get(character.elementId);
      return remappedElementId && character.placement
        ? [[remappedElementId, { placement: character.placement,
            ...(character.heldArtwork ? { heldArtwork: character.heldArtwork } : {}) }] as const]
        : [];
    }));
    const nextEntry = baseEntry
      ? parseStageEntry({
          ...baseEntry,
          characters: baseEntry.characters.map((character) => ({
            ...character,
            // 원고 레이어 ID만 바꾼다. 장면 노드 ID는 복제한 배경 안에서 유효하다.
            ...instanceByRemappedId.get(character.elementId),
          })),
        })
      : null;
    if (!nextEntry) return null;
    stages.push(nextEntry);
  }
  const receipts: StudioShared3dStageVisibilityReceipt[] = [];
  for (const receipt of collection.visibilityReceipts) {
    const elementId = safeId(elementIdMap.get(receipt.elementId));
    if (!elementId) return null;
    const modelHash = receipt.modelRuntimeKey.slice(receipt.modelRuntimeKey.indexOf(":"));
    const remapped = parseVisibilityReceipt({
      elementId,
      modelRuntimeKey: `${elementId}${modelHash}`,
    });
    if (!remapped) return null;
    receipts.push(remapped);
  }
  return buildCollection(stages, receipts);
}
