import {
  studioCrdtElementToSceneElement,
  studioCrdtGroupToLayerGroup,
  studioCrdtStrokeToDrawElement,
  studioElementToCrdtSceneElement,
  studioLayerGroupToCrdtGroup,
} from "../../live/studio-crdt-page-bridge";
import { isSameStudioCrdtJson } from "../../live/studio-crdt-json-value";
import { hasSameStudioCrdtPageMetadata } from "../../live/studio-crdt-page-payload";
import { isStudioCrdtPayloadSceneElementType } from "../../live/studio-crdt-scene-schema";
import { studioDrawElementToCrdtStroke } from "../../live/studio-crdt-draw-bridge";
import { resolveStudioCrdtPageBridgeErrorFromCause } from "../../status-i18n/studio-producer-error-i18n-live-crdt";
import {
  decodeStudioOfflineBranchPayload,
  encodeStudioOfflineBranchPayload,
  fingerprintStudioOfflineBranchValue,
  stableStudioOfflineBranchJson,
  type StudioOfflineBranchCanonicalInput,
} from "./studio-offline-branch-payload";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioCrdtDocument } from "../../live/studio-crdt-document";
import type {
  StudioCrdtLayerGroupInput,
  StudioCrdtLayerGroupRecord,
  StudioCrdtSceneElementInput,
  StudioCrdtSceneElementRecord,
  StudioCrdtStrokeInput,
  StudioCrdtStrokeRecord,
} from "../../live/studio-crdt-document-types";
import type { El } from "../../studio-element-model";
import type { LayerGroup } from "../../layer/layers";
import type { PageState } from "../../project/page-state";
import type {
  StudioOfflineBranchOperation,
  StudioOfflineBranchTargetType,
} from "./studio-offline-branch-contract";

export interface StudioOfflinePreparedMutation {
  readonly targetType: StudioOfflineBranchTargetType;
  readonly action: "upsert" | "delete";
  readonly targetId: string;
  readonly pageId: string;
  readonly layerId: string | null;
  readonly beforeId: string | null;
  readonly previousBeforeId: string | null;
  readonly expectedFingerprint: string | null;
  readonly resultFingerprint: string | null;
  readonly dedupeKey: string;
  readonly payload: Uint8Array | null;
  readonly previousPayload: Uint8Array | null;
}

export interface StudioOfflineSceneTransitionPlan {
  readonly mutations: readonly StudioOfflinePreparedMutation[];
  readonly unsupported: readonly string[];
  readonly rejectionCodes?: readonly import("../../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionCode[];
}

class OfflineReferenceRequiresOnlineError extends Error {}

function canonicalElementInput(pageId: string, element: El): {
  targetType: "stroke" | "scene-element";
  value: StudioCrdtStrokeInput | StudioCrdtSceneElementInput;
} {
  if (element.type === "draw") {
    return { targetType: "stroke", value: studioDrawElementToCrdtStroke(pageId, element) };
  }
  const value = studioElementToCrdtSceneElement(pageId, element);
  if (value.payload.type === "reference") {
    throw new OfflineReferenceRequiresOnlineError("소재 참조 요소는 서버 정본 연결 후 수정해 주세요.");
  }
  return { targetType: "scene-element", value };
}

function nextElementId(
  elements: readonly El[],
  index: number,
  targetType: "stroke" | "scene-element",
): string | null {
  for (let next = index + 1; next < elements.length; next += 1) {
    const candidate = elements[next]!;
    if ((candidate.type === "draw") === (targetType === "stroke")) return candidate.id;
  }
  return null;
}

function stateFingerprint(
  value: StudioOfflineBranchCanonicalInput,
  beforeId: string | null,
): string {
  return fingerprintStudioOfflineBranchValue({ value, beforeId });
}

function dedupeKey(value: unknown): string {
  return `opkey-${fingerprintStudioOfflineBranchValue(value).slice("fp1:".length)}`;
}

function preparedUpsert(
  targetType: StudioOfflineBranchTargetType,
  value: StudioOfflineBranchCanonicalInput,
  previous: StudioOfflineBranchCanonicalInput | null,
  beforeId: string | null,
  previousBeforeId: string | null,
): StudioOfflinePreparedMutation | null {
  const expectedFingerprint = previous
    ? stateFingerprint(previous, previousBeforeId)
    : null;
  const resultFingerprint = stateFingerprint(value, beforeId);
  if (expectedFingerprint === resultFingerprint) return null;
  const payload = encodeStudioOfflineBranchPayload(targetType, value);
  const previousPayload = previous
    ? encodeStudioOfflineBranchPayload(targetType, previous)
    : null;
  const layerId = "layerId" in value ? value.layerId : null;
  const identity = {
    targetType,
    action: "upsert" as const,
    targetId: value.id,
    pageId: value.pageId,
    layerId,
    beforeId,
    previousBeforeId,
    expectedFingerprint,
    resultFingerprint,
  };
  return {
    ...identity,
    dedupeKey: dedupeKey(identity),
    payload,
    previousPayload,
  };
}

function preparedDelete(
  targetType: StudioOfflineBranchTargetType,
  value: StudioOfflineBranchCanonicalInput,
  previousBeforeId: string | null,
): StudioOfflinePreparedMutation {
  const layerId = "layerId" in value ? value.layerId : null;
  const expectedFingerprint = stateFingerprint(value, previousBeforeId);
  const identity = {
    targetType,
    action: "delete" as const,
    targetId: value.id,
    pageId: value.pageId,
    layerId,
    beforeId: null,
    previousBeforeId,
    expectedFingerprint,
    resultFingerprint: null,
  };
  return {
    ...identity,
    dedupeKey: dedupeKey(identity),
    payload: null,
    previousPayload: encodeStudioOfflineBranchPayload(targetType, value),
  };
}

/** 신규·삭제 요소를 제외하고, 남은 기존 요소 모두와의 상대 순서가 같은 ID만 고른다. */
function retainedOrderUnchangedIds(previous: readonly El[], next: readonly El[]): ReadonlySet<string> {
  const previousIds = new Set(previous.map((element) => element.id));
  const nextIds = new Set(next.map((element) => element.id));
  if (previousIds.size !== previous.length || nextIds.size !== next.length) return new Set();
  const previousRetained = previous.filter((element) => nextIds.has(element.id));
  const previousRank = new Map(previousRetained.map((element, index) => [element.id, index]));
  const nextRetained = next.filter((element) => previousIds.has(element.id));
  const ranks = nextRetained.map((element) => previousRank.get(element.id) ?? -1);
  if (ranks.some((rank) => rank < 0)) return new Set();
  const suffixMinimum = new Array<number>(ranks.length + 1).fill(Infinity);
  for (let index = ranks.length - 1; index >= 0; index -= 1) {
    const rank = ranks[index];
    if (rank === undefined) return new Set();
    suffixMinimum[index] = Math.min(rank, suffixMinimum[index + 1] ?? Infinity);
  }
  let prefixMaximum = -1;
  const unchanged = new Set<string>();
  for (const [index, element] of nextRetained.entries()) {
    const rank = ranks[index];
    if (rank === undefined) return new Set();
    if (prefixMaximum < rank && (suffixMinimum[index + 1] ?? Infinity) > rank) unchanged.add(element.id);
    prefixMaximum = Math.max(prefixMaximum, rank);
  }
  return unchanged;
}

// A4 D4 (R13) 집계자 예외: unsupported는 문자열 배열 경계라, 구조화 오류는 코드가 문자열로 굳기 전인 이 누적 지점에서 해석한다(설계 §3.2).
function refusal(id: string, cause: unknown, fallback: string): string {
  return `${id}: ${resolveStudioCrdtPageBridgeErrorFromCause(cause) ?? (cause instanceof Error ? cause.message : fallback)}`;
}

function planElementMutations(
  previous: PageState,
  next: PageState,
  blockedIds: ReadonlySet<string>,
  unsupported: string[],
  rejections: Set<import("../../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionCode>,
): StudioOfflinePreparedMutation[] {
  const mutations: StudioOfflinePreparedMutation[] = [];
  const previousById = new Map(previous.elements.map((element) => [element.id, element]));
  const nextById = new Map(next.elements.map((element) => [element.id, element]));
  const unchangedOrderIds = retainedOrderUnchangedIds(previous.elements, next.elements);
  let workingElements = [...previous.elements];

  // 뒤쪽 anchor를 먼저 만든다. 각 CAS는 앞선 명령까지 투영한 상태를 기준으로 계산한다.
  for (let index = next.elements.length - 1; index >= 0; index -= 1) {
    const element = next.elements[index]!;
    if (blockedIds.has(element.id)) continue;
    try {
      const originalElement = previousById.get(element.id);
      // 불변 참조는 편집 대상이 아니다. 신규·변형·레이어·순서·페이지 이동과 삭제의 거절은 유지한다.
      if (originalElement && element.type !== "draw"
        && !isStudioCrdtPayloadSceneElementType(element.type)
        && unchangedOrderIds.has(element.id)
        && stableStudioOfflineBranchJson(originalElement) === stableStudioOfflineBranchJson(element)
        && studioElementToCrdtSceneElement(next.id, element).payload.type === "reference") continue;
      const encoded = canonicalElementInput(next.id, element);
      const beforeId = nextElementId(next.elements, index, encoded.targetType);
      const previousIndex = workingElements.findIndex((candidate) => candidate.id === element.id);
      const previousElement = workingElements[previousIndex];
      const previousEncoded = previousElement
        ? canonicalElementInput(previous.id, previousElement)
        : null;
      if (previousEncoded && previousEncoded.targetType !== encoded.targetType) {
        unsupported.push(`${element.id}: 요소 종류 변경은 온라인 정본 연결이 필요해요.`);
        continue;
      }
      const previousBeforeId = previousIndex < 0 || !previousEncoded
        ? null
        : nextElementId(workingElements, previousIndex, previousEncoded.targetType);
      const mutation = preparedUpsert(
        encoded.targetType,
        encoded.value,
        previousEncoded?.value ?? null,
        beforeId,
        previousBeforeId,
      );
      if (mutation) {
        mutations.push(mutation);
        workingElements = replaceOrInsert(workingElements, element, beforeId);
      }
    } catch (cause) {
      // 건드리지 않은 글자나 획은 보낼 것이 없으므로, 보낼 수 없는 것이 원고에 있어도 다른 요소의 편집은 받는다. 손상된 참조는 그대로 알린다.
      const isReference = element.type !== "draw" && !isStudioCrdtPayloadSceneElementType(element.type);
      if (!isReference && unchangedOrderIds.has(element.id) && isSameStudioCrdtJson(previousById.get(element.id), element)) continue;
      if (cause instanceof OfflineReferenceRequiresOnlineError) rejections.add("offline-reference-requires-online");
      unsupported.push(refusal(element.id, cause, "오프라인 제안으로 변환하지 못했어요."));
    }
  }

  for (let index = 0; index < previous.elements.length; index += 1) {
    const element = previous.elements[index]!;
    if (nextById.has(element.id) || blockedIds.has(element.id)) continue;
    try {
      const encoded = canonicalElementInput(previous.id, element);
      mutations.push(preparedDelete(
        encoded.targetType,
        encoded.value,
        nextElementId(workingElements, workingElements.findIndex((candidate) => candidate.id === element.id), encoded.targetType),
      ));
      workingElements = workingElements.filter((candidate) => candidate.id !== element.id);
    } catch (cause) {
      if (cause instanceof OfflineReferenceRequiresOnlineError) rejections.add("offline-reference-requires-online");
      unsupported.push(refusal(element.id, cause, "오프라인 삭제 제안을 만들지 못했어요."));
    }
  }
  return mutations;
}

function planGroupMutations(
  previous: PageState,
  next: PageState,
  unsupported: string[],
): StudioOfflinePreparedMutation[] {
  const mutations: StudioOfflinePreparedMutation[] = [];
  const previousGroups = previous.groups ?? [];
  const nextGroups = next.groups ?? [];
  const previousById = new Map(previousGroups.map((group) => [group.id, group]));
  const nextById = new Map(nextGroups.map((group) => [group.id, group]));
  const previousCommonOrder = previousGroups
    .map((group) => group.id)
    .filter((id) => nextById.has(id));
  const nextCommonOrder = nextGroups
    .map((group) => group.id)
    .filter((id) => previousById.has(id));
  if (stableStudioOfflineBranchJson(previousCommonOrder)
    !== stableStudioOfflineBranchJson(nextCommonOrder)) {
    unsupported.push(`${next.id}: 레이어 그룹 순서 변경은 온라인 정본 연결이 필요해요.`);
  }

  for (const group of nextGroups) {
    const previousGroup = previousById.get(group.id);
    // 접은 상태는 편집기마다 따로 두고 보내지 않는다.
    if (previousGroup && isSameStudioCrdtJson({ ...previousGroup, collapsed: null }, { ...group, collapsed: null })) continue;
    try {
      const value = studioLayerGroupToCrdtGroup(next.id, group);
      const previousValue = previousGroup
        ? studioLayerGroupToCrdtGroup(previous.id, previousGroup)
        : null;
      const mutation = preparedUpsert("layer-group", value, previousValue, null, null);
      if (mutation) mutations.push(mutation);
    } catch (cause) {
      unsupported.push(refusal(group.id, cause, "오프라인 제안으로 변환하지 못했어요."));
    }
  }
  for (const group of previousGroups) {
    if (nextById.has(group.id)) continue;
    try {
      mutations.push(preparedDelete(
        "layer-group",
        studioLayerGroupToCrdtGroup(previous.id, group),
        null,
      ));
    } catch (cause) {
      unsupported.push(refusal(group.id, cause, "오프라인 삭제 제안을 만들지 못했어요."));
    }
  }
  return mutations;
}

function crossPageElementIds(
  previousPages: readonly PageState[],
  nextPages: readonly PageState[],
): Set<string> {
  const previousPageByElementId = new Map<string, string>();
  for (const page of previousPages) {
    for (const element of page.elements) previousPageByElementId.set(element.id, page.id);
  }
  const moved = new Set<string>();
  for (const page of nextPages) {
    for (const element of page.elements) {
      const previousPageId = previousPageByElementId.get(element.id);
      if (previousPageId && previousPageId !== page.id) moved.add(element.id);
    }
  }
  return moved;
}

export function planStudioOfflineSceneTransition(
  previousPages: readonly PageState[],
  nextPages: readonly PageState[],
): StudioOfflineSceneTransitionPlan {
  const previousById = new Map(previousPages.map((page) => [page.id, page]));
  const unsupported: string[] = [];
  const rejections = new Set<import("../../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionCode>();
  const mutations: StudioOfflinePreparedMutation[] = [];
  const movedIds = crossPageElementIds(previousPages, nextPages);
  let pageSettingsChanged = false;
  const previousPageOrder = previousPages.map((page) => page.id);
  const nextPageOrder = nextPages.map((page) => page.id);
  if (
    previousPageOrder.length === nextPageOrder.length
    && previousPageOrder.every((id) => nextPageOrder.includes(id))
    && stableStudioOfflineBranchJson(previousPageOrder)
      !== stableStudioOfflineBranchJson(nextPageOrder)
  ) {
    unsupported.push("페이지 순서 변경은 온라인 정본 연결이 필요해요.");
  }
  for (const id of movedIds) {
    unsupported.push(`${id}: 페이지 간 요소 이동은 온라인 정본 연결이 필요해요.`);
  }

  for (const page of nextPages) {
    const previous = previousById.get(page.id);
    if (!previous) {
      unsupported.push(`${page.id}: 새 페이지는 온라인 정본 연결 후 추가해 주세요.`);
      continue;
    }
    if (previous === page) continue;
    if (
      stableStudioOfflineBranchJson({
        bg: previous.bg,
        bgGrad: previous.bgGrad,
        canvasH: previous.canvasH,
        canvasW: previous.canvasW ?? null,
      }) !== stableStudioOfflineBranchJson({
        bg: page.bg,
        bgGrad: page.bgGrad,
        canvasH: page.canvasH,
        canvasW: page.canvasW ?? null,
      })
    ) {
      unsupported.push(`${page.id}: 페이지 배경·크기 변경은 온라인 정본 연결이 필요해요.`);
    }
    if (stableStudioOfflineBranchJson(previous.layerComps ?? [])
      !== stableStudioOfflineBranchJson(page.layerComps ?? [])) {
      unsupported.push(`${page.id}: 레이어 보기 변경은 온라인 정본 연결이 필요해요.`);
    }
    // 나머지 페이지 설정도 오프라인 변경으로 저장할 수 없다. 말없이 받으면 공유본의 옛 값으로 되돌아가거나, 이 화면에만 남고 보내지지 않는다.
    const { bg, bgGrad, canvasH, canvasW, layerComps } = previous;
    if (!hasSameStudioCrdtPageMetadata(previous, { ...page, bg, bgGrad, canvasH, canvasW, layerComps }, isSameStudioCrdtJson)) pageSettingsChanged = true;
    mutations.push(...planElementMutations(previous, page, movedIds, unsupported, rejections));
    mutations.push(...planGroupMutations(previous, page, unsupported));
  }
  for (const page of previousPages) {
    if (!nextPages.some((candidate) => candidate.id === page.id)) {
      unsupported.push(`${page.id}: 페이지 삭제는 온라인 정본 연결이 필요해요.`);
    }
  }
  if (pageSettingsChanged) {
    unsupported.push(translateBilingualPair("studio.offlineBranch",
      "서버에 연결되지 않은 동안에는 페이지 설정(이름, 메모, 색보정, 자, 안내선 등)을 바꿀 수 없어요. 연결되면 다시 바꿔 주세요.",
      "Page settings (name, notes, color adjustment, rulers, guides and so on) can't be changed without a server connection. Try again once you're connected."));
  }
  return { mutations, unsupported, ...(rejections.size > 0 ? { rejectionCodes: [...rejections] } : {}) };
}

function clonePages(pages: readonly PageState[]): PageState[] {
  return pages.map((page) => ({
    ...page,
    elements: [...page.elements],
    ...(page.groups ? { groups: [...page.groups] } : {}),
  }));
}

function replaceOrInsert<T extends { id: string }>(
  values: readonly T[],
  value: T,
  beforeId: string | null,
): T[] {
  const next = [...values];
  const existingIndex = next.findIndex((candidate) => candidate.id === value.id);
  if (existingIndex >= 0) next.splice(existingIndex, 1);
  const beforeIndex = beforeId
    ? next.findIndex((candidate) => candidate.id === beforeId)
    : -1;
  next.splice(beforeIndex >= 0 ? beforeIndex : next.length, 0, value);
  return next;
}

function recordForPayload(
  operation: StudioOfflineBranchOperation,
  payload: StudioOfflineBranchCanonicalInput,
): StudioCrdtStrokeRecord | StudioCrdtSceneElementRecord | StudioCrdtLayerGroupRecord {
  if (operation.targetType === "stroke") {
    return {
      ...(payload as StudioCrdtStrokeInput),
      status: "finalized",
      deleted: false,
      orderIndex: 0,
    };
  }
  if (operation.targetType === "scene-element") {
    return {
      ...(payload as StudioCrdtSceneElementInput),
      deleted: false,
      orderIndex: 0,
    };
  }
  return { ...(payload as StudioCrdtLayerGroupInput), deleted: false };
}

function materializePayload(
  page: PageState,
  operation: StudioOfflineBranchOperation,
  payloadBytes: Uint8Array,
  beforeId: string | null,
): void {
  const envelope = decodeStudioOfflineBranchPayload(payloadBytes, operation.targetType);
  const record = recordForPayload(operation, envelope.value);
  if (operation.targetType === "stroke") {
    const element = studioCrdtStrokeToDrawElement(record as StudioCrdtStrokeRecord) as El;
    page.elements = replaceOrInsert(page.elements, element, beforeId);
    return;
  }
  if (operation.targetType === "scene-element") {
    const source = page.elements.find((element) => element.id === operation.targetId);
    const element = studioCrdtElementToSceneElement(
      record as StudioCrdtSceneElementRecord,
      source,
    ) as El;
    page.elements = replaceOrInsert(page.elements, element, beforeId);
    return;
  }
  const previous = (page.groups ?? []).find((group) => group.id === operation.targetId);
  const group = studioCrdtGroupToLayerGroup(
    record as StudioCrdtLayerGroupRecord,
    previous?.collapsed,
  ) as LayerGroup;
  page.groups = replaceOrInsert(page.groups ?? [], group, beforeId);
}

export function projectStudioOfflineBranchOperation(
  pages: readonly PageState[],
  operation: StudioOfflineBranchOperation,
  payloadBytes: Uint8Array | null,
): PageState[] {
  const next = clonePages(pages);
  const pageIndex = next.findIndex((page) => page.id === operation.pageId);
  if (pageIndex < 0) throw new Error("offline branch target page is missing");
  const page = next[pageIndex]!;
  if (operation.action === "delete") {
    if (operation.targetType === "layer-group") {
      page.groups = (page.groups ?? []).filter((group) => group.id !== operation.targetId);
    } else {
      page.elements = page.elements.filter((element) => element.id !== operation.targetId);
    }
    return next;
  }
  if (!payloadBytes) throw new Error("offline branch upsert payload is missing");
  materializePayload(page, operation, payloadBytes, operation.beforeId);
  return next;
}

export function revertStudioOfflineBranchOperation(
  pages: readonly PageState[],
  operation: StudioOfflineBranchOperation,
  previousPayloadBytes: Uint8Array | null,
): PageState[] {
  const next = clonePages(pages);
  const pageIndex = next.findIndex((page) => page.id === operation.pageId);
  if (pageIndex < 0) throw new Error("offline branch target page is missing");
  const page = next[pageIndex]!;
  if (operation.expectedFingerprint === null) {
    if (operation.targetType === "layer-group") {
      page.groups = (page.groups ?? []).filter((group) => group.id !== operation.targetId);
    } else {
      page.elements = page.elements.filter((element) => element.id !== operation.targetId);
    }
    return next;
  }
  if (!previousPayloadBytes) {
    throw new Error("offline branch previous payload is missing");
  }
  materializePayload(page, operation, previousPayloadBytes, operation.previousBeforeId);
  return next;
}

export function currentStudioOfflineBranchFingerprint(
  pages: readonly PageState[],
  operation: StudioOfflineBranchOperation,
): string | null {
  const page = pages.find((candidate) => candidate.id === operation.pageId);
  if (!page) return null;
  if (operation.targetType === "layer-group") {
    const group = (page.groups ?? []).find((candidate) => candidate.id === operation.targetId);
    return group
      ? stateFingerprint(studioLayerGroupToCrdtGroup(page.id, group), null)
      : null;
  }
  const index = page.elements.findIndex((candidate) => candidate.id === operation.targetId);
  if (index < 0) return null;
  const element = page.elements[index]!;
  try {
    const encoded = canonicalElementInput(page.id, element);
    if (encoded.targetType !== operation.targetType) return null;
    return stateFingerprint(
      encoded.value,
      nextElementId(page.elements, index, encoded.targetType),
    );
  } catch {
    return null;
  }
}

export function applyStudioOfflineBranchOperationToYjs(
  document: StudioCrdtDocument,
  operation: StudioOfflineBranchOperation,
  payloadBytes: Uint8Array | null,
): void {
  if (operation.action === "delete") {
    if (operation.targetType === "stroke") document.deleteStroke(operation.targetId);
    else if (operation.targetType === "scene-element") {
      document.deleteSceneElement(operation.targetId);
    } else document.deleteLayerGroup(operation.pageId, operation.targetId);
    return;
  }
  if (!payloadBytes) throw new Error("offline branch upsert payload is missing");
  const { value } = decodeStudioOfflineBranchPayload(payloadBytes, operation.targetType);
  if (operation.targetType === "stroke") {
    document.upsertStroke(value as StudioCrdtStrokeInput, {
      beforeStrokeId: operation.beforeId,
      resurrect: true,
      status: "finalized",
    });
    return;
  }
  if (operation.targetType === "scene-element") {
    document.upsertSceneElement(value as StudioCrdtSceneElementInput, {
      beforeElementId: operation.beforeId,
      resurrect: true,
    });
    return;
  }
  document.upsertLayerGroup(value as StudioCrdtLayerGroupInput, { resurrect: true });
}

export function describeStudioOfflinePreparedMutation(
  mutation: StudioOfflinePreparedMutation,
): string {
  return stableStudioOfflineBranchJson({
    targetType: mutation.targetType,
    action: mutation.action,
    targetId: mutation.targetId,
    pageId: mutation.pageId,
    expectedFingerprint: mutation.expectedFingerprint,
    resultFingerprint: mutation.resultFingerprint,
  });
}

/** 사용자 선택의 결과를 현재 공유 원고에 대조해 새 proposal의 기준을 만든다. */
export function prepareStudioOfflineBranchReapplication(
  canonicalPages: readonly PageState[],
  operation: StudioOfflineBranchOperation,
  payloadBytes: Uint8Array | null,
): StudioOfflinePreparedMutation | null {
  if (!canonicalPages.some((page) => page.id === operation.pageId)) {
    throw new Error("공유 원고에서 페이지가 삭제됐어요.");
  }
  if (operation.action === "upsert") {
    if (!payloadBytes) throw new Error("내 변경 자료를 찾지 못했어요.");
    const envelope = decodeStudioOfflineBranchPayload(payloadBytes, operation.targetType);
    if (envelope.value.id !== operation.targetId || envelope.value.pageId !== operation.pageId
      || stateFingerprint(envelope.value, operation.beforeId) !== operation.resultFingerprint) {
      throw new Error("내 변경의 대상과 내용이 보관 기록과 일치하지 않아요.");
    }
  }
  const desired = projectStudioOfflineBranchOperation(canonicalPages, operation, payloadBytes);
  const plan = planStudioOfflineSceneTransition(canonicalPages, desired);
  if (plan.unsupported.length > 0) throw new Error(plan.unsupported.join("\n"));
  return plan.mutations.find((mutation) => mutation.targetType === operation.targetType
    && mutation.targetId === operation.targetId && mutation.pageId === operation.pageId) ?? null;
}
