import { STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES } from "@toonstudio/contracts/studio-crdt-authoring/page-properties";

import { applyStudioBg3dBundlePublication } from "./studio-crdt-bg3d-bundle-preflight";
import { planStudioCrdtOrderMoves } from "./studio-crdt-order-moves";
import { asStudioCrdtDocumentHost } from "./studio-crdt-document-host";
import { planStudioCrdtBg3dBundleDiff } from "./studio-crdt-bg3d-bundle-refs";
import { isSameStudioCrdtJson } from "./studio-crdt-json-value";
import { migrateStudioShared3dStageCollectionDocument } from "../workspace/shared-3d-stage-collection";

import {
  studioCrdtDrawTransition,
  studioCrdtLayerGroupTransition,
  studioCrdtPageTransition,
  studioCrdtSceneTransition,
  type StudioCrdtDrawTransition,
  type StudioCrdtLayerGroupTransition,
  type StudioCrdtSceneTransition,
} from "./studio-crdt-publish-inputs";
import { StudioCrdtScenePublishError } from "./studio-crdt-scene-publisher-error";

import type { StudioCrdtCompatibleElement, StudioCrdtCompatibleOrderedPage } from "./studio-crdt-page-bridge";
import type {
  StudioCrdtDocument,
  StudioCrdtDrawStrokePayload,
  StudioCrdtJsonObject,
  StudioCrdtStrokePayloadKey,
} from "./studio-crdt-document";

export { assertStudioCrdtRestorableRemovals } from "./studio-crdt-publish-inputs";
export { planStudioCrdtOrderMoves, type StudioCrdtOrderMove } from "./studio-crdt-order-moves";
export { StudioCrdtScenePublishError, type StudioCrdtScenePublishErrorCode } from "./studio-crdt-scene-publisher-error";

export interface StudioCrdtScenePublishResult {
  sceneElementMutations: number;
  layerGroupMutations: number;
  pageMutations: number;
  elementMoves: number;
  pageMoves: number;
}

export interface StudioCrdtDrawPublishOptions {
  /** New local strokes are registered by default. History reconciliation can disable this. */
  registerNewDraws?: boolean;
}

export type StudioCrdtScenePublishOptions = StudioCrdtDrawPublishOptions;

interface StudioCrdtPropertyDiff {
  set: StudioCrdtJsonObject;
  unset: string[];
  changed: string[];
}

const STROKE_SAMPLE_KEYS = [
  "points",
  "pressures",
  "tiltXs",
  "tiltYs",
  "twists",
  "speeds",
  "tangentialPressures",
] as const satisfies readonly StudioCrdtStrokePayloadKey[];

function diffStrokePayloadKeys(previous: StudioCrdtDrawStrokePayload, next: StudioCrdtDrawStrokePayload): StudioCrdtStrokePayloadKey[] {
  const previousRecord = previous as unknown as Record<string, unknown>;
  const nextRecord = next as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(previousRecord), ...Object.keys(nextRecord)]);
  const changed: StudioCrdtStrokePayloadKey[] = [];
  for (const key of keys) {
    if (!isSameStudioCrdtJson(previousRecord[key], nextRecord[key])) {
      changed.push(key as StudioCrdtStrokePayloadKey);
    }
  }
  if (changed.some((key) => (STROKE_SAMPLE_KEYS as readonly string[]).includes(key))) {
    for (const key of STROKE_SAMPLE_KEYS) {
      if (!changed.includes(key)) changed.push(key);
    }
  }
  return changed;
}

function diffProperties(
  previous: StudioCrdtJsonObject,
  next: StudioCrdtJsonObject
): StudioCrdtPropertyDiff {
  const set: StudioCrdtJsonObject = {};
  const unset: string[] = [];
  const changed: string[] = [];
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const key of keys) {
    if (!(key in next)) {
      unset.push(key);
      continue;
    }
    if (!(key in previous) || !isSameStudioCrdtJson(previous[key]!, next[key]!)) {
      set[key] = next[key]!;
      changed.push(key);
    }
  }
  return { set, unset, changed };
}

function removesSharedStageAuthority(
  previous: StudioCrdtCompatibleOrderedPage<StudioCrdtCompatibleElement>["shared3dStage"],
  next: StudioCrdtCompatibleOrderedPage<StudioCrdtCompatibleElement>["shared3dStage"],
): boolean {
  const before = migrateStudioShared3dStageCollectionDocument(previous);
  if (!before) return false;
  const after = migrateStudioShared3dStageCollectionDocument(next);
  if (!after) return true;
  const stageIds = new Set(after.stages.map(({ id }) => id));
  if (before.stages.some(({ id }) => !stageIds.has(id))) return true;
  const receiptRuntimeById = new Map(after.visibilityReceipts.map((receipt) => [
    receipt.elementId,
    receipt.modelRuntimeKey,
  ]));
  return before.visibilityReceipts.some((receipt) =>
    receiptRuntimeById.get(receipt.elementId) !== receipt.modelRuntimeKey);
}

/**
 * Publishes draw payload edits using document-global identity. The global comparison is important:
 * a stroke moved from page A to B is a reparent, not a delete on A followed by a resurrection on B.
 * When a peer has already moved the stroke, a scalar-only local edit preserves the peer page/layer.
 */
export function publishStudioCrdtDrawGraphDiff<
  TElement extends StudioCrdtCompatibleElement,
  TPage extends StudioCrdtCompatibleOrderedPage<TElement>,
>(
  document: StudioCrdtDocument,
  previousPages: readonly TPage[],
  nextPages: readonly TPage[],
  options: StudioCrdtDrawPublishOptions = {}
): number {
  return publishDrawRecords(document, studioCrdtDrawTransition(previousPages, nextPages), options.registerNewDraws ?? true);
}

function publishDrawRecords(
  document: StudioCrdtDocument,
  { previous, next, touched }: StudioCrdtDrawTransition,
  registerNewDraws: boolean,
): number {
  let mutations = 0;

  for (const id of previous.ids()) {
    if (next.has(id)) continue;
    let current = document.getStroke(id, true);
    if (!current) {
      document.replaceStroke(previous.getForDeletion(id));
      mutations += 1;
      current = document.getStroke(id, true);
    }
    if (current && !current.deleted && document.deleteStroke(id)) mutations += 1;
  }

  for (const { id, next: nextInput, previous: previousInput, added } of touched) {
    const current = document.getStroke(id, true);
    // 보낼 수 없던 획을 고친 것이면 견줄 옛 값이 없으므로, 실시간 문서에 남은 값과 견준다.
    const baseline = previousInput ?? current;
    const changedPayloadKeys = baseline
      ? diffStrokePayloadKeys(baseline.payload, nextInput.payload)
      : [];
    const locallyReparented = baseline !== null && (
      baseline.pageId !== nextInput.pageId ||
      baseline.layerId !== nextInput.layerId
    );
    const topologyWriteNeeded = locallyReparented && (
      current?.pageId !== nextInput.pageId || current.layerId !== nextInput.layerId
    );
    const locallyEdited = changedPayloadKeys.length > 0;

    if (!current) {
      if (added) {
        if (registerNewDraws) {
          document.replaceStroke(nextInput);
          mutations += 1;
        }
      } else if (!baseline || locallyEdited || locallyReparented) {
        // The first real edit of a legacy stroke materializes it in the durable CRDT. Unchanged
        // legacy snapshots remain local until an operation actually touches them.
        document.replaceStroke(nextInput);
        mutations += 1;
      }
      continue;
    }
    if (current.deleted) {
      // Preserve a peer tombstone for stale snapshots. Only an explicit absent -> present local
      // transition (redo/re-add) owns resurrection.
      if (added) {
        document.restoreStroke(id);
        document.replaceStroke(nextInput);
        mutations += 2;
      }
      continue;
    }
    if (added) {
      // This is the pointer-up/final commit for a draw created after the previous React snapshot.
      // A peer-streaming draw that exists in both snapshots takes the branch below and is untouched.
      if (current.status === "drawing") {
        const completionKeys = diffStrokePayloadKeys(current.payload, nextInput.payload);
        document.patchStroke(id, {
          pageId: nextInput.pageId,
          layerId: nextInput.layerId,
          payload: nextInput.payload,
          changedPayloadKeys: completionKeys,
        });
        if (document.getStroke(id, true)?.status === "drawing") document.finalizeStroke(id);
        mutations += 1;
      }
      continue;
    }
    if (locallyEdited || topologyWriteNeeded) {
      document.patchStroke(id, {
        pageId: topologyWriteNeeded ? nextInput.pageId : undefined,
        layerId: topologyWriteNeeded ? nextInput.layerId : undefined,
        payload: nextInput.payload,
        changedPayloadKeys,
      });
      mutations += 1;
    }
  }
  return mutations;
}

function publishSceneElementRecords(
  document: StudioCrdtDocument,
  { previous, next, touched, stageOwnedIds }: StudioCrdtSceneTransition,
): number {
  let mutations = 0;

  for (const id of previous.ids()) {
    if (next.has(id)) continue;
    let current = document.getSceneElement(id, true);
    if (!current) {
      const previousInput = previous.getForDeletion(id);
      document.upsertSceneElement(previousInput, {
        baselineProps: previousInput.payload.props,
        changedProps: [],
      });
      mutations += 1;
      current = document.getSceneElement(id, true);
    }
    if (current && !current.deleted && document.deleteSceneElement(id)) mutations += 1;
  }

  for (const { id, next: nextInput, previous: previousInput, added } of touched) {
    const current = document.getSceneElement(id, true);
    if (!current) {
      if (!previousInput) {
        document.addSceneElement(nextInput);
        mutations += 1;
        continue;
      }
      const diff = diffProperties(previousInput.payload.props, nextInput.payload.props);
      const reparented = previousInput.pageId !== nextInput.pageId ||
        previousInput.layerId !== nextInput.layerId;
      if (
        diff.changed.length === 0 && diff.unset.length === 0 && !reparented
        && !stageOwnedIds.has(id)
      ) continue;
      document.upsertSceneElement(nextInput, {
        baselineProps: previousInput.payload.props,
        changedProps: diff.changed,
        unsetProps: diff.unset,
      });
      mutations += 1;
      continue;
    }
    if (current.deleted) {
      // A stale React snapshot must not resurrect a peer tombstone. Only a real absent -> present
      // transition (redo or explicit re-add) owns resurrection.
      if (added) {
        document.upsertSceneElement(nextInput, { resurrect: true });
        mutations += 1;
      }
      continue;
    }
    if (added) continue; // Durable remote addition already won; never overwrite it here.
    if (current.payload.type !== nextInput.payload.type) {
      throw new StudioCrdtScenePublishError("element-type-change-not-allowed");
    }
    const baseline = previousInput ?? current;
    const diff = diffProperties(baseline.payload.props, nextInput.payload.props);
    // A pre-existing topology reference may predate the synchronized image visibility scalar.
    // Shared Stage receipts derive hidden=true in memory, so the durable scalar underneath that
    // overlay must explicitly converge to the normalized next value before an unlink reveals it.
    // Patch only this one scalar: peer placement/filter edits and tombstones remain untouched.
    const forcedHidden = stageOwnedIds.has(id) &&
      typeof nextInput.payload.props.hidden === "boolean" &&
      current.payload.props.hidden !== nextInput.payload.props.hidden
        ? nextInput.payload.props.hidden
        : undefined;
    const pageChanged = baseline.pageId !== nextInput.pageId;
    const layerChanged = baseline.layerId !== nextInput.layerId;
    if (
      diff.changed.length === 0 && diff.unset.length === 0 && forcedHidden === undefined &&
      !pageChanged && !layerChanged
    ) continue;
    document.patchSceneElement(id, {
      set: forcedHidden === undefined ? diff.set : { ...diff.set, hidden: forcedHidden },
      unset: diff.unset,
      pageId: pageChanged ? nextInput.pageId : undefined,
      layerId: layerChanged ? nextInput.layerId : undefined,
    });
    mutations += 1;
  }
  return mutations;
}

function publishLayerGroupRecords(
  document: StudioCrdtDocument,
  { previous, next, touched }: StudioCrdtLayerGroupTransition,
): number {
  let mutations = 0;
  for (const key of previous.ids()) {
    if (next.has(key)) continue;
    const previousInput = previous.getForDeletion(key);
    let current = document.getLayerGroup(previousInput.pageId, previousInput.id, true);
    if (!current) {
      document.upsertLayerGroup(previousInput, {
        baselineProps: previousInput.payload.props,
        changedProps: [],
      });
      mutations += 1;
      current = document.getLayerGroup(previousInput.pageId, previousInput.id, true);
    }
    if (
      current && !current.deleted &&
      document.deleteLayerGroup(previousInput.pageId, previousInput.id)
    ) {
      mutations += 1;
    }
  }

  for (const { next: nextInput, previous: previousInput, added } of touched) {
    const current = document.getLayerGroup(nextInput.pageId, nextInput.id, true);
    if (!current) {
      if (!previousInput) {
        document.addLayerGroup(nextInput);
      } else {
        const diff = diffProperties(previousInput.payload.props, nextInput.payload.props);
        // Register unchanged legacy metadata too. A grouped element may be the actual operation in
        // this transition, and its canonical layer target must exist before that element is sent.
        document.upsertLayerGroup(nextInput, {
          baselineProps: previousInput.payload.props,
          changedProps: diff.changed,
          unsetProps: diff.unset,
        });
      }
      mutations += 1;
      continue;
    }
    if (current.deleted) {
      // Stale snapshots cannot revive a peer tombstone. Re-add/redo is the only absent -> present
      // transition that owns an explicit resurrection.
      if (added) {
        document.upsertLayerGroup(nextInput, { resurrect: true });
        mutations += 1;
      }
      continue;
    }
    if (added) continue;
    const diff = diffProperties((previousInput ?? current).payload.props, nextInput.payload.props);
    if (diff.changed.length === 0 && diff.unset.length === 0) continue;
    document.patchLayerGroup(nextInput.pageId, nextInput.id, {
      set: diff.set,
      unset: diff.unset,
    });
    mutations += 1;
  }
  return mutations;
}

/** 실시간 문서에 적힌 요소의 ID. 지운 것도 들어 있다. */
function recordedElementIds(document: StudioCrdtDocument): Set<string> {
  return new Set([
    ...document.getStrokes({ includeDeleted: true }).map(({ id }) => id),
    ...document.getSceneElements({ includeDeleted: true }).map(({ id }) => id),
  ]);
}

function publishSceneOrderForPage(
  document: StudioCrdtDocument,
  pageId: string,
  nextElements: readonly StudioCrdtCompatibleElement[],
  draws: StudioCrdtDrawTransition,
  scenes: StudioCrdtSceneTransition,
  recordedIds: ReadonlySet<string>,
): { mutations: number; moves: number } {
  let mutations = 0;

  // Add/delete/reorder all need complete sibling context, including legacy draw operations.
  for (const { id } of nextElements) {
    if (recordedIds.has(id)) continue;
    const draw = draws.next.find(id), scene = scenes.next.find(id);
    if (draw) document.replaceStroke(draw);
    else if (scene) {
      document.upsertSceneElement(scene, {
        baselineProps: scene.payload.props,
        changedProps: [],
      });
    } else continue; // 보낼 수 없는 형제는 저장본의 자리에 둔다. 상대에게도 같은 저장본의 것이 있다.
    mutations += 1;
  }

  // 상대가 이미 다른 페이지로 옮긴 요소는 넣지 않는다. 넣으면 옮긴 페이지에서 맨 위로 올라온다.
  const live = [...document.getStrokes({ pageId }), ...document.getSceneElements({ pageId })];
  const liveIds = new Set(live.map(({ id }) => id));
  const desiredIds = nextElements.map((element) => element.id).filter((id) => liveIds.has(id));
  const desiredSet = new Set(desiredIds);
  const currentIds = live.filter((record) => desiredSet.has(record.id))
    .sort((left, right) => left.orderIndex - right.orderIndex || left.id.localeCompare(right.id))
    .map((record) => record.id);
  const moves = planStudioCrdtOrderMoves(currentIds, desiredIds);
  for (const move of moves) document.moveElement(move.id, move.beforeId);
  return { mutations, moves: moves.length };
}

function hasSameIds(left: readonly { readonly id: string }[], right: readonly { readonly id: string }[]): boolean {
  return left === right || (left.length === right.length && left.every(({ id }, index) => id === right[index]?.id));
}

function publishStudioCrdtSceneGraphDiffUnchecked<
  TElement extends StudioCrdtCompatibleElement,
  TPage extends StudioCrdtCompatibleOrderedPage<TElement>,
>(
  document: StudioCrdtDocument,
  previousPages: readonly TPage[],
  nextPages: readonly TPage[],
  options: StudioCrdtScenePublishOptions = {}
): StudioCrdtScenePublishResult {
  const publishBundles = planStudioCrdtBg3dBundleDiff(asStudioCrdtDocumentHost(document).doc, nextPages);
  const previousById = new Map(previousPages.map((page) => [page.id, page]));
  const nextById = new Map(nextPages.map((page) => [page.id, page]));
  const canonicalSharedStageByPage = <T extends TPage>(pages: readonly T[]) => new Map(
    pages.map((page) => {
      const canonical = page.shared3dStage === undefined
        ? null
        : migrateStudioShared3dStageCollectionDocument(page.shared3dStage);
      if (page.shared3dStage !== undefined && canonical === null) {
        throw new StudioCrdtScenePublishError("shared-stage-corrupted");
      }
      return [page.id, canonical] as const;
    }),
  );
  const previousCanonicalSharedStageByPageId = canonicalSharedStageByPage(previousPages);
  const nextCanonicalSharedStageByPageId = canonicalSharedStageByPage(nextPages);
  // 보낼 값은 모두 여기서 만든다. 보낼 수 없는 값을 문서를 고치던 중에 만나면 편집의 일부만 상대에게 간다.
  const pageTransition = studioCrdtPageTransition(previousPages, nextPages);
  const scenes = studioCrdtSceneTransition(previousPages, nextPages);
  // Reject incompatible existing IDs before any unrelated deletion or sidecar write.
  // Yjs transactions do not roll mutations back when a publisher throws.
  for (const { id, next, added } of scenes.touched) {
    const current = document.getSceneElement(id, true);
    if (current && !current.deleted && !added && current.payload.type !== next.payload.type) {
      throw new StudioCrdtScenePublishError("element-type-change-not-allowed");
    }
  }
  const layerGroups = studioCrdtLayerGroupTransition(previousPages, nextPages, document.getLayerGroups({ includeDeleted: true }));
  const draws = studioCrdtDrawTransition(previousPages, nextPages);
  const managedElementIdsBefore = recordedElementIds(document);
  const managedPageIdsBefore = new Set(document.getPages(true).map(({ id }) => id));
  let pageMutations = 0;

  const sharedStagePageIds = new Set<string>();
  const deferredSharedStagePageIds = new Set<string>();
  const managedSharedStagePageIds = new Set(
    document.getShared3dStageFrontier()
      .filter(({ managed }) => managed)
      .map(({ pageId }) => pageId),
  );
  for (const pageId of new Set([...previousById.keys(), ...nextById.keys()])) {
    const previousValue = previousById.get(pageId)?.shared3dStage;
    const nextValue = nextById.get(pageId)?.shared3dStage;
    const managed = managedSharedStagePageIds.has(pageId);
    const participatesInSharedStage = previousValue !== undefined
      || nextValue !== undefined
      || managed;
    const pageDeleted = !nextById.has(pageId);
    const needsPageBootstrap = !pageDeleted
      && participatesInSharedStage
      && !managedPageIdsBefore.has(pageId);
    const needsUnmanagedStageBootstrap = !managed && nextValue !== undefined;
    const canonicalChanged = !isSameStudioCrdtJson(
      previousCanonicalSharedStageByPageId.get(pageId) ?? null,
      nextCanonicalSharedStageByPageId.get(pageId) ?? null,
    );
    const needsManagedPageDeletion = managed && pageDeleted;
    if (
      !canonicalChanged
      && !needsPageBootstrap
      && !needsUnmanagedStageBootstrap
      && !needsManagedPageDeletion
    ) continue;
    sharedStagePageIds.add(pageId);
    if (pageDeleted || removesSharedStageAuthority(previousValue, nextValue)) {
      deferredSharedStagePageIds.add(pageId);
    }
  }
  // Pure-plan every sidecar change before page bootstrap or any scene/group mutation. The actual
  // publisher reuses the same plan and therefore cannot discover an aggregate or 48 KiB failure
  // only after a linked source has already changed visibility.
  for (const pageId of sharedStagePageIds) {
    document.preflightShared3dStagePageDiff(
      pageId,
      previousById.get(pageId)?.shared3dStage,
      nextById.get(pageId)?.shared3dStage,
      { pageDeleted: !nextById.has(pageId) },
    );
  }
  const missingStagePages = [...sharedStagePageIds].filter((pageId) => !document.getPage(pageId, true)).map((pageId) => ({
    isKept: nextById.has(pageId),
    pageInput: nextById.has(pageId) ? pageTransition.next.get(pageId) : pageTransition.previous.getForDeletion(pageId),
    previousInput: pageTransition.previous.find(pageId),
  }));
  for (const { isKept, pageInput, previousInput } of missingStagePages) {
    if (isKept && !previousInput) document.addPage(pageInput);
    else {
      document.upsertPage(pageInput, {
        baselineProps: (previousInput ?? pageInput).payload.props,
        changedProps: [],
      });
    }
    pageMutations += 1;
  }
  // Additive authority is published first so a peer can derive Stage-owned hiding immediately.
  // Destructive authority is deferred until the normalized visible source record is durable below.
  for (const pageId of sharedStagePageIds) {
    if (deferredSharedStagePageIds.has(pageId)) continue;
    document.publishShared3dStagePageDiff(
      pageId,
      previousById.get(pageId)?.shared3dStage,
      nextById.get(pageId)?.shared3dStage,
      { pageDeleted: !nextById.has(pageId) },
    );
  }
  publishBundles();
  const layerGroupMutations = publishLayerGroupRecords(document, layerGroups);
  let sceneElementMutations = publishDrawRecords(document, draws, options.registerNewDraws ?? true);
  sceneElementMutations += publishSceneElementRecords(document, scenes);
  // Unlink after the Stage-owned `hidden` overlay has been removed from the durable scene scalar.
  // If transport stops between these updates, an active receipt still derives hidden=true; after
  // the tombstone arrives the already-visible scalar is revealed, so neither partial order strands
  // a linked source in the wrong state.
  for (const pageId of deferredSharedStagePageIds) {
    document.publishShared3dStagePageDiff(
      pageId,
      previousById.get(pageId)?.shared3dStage,
      nextById.get(pageId)?.shared3dStage,
      { pageDeleted: !nextById.has(pageId) },
    );
  }
  const recordedIds = recordedElementIds(document);
  let elementMoves = 0;
  for (const { id: pageId, elements } of nextPages) {
    const isRegistering = elements.some(({ id }) => !managedElementIdsBefore.has(id) && recordedIds.has(id));
    if (!isRegistering && hasSameIds(previousById.get(pageId)?.elements ?? [], elements)) continue;
    const result = publishSceneOrderForPage(document, pageId, elements, draws, scenes, recordedIds);
    sceneElementMutations += result.mutations;
    elementMoves += result.moves;
  }

  for (const id of previousById.keys()) {
    if (nextById.has(id)) continue;
    let current = document.getPage(id, true);
    if (!current) {
      const previousInput = pageTransition.previous.getForDeletion(id);
      document.upsertPage(previousInput, {
        baselineProps: previousInput.payload.props,
        changedProps: [],
      });
      pageMutations += 1;
      current = document.getPage(id, true);
    }
    if (current && !current.deleted && document.deletePage(id)) pageMutations += 1;
  }
  for (const { id, next: nextInput, previous: previousInput, added } of pageTransition.touched) {
    const current = document.getPage(id, true);
    // 너무 커서 보내지 못하던 페이지에서 이번에 비운 칸. 기록에 적힌 적이 없으니, 비웠다고 적어야 남의 원고와 서버에서도 사라진다.
    const unsent = previousInput || added ? undefined : previousById.get(id);
    const emptied = unsent ? STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES.filter((key) => Reflect.get(unsent, key) !== undefined && !(key in nextInput.payload.props)) : [];
    if (!current) {
      if (!previousInput) {
        document.addPage(nextInput);
        if (emptied.length > 0) document.patchPage(id, { unset: emptied });
        pageMutations += 1;
        continue;
      }
      const diff = diffProperties(previousInput.payload.props, nextInput.payload.props);
      if (diff.changed.length === 0 && diff.unset.length === 0) continue;
      document.upsertPage(nextInput, {
        baselineProps: previousInput.payload.props,
        changedProps: diff.changed,
        unsetProps: diff.unset,
      });
      pageMutations += 1;
      continue;
    }
    if (current.deleted) {
      if (added) {
        document.upsertPage(nextInput, { resurrect: true });
        pageMutations += 1;
      }
      continue;
    }
    if (added) continue;
    const diff = diffProperties((previousInput ?? current).payload.props, nextInput.payload.props);
    const unset = [...new Set([...diff.unset, ...emptied])];
    if (diff.changed.length === 0 && unset.length === 0) continue;
    document.patchPage(id, { set: diff.set, unset });
    pageMutations += 1;
  }

  const pageOrderNeedsBootstrap = !hasSameIds(previousPages, nextPages) || nextPages.some(
    (page) => !managedPageIdsBefore.has(page.id) && document.getPage(page.id, true) !== null
  );
  if (pageOrderNeedsBootstrap) {
    for (const page of nextPages) {
      if (document.getPage(page.id, true)) continue;
      const previousInput = pageTransition.previous.find(page.id), nextInput = pageTransition.next.find(page.id);
      if (!previousInput || !nextInput) continue;
      document.upsertPage(nextInput, {
        baselineProps: previousInput.payload.props,
        changedProps: [],
      });
      pageMutations += 1;
    }
    const desiredPageIds = nextPages.map((page) => page.id)
      .filter((id) => document.getPage(id) !== null);
    const desiredPageSet = new Set(desiredPageIds);
    const currentPageIds = document.getPages().map((record) => record.id)
      .filter((id) => desiredPageSet.has(id));
    const pageMoves = planStudioCrdtOrderMoves(currentPageIds, desiredPageIds);
    for (const move of pageMoves) document.movePage(move.id, move.beforeId);
    return {
      sceneElementMutations,
      layerGroupMutations,
      pageMutations,
      elementMoves,
      pageMoves: pageMoves.length,
    };
  }

  return {
    sceneElementMutations,
    layerGroupMutations,
    pageMutations,
    elementMoves,
    pageMoves: 0,
  };
}

export function publishStudioCrdtSceneGraphDiff<
  TElement extends StudioCrdtCompatibleElement,
  TPage extends StudioCrdtCompatibleOrderedPage<TElement>,
>(document: StudioCrdtDocument, previousPages: readonly TPage[], nextPages: readonly TPage[],
  options: StudioCrdtScenePublishOptions = {}): StudioCrdtScenePublishResult {
  const bundle = applyStudioBg3dBundlePublication(document, nextPages, (shadow) =>
    publishStudioCrdtSceneGraphDiffUnchecked(shadow, previousPages, nextPages, options));
  if (bundle) return bundle.result;
  return publishStudioCrdtSceneGraphDiffUnchecked(document, previousPages, nextPages, options);
}
