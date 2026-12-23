import * as Y from "yjs";

import { MAX_ACTIVE_ORDER_ENTRIES_PER_STROKE } from "./studio-crdt-document-constants";
import {
  assertId,
  mixedOrderEntryId,
  orderEntryValue,
  pageDeletionTarget,
  pageOrderEntryId,
  readString,
  sceneDeletionTarget,
  sceneOrderEntryId,
  strokeDeletionTarget,
} from "./studio-crdt-document-helpers";
import { pageRecord, sceneElementRecord } from "./studio-crdt-document-records";
import { isDeleted } from "./studio-crdt-document-tracking";

import type { StudioCrdtDocumentHost } from "./studio-crdt-document-host";
import type {
  StudioCrdtSceneElementInput,
  StudioCrdtStrokeInput,
} from "./studio-crdt-document-types";

/** 요소마다 순서 배열에서 지금 놓인 자리, 곧 켜진 항목 가운데 마지막 것의 위치. */
interface ActiveOrderPlaces {
  readonly strokeId: Map<string, number>;
  readonly elementId: Map<string, number>;
  /** 여기까지 적은 배열의 길이. */
  length: number;
}

// 요소를 하나 찾을 때마다 배열 전체를 훑으면, 요소가 많은 원고를 처음 공유하거나 고칠 때 그 시간이 대부분이 된다.
const ACTIVE_ORDER_PLACES = new WeakMap<object, ActiveOrderPlaces>();

function noteActiveOrderEntry(places: ActiveOrderPlaces, entry: unknown): void {
  const index = places.length;
  places.length += 1;
  if (!(entry instanceof Y.Map) || entry.get("active") !== true) return;
  for (const key of ["strokeId", "elementId"] as const) {
    const id = orderEntryValue(entry, key);
    if (id !== null) places[key].set(id, index);
  }
}

function activeOrderPlaces(host: StudioCrdtDocumentHost): ActiveOrderPlaces {
  // 거래가 끝나기 전에는 바뀐 순서를 아직 알리지 않으므로 적어 둔 자리를 믿지 않는다.
  const isSettled = host.doc._transaction === null;
  const known = ACTIVE_ORDER_PLACES.get(host.order);
  if (isSettled && known?.length === host.order.length) return known;
  const places: ActiveOrderPlaces = { strokeId: new Map(), elementId: new Map(), length: 0 };
  host.order.forEach((entry) => noteActiveOrderEntry(places, entry));
  if (isSettled) ACTIVE_ORDER_PLACES.set(host.order, places);
  return places;
}

/** 순서 배열이 바뀔 때마다 부른다. 끝에 덧붙이기만 했으면 이어 적고, 아니면 버려서 다음에 찾을 때 다시 적게 한다. */
export function trackActiveOrder(host: StudioCrdtDocumentHost, events: Parameters<Parameters<typeof host.order.observeDeep>[0]>[0]): void {
  const places = ACTIVE_ORDER_PLACES.get(host.order);
  if (!places) return;
  const [event] = events;
  const delta = events.length === 1 && event?.target === host.order ? event.changes.delta : [];
  const added = delta.at(-1)?.insert;
  const isAppended = places.length === 0 ? delta.length === 1 : delta.length === 2 && delta[0]?.retain === places.length;
  if (isAppended && Array.isArray(added)) for (const entry of added) noteActiveOrderEntry(places, entry);
  else ACTIVE_ORDER_PLACES.delete(host.order);
}

export function createOrderEntry(host: StudioCrdtDocumentHost, input: Pick<StudioCrdtStrokeInput, "id" | "pageId" | "layerId">) {
    const entry = new Y.Map<unknown>();
    entry.set("strokeId", input.id);
    entry.set("pageId", input.pageId);
    entry.set("layerId", input.layerId);
    entry.set("active", true);
    // Registration reads the entry ID, so defer it until `order.push/insert` has integrated the
    // preliminary map and the order observer can register it safely.
    return entry;
  }

export function createSceneOrderEntry(host: StudioCrdtDocumentHost,
    input: Pick<StudioCrdtSceneElementInput, "id" | "pageId" | "layerId">
  ): Y.Map<unknown> {
    const entry = new Y.Map<unknown>();
    entry.set("elementId", input.id);
    entry.set("pageId", input.pageId);
    entry.set("layerId", input.layerId);
    entry.set("kind", "scene");
    entry.set("active", true);
    return entry;
  }

export function insertSceneOrderEntry(host: StudioCrdtDocumentHost,
    input: Pick<StudioCrdtSceneElementInput, "id" | "pageId" | "layerId">,
    beforeElementId: string | null
  ): void {
    const entry = createSceneOrderEntry(host, input);
    if (beforeElementId === null) {
      host.order.push([entry]);
      return;
    }
    assertId(beforeElementId, "대상 요소");
    let targetIndex = -1;
    host.order.forEach((candidate, index) => {
      if (
        candidate instanceof Y.Map && candidate.get("active") === true &&
        mixedOrderEntryId(candidate) === beforeElementId &&
        isLiveMixedOrderEntry(host, candidate, input.pageId)
      ) {
        targetIndex = index;
      }
    });
    if (targetIndex < 0) host.order.push([entry]);
    else host.order.insert(targetIndex, [entry]);
  }

export function isLiveMixedOrderEntry(host: StudioCrdtDocumentHost, entry: Y.Map<unknown>, expectedPageId: string): boolean {
    const pageId = orderEntryValue(entry, "pageId");
    const layerId = orderEntryValue(entry, "layerId");
    if (pageId !== expectedPageId || !layerId) return false;
    const strokeId = orderEntryValue(entry, "strokeId");
    if (strokeId) {
      const stroke = host.strokes.get(strokeId);
      return stroke instanceof Y.Map && !isDeleted(host, stroke, strokeDeletionTarget(strokeId)) &&
        readString(stroke, "pageId") === pageId && readString(stroke, "layerId") === layerId;
    }
    const elementId = sceneOrderEntryId(entry);
    if (!elementId) return false;
    const element = sceneElementRecord(host, elementId);
    return element !== null && !isDeleted(host, element, sceneDeletionTarget(elementId)) &&
      readString(element, "pageId") === pageId && readString(element, "layerId") === layerId;
  }

export function deactivateMixedOrderEntries(host: StudioCrdtDocumentHost, id: string, idKey: "strokeId" | "elementId"): void {
    for (const entry of host.order) {
      if (
        entry instanceof Y.Map && entry.get("active") === true &&
        orderEntryValue(entry, idKey) === id
      ) {
        entry.set("active", false);
      }
    }
  }

export function assertMixedOrderEditBound(host: StudioCrdtDocumentHost, id: string, idKey: "strokeId" | "elementId"): void {
    let activeCount = 0;
    for (const entry of host.order) {
      if (
        entry instanceof Y.Map && entry.get("active") === true &&
        orderEntryValue(entry, idKey) === id
      ) {
        activeCount += 1;
        if (activeCount >= MAX_ACTIVE_ORDER_ENTRIES_PER_STROKE) {
          throw new Error("요소 순서 충돌이 너무 많아 안전하게 이동할 수 없어요. 먼저 다시 동기화해 주세요.");
        }
      }
    }
  }

/**
   * Returns the element the given one currently sits *below* in the shared page z-order.
   *
   * A layer reparent (grouping, ungrouping, "group with the layer below") only changes membership
   * metadata; the drawing must look identical afterwards. Re-inserting the order entry before this
   * successor keeps the element in its exact slot, whereas a `null` tail push would silently lift
   * every reparented element above its unreparented siblings. `null` means "already last", where a
   * tail push is itself position preserving.
   */
export function liveMixedOrderSuccessorId(host: StudioCrdtDocumentHost,
    id: string,
    idKey: "strokeId" | "elementId",
    pageId: string
  ): string | null {
    let anchorIndex = -1;
    host.order.forEach((entry, index) => {
      if (
        entry instanceof Y.Map && entry.get("active") === true &&
        orderEntryValue(entry, idKey) === id
      ) {
        anchorIndex = index;
      }
    });
    if (anchorIndex < 0) return null;
    for (let index = anchorIndex + 1; index < host.order.length; index += 1) {
      const entry = host.order.get(index);
      if (!(entry instanceof Y.Map) || entry.get("active") !== true) continue;
      const candidateId = mixedOrderEntryId(entry);
      if (!candidateId || candidateId === id) continue;
      if (!isLiveMixedOrderEntry(host, entry, pageId)) continue;
      return candidateId;
    }
    return null;
  }

export function lastActiveMixedOrderIndex(host: StudioCrdtDocumentHost, id: string, idKey: "strokeId" | "elementId"): number {
    return activeOrderPlaces(host)[idKey].get(id) ?? Number.MAX_SAFE_INTEGER;
  }

export function createPageOrderEntry(host: StudioCrdtDocumentHost, id: string): Y.Map<unknown> {
    const entry = new Y.Map<unknown>();
    entry.set("pageId", id);
    entry.set("active", true);
    return entry;
  }

export function insertPageOrderEntry(host: StudioCrdtDocumentHost, id: string, beforePageId: string | null): void {
    const entry = createPageOrderEntry(host, id);
    if (beforePageId === null) {
      host.pageOrder.push([entry]);
      return;
    }
    assertId(beforePageId, "대상 페이지");
    const targetRecord = pageRecord(host, beforePageId);
    let targetIndex = -1;
    host.pageOrder.forEach((candidate, index) => {
      if (
        candidate instanceof Y.Map && candidate.get("active") === true &&
        pageOrderEntryId(candidate) === beforePageId &&
        targetRecord !== null && !isDeleted(host, targetRecord, pageDeletionTarget(beforePageId)) &&
        readString(targetRecord, "id") === beforePageId
      ) {
        targetIndex = index;
      }
    });
    if (targetIndex < 0) host.pageOrder.push([entry]);
    else host.pageOrder.insert(targetIndex, [entry]);
  }

export function deactivatePageOrderEntries(host: StudioCrdtDocumentHost, id: string): void {
    for (const entry of host.pageOrder) {
      if (
        entry instanceof Y.Map && entry.get("active") === true && pageOrderEntryId(entry) === id
      ) {
        entry.set("active", false);
      }
    }
  }

export function assertPageOrderEditBound(host: StudioCrdtDocumentHost, id: string): void {
    let activeCount = 0;
    for (const entry of host.pageOrder) {
      if (
        entry instanceof Y.Map && entry.get("active") === true && pageOrderEntryId(entry) === id
      ) {
        activeCount += 1;
        if (activeCount >= MAX_ACTIVE_ORDER_ENTRIES_PER_STROKE) {
          throw new Error("페이지 순서 충돌이 너무 많아 안전하게 이동할 수 없어요. 먼저 다시 동기화해 주세요.");
        }
      }
    }
  }

export function lastActivePageOrderIndex(host: StudioCrdtDocumentHost, id: string): number {
    let result = Number.MAX_SAFE_INTEGER;
    host.pageOrder.forEach((entry, index) => {
      if (
        entry instanceof Y.Map && entry.get("active") === true && pageOrderEntryId(entry) === id
      ) {
        result = index;
      }
    });
    return result;
  }

export function insertOrderEntry(host: StudioCrdtDocumentHost,
    input: Pick<StudioCrdtStrokeInput, "id" | "pageId" | "layerId">,
    beforeStrokeId: string | null
  ): void {
    const entry = createOrderEntry(host, input);
    if (beforeStrokeId === null) {
      host.order.push([entry]);
      return;
    }
    assertId(beforeStrokeId, "대상 획");
    let targetIndex = -1;
    host.order.forEach((candidate, index) => {
      if (
        candidate instanceof Y.Map &&
        candidate.get("active") === true &&
        mixedOrderEntryId(candidate) === beforeStrokeId &&
        isLiveMixedOrderEntry(host, candidate, input.pageId)
      ) {
        targetIndex = index;
      }
    });
    if (targetIndex < 0) host.order.push([entry]);
    else host.order.insert(targetIndex, [entry]);
  }

export function deactivateOrderEntries(host: StudioCrdtDocumentHost, id: string): void {
    for (const entry of host.order) {
      if (
        entry instanceof Y.Map &&
        entry.get("active") === true &&
        orderEntryValue(entry, "strokeId") === id
      ) {
        entry.set("active", false);
      }
    }
  }

export function assertOrderEditBound(host: StudioCrdtDocumentHost, id: string): void {
    let activeCount = 0;
    for (const entry of host.order) {
      if (
        entry instanceof Y.Map &&
        entry.get("active") === true &&
        orderEntryValue(entry, "strokeId") === id
      ) {
        activeCount += 1;
        if (activeCount >= MAX_ACTIVE_ORDER_ENTRIES_PER_STROKE) {
          throw new Error("획 순서 충돌이 너무 많아 안전하게 이동할 수 없어요. 먼저 다시 동기화해 주세요.");
        }
      }
    }
  }

export function lastActiveOrderIndex(host: StudioCrdtDocumentHost, id: string): number {
    return lastActiveMixedOrderIndex(host, id, "strokeId");
  }
