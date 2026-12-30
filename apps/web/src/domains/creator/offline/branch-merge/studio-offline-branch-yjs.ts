import { decodeStudioOfflineBranchYjsDocument, encodeStudioOfflineBranchYjsDocument, studioOfflineBranchSemanticDigest } from "./studio-offline-branch-yjs-codec";

import {
  STUDIO_OFFLINE_BRANCH_LIMITS,
  STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION,
  isStudioOfflineBranchIdentifier,
  parseStudioOfflineBranchOperation,
  type StudioOfflineBranchConflict,
  type StudioOfflineBranchDocument,
  type StudioOfflineBranchMetadata,
  type StudioOfflineBranchOperation,
  type StudioOfflineBranchReceipt,
  type StudioOfflineBranchResolution,
  type StudioOfflineBranchSnapshot,
} from "./studio-offline-branch-contract";
import {
  assertStudioOfflineBranchResolutions,
  sameStudioOfflineBranchResolutionMeaning as sameResolutionMeaning,
  validStudioOfflineBranchReplacement as validReplacement,
  validStudioOfflineBranchResolution as validResolution,
} from "./studio-offline-branch-resolution-validation";

export interface CreateStudioOfflineBranchInput {
  readonly id: string;
  readonly workId: string;
  readonly scope: string;
  readonly actorId: string;
  readonly baseRevision?: string | null;
  readonly createdAt: number;
}

export interface StudioOfflineBranchImportResult {
  readonly changed: boolean;
  readonly replyNeeded: boolean;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertMetadata(value: unknown): asserts value is StudioOfflineBranchMetadata {
  if (!record(value)) throw new Error("offline branch metadata is missing");
  if (
    !isStudioOfflineBranchIdentifier(value.id)
    || !isStudioOfflineBranchIdentifier(value.workId)
    || !isStudioOfflineBranchIdentifier(value.scope)
    || !isStudioOfflineBranchIdentifier(value.actorId)
    || !Number.isSafeInteger(value.epoch)
    || Number(value.epoch) < 1
    || !(value.baseRevision === null || isStudioOfflineBranchIdentifier(value.baseRevision))
    || !Number.isSafeInteger(value.createdAt)
    || !Number.isSafeInteger(value.updatedAt)
    || Number(value.createdAt) < 0
    || Number(value.updatedAt) < Number(value.createdAt)
    || !["editing", "syncing", "conflicted", "merged"].includes(String(value.state))
  ) throw new Error("offline branch metadata is invalid");
}

function validReceipt(value: unknown, operationId: string): value is StudioOfflineBranchReceipt {
  if (!record(value) || value.operationId !== operationId) return false;
  if (
    (value.state !== "canonical-local" && value.state !== "server")
    || !isStudioOfflineBranchIdentifier(value.yjsUpdateId)
    || !Number.isSafeInteger(value.appliedAt)
    || Number(value.appliedAt) < 0
  ) return false;
  if (value.state === "canonical-local") return value.serverSequence === null;
  return typeof value.serverSequence === "string"
    && /^[0-9]+$/u.test(value.serverSequence);
}

function validConflict(value: unknown, operationId: string): value is StudioOfflineBranchConflict {
  if (!record(value) || value.operationId !== operationId) return false;
  return [
    "target-changed",
    "target-missing",
    "target-exists",
    "payload-missing",
    "payload-corrupt",
    "unsupported",
  ].includes(String(value.code))
    && typeof value.message === "string"
    && value.message.length > 0
    && value.message.length <= STUDIO_OFFLINE_BRANCH_LIMITS.maxMessageLength
    && Number.isSafeInteger(value.detectedAt)
    && Number(value.detectedAt) >= 0;
}

function validateDocument(value: unknown): StudioOfflineBranchDocument {
  if (!record(value) || value.schemaVersion !== STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION
    || !record(value.resolutions)) throw new Error("offline branch schema version or resolutions are invalid");
  const source = value as StudioOfflineBranchDocument;
  assertMetadata(source.branch);
  if (
    !record(source.operations)
    || !record(source.dedupe)
    || !record(source.receipts)
    || !record(source.conflicts)
  ) throw new Error("offline branch document roots are invalid");

  const doc = cloneDocument(source);
  const operations = Object.entries(doc.operations);
  if (operations.length > STUDIO_OFFLINE_BRANCH_LIMITS.maxOperations) {
    throw new Error("offline branch operation budget is exceeded");
  }
  for (const [id, candidate] of operations) {
    const operation = parseStudioOfflineBranchOperation(candidate);
    if (!operation || operation.id !== id || doc.dedupe[operation.dedupeKey] !== id) {
      throw new Error("offline branch operation is invalid");
    }
  }

  const dedupeEntries = Object.entries(doc.dedupe);
  for (const [key, operationId] of dedupeEntries) {
    if (
      !isStudioOfflineBranchIdentifier(key)
      || !isStudioOfflineBranchIdentifier(operationId)
      || doc.operations[operationId]?.dedupeKey !== key
    ) throw new Error("offline branch dedupe index is invalid");
  }

  const receiptEntries = Object.entries(doc.receipts);
  for (const [operationId, receipt] of receiptEntries) {
    if (!doc.operations[operationId] || !validReceipt(receipt, operationId)) {
      throw new Error("offline branch receipt is invalid");
    }
  }

  const conflictEntries = Object.entries(doc.conflicts);
  for (const [operationId, conflict] of conflictEntries) {
    if (
      !doc.operations[operationId]
      || doc.receipts[operationId]?.state === "server"
      || doc.resolutions?.[operationId] !== undefined
      || !validConflict(conflict, operationId)
    ) throw new Error("offline branch conflict is invalid");
  }

  assertStudioOfflineBranchResolutions(doc);
  return doc;
}

// The legacy schema is never interpreted or upgraded here. New documents use
// the Yjs-only namespace and a single immutable snapshot update.
function cloneDocument(doc: StudioOfflineBranchDocument): StudioOfflineBranchDocument {
  const copy = structuredClone(doc);
  return {
    ...copy,
    operations: Object.assign(Object.create(null), copy.operations),
    dedupe: Object.assign(Object.create(null), copy.dedupe),
    receipts: Object.assign(Object.create(null), copy.receipts),
    conflicts: Object.assign(Object.create(null), copy.conflicts),
    resolutions: Object.assign(Object.create(null), copy.resolutions),
  };
}

function initialDocument(input: CreateStudioOfflineBranchInput): StudioOfflineBranchDocument {
  for (const value of [input.id, input.workId, input.scope, input.actorId]) {
    if (!isStudioOfflineBranchIdentifier(value)) {
      throw new Error("offline branch identity is invalid");
    }
  }
  if (!Number.isSafeInteger(input.createdAt) || input.createdAt < 0) {
    throw new Error("offline branch creation time is invalid");
  }
  return {
    schemaVersion: STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION,
    branch: {
      id: input.id,
      workId: input.workId,
      scope: input.scope,
      actorId: input.actorId,
      epoch: 1,
      baseRevision: input.baseRevision ?? null,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
      state: "editing",
    },
    operations: {},
    dedupe: {},
    receipts: {},
    conflicts: {},
    resolutions: {},
  };
}

function sameOperation(
  left: StudioOfflineBranchOperation,
  right: StudioOfflineBranchOperation,
  includeIdentity: boolean,
): boolean {
  return (!includeIdentity || (
    left.id === right.id
    && left.actorId === right.actorId
    && left.createdAt === right.createdAt
  ))
    && left.version === right.version
    && left.dedupeKey === right.dedupeKey
    && left.targetType === right.targetType
    && left.action === right.action
    && left.targetId === right.targetId
    && left.pageId === right.pageId
    && left.layerId === right.layerId
    && left.beforeId === right.beforeId
    && left.previousBeforeId === right.previousBeforeId
    && left.expectedFingerprint === right.expectedFingerprint
    && left.resultFingerprint === right.resultFingerprint
    && left.payloadHash === right.payloadHash
    && left.payloadBytes === right.payloadBytes
    && left.previousPayloadHash === right.previousPayloadHash
    && left.previousPayloadBytes === right.previousPayloadBytes;
}

function receiptRank(receipt: StudioOfflineBranchReceipt | undefined): number {
  if (!receipt) return 0;
  return receipt.state === "server" ? 2 : 1;
}

function compareServerSequence(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left === null) return -1;
  if (right === null) return 1;
  const leftValue = BigInt(left);
  const rightValue = BigInt(right);
  return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
}

function preferredReceipt(
  current: StudioOfflineBranchReceipt | undefined,
  incoming: StudioOfflineBranchReceipt | undefined,
): StudioOfflineBranchReceipt | undefined {
  if (!incoming) return current;
  if (!current) return incoming;
  const rank = receiptRank(incoming) - receiptRank(current);
  if (rank !== 0) return rank > 0 ? incoming : current;
  const sequence = compareServerSequence(incoming.serverSequence, current.serverSequence);
  if (sequence !== 0) return sequence > 0 ? incoming : current;
  return incoming.appliedAt > current.appliedAt ? incoming : current;
}

function branchState(doc: StudioOfflineBranchDocument): StudioOfflineBranchMetadata["state"] {
  if (Object.keys(doc.conflicts).length > 0) return "conflicted";
  const operationIds = Object.keys(doc.operations).filter((id) => !doc.resolutions?.[id]);
  if (Object.keys(doc.operations).length > 0 && operationIds.length === 0) return "merged";
  if (operationIds.length === 0) return "editing";
  if (operationIds.every((id) => doc.receipts[id]?.state === "server")) return "merged";
  if (operationIds.some((id) => doc.receipts[id] !== undefined)) return "syncing";
  return "editing";
}

function sortedOperations(doc: StudioOfflineBranchDocument): StudioOfflineBranchOperation[] {
  return Object.values(doc.operations)
    .map((operation) => parseStudioOfflineBranchOperation(operation))
    .filter((operation): operation is StudioOfflineBranchOperation => operation !== null)
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

export class StudioOfflineBranchYjsEngine {
  private document: StudioOfflineBranchDocument;
  private bytes: Uint8Array;
  private readonly localActorId: string;
  private head: string;
  private closed = false;

  private assertOpen(): void {
    if (this.closed) throw new Error("offline branch engine is closed");
  }

  private change(mutate: (draft: StudioOfflineBranchDocument) => void): void {
    this.assertOpen();
    const next = cloneDocument(this.document);
    mutate(next);
    const validated = validateDocument(next);
    const head = studioOfflineBranchSemanticDigest(validated);
    if (head === this.head) return;
    const bytes = encodeStudioOfflineBranchYjsDocument(validated);
    this.document = validated;
    this.bytes = bytes;
    this.head = head;
  }

  private constructor(document: StudioOfflineBranchDocument, localActorId: string, bytes?: Uint8Array) {
    const validated = validateDocument(document);
    if (!isStudioOfflineBranchIdentifier(localActorId)) throw new Error("offline branch local actor is invalid");
    this.document = validated;
    this.head = studioOfflineBranchSemanticDigest(validated);
    this.localActorId = localActorId;
    this.bytes = bytes ? Uint8Array.from(bytes) : encodeStudioOfflineBranchYjsDocument(this.document);
  }

  static create(input: CreateStudioOfflineBranchInput): StudioOfflineBranchYjsEngine {
    return new StudioOfflineBranchYjsEngine(initialDocument(input), input.actorId);
  }

  static load(
    bytes: Uint8Array,
    expected: Pick<CreateStudioOfflineBranchInput, "workId" | "scope" | "actorId">,
  ): StudioOfflineBranchYjsEngine {
    const document = validateDocument(decodeStudioOfflineBranchYjsDocument(bytes));
    if (document.branch.workId !== expected.workId || document.branch.scope !== expected.scope) {
      throw new Error("offline branch document belongs to another work or user scope");
    }
    return new StudioOfflineBranchYjsEngine(document, expected.actorId, bytes);
  }

  append(operations: readonly StudioOfflineBranchOperation[], updatedAt: number): number {
    if (!Number.isSafeInteger(updatedAt) || updatedAt < this.document.branch.updatedAt) {
      throw new Error("offline branch update time is invalid");
    }
    this.assertOpen();
    const accepted: StudioOfflineBranchOperation[] = [];
    const byId = new Map(Object.entries(this.document.operations));
    const byDedupe = new Map(Object.entries(this.document.dedupe));
    for (const candidate of operations) {
      const parsed = parseStudioOfflineBranchOperation(candidate);
      if (!parsed || parsed.actorId !== this.localActorId) {
        throw new Error("offline branch operation is invalid for this local actor");
      }
      const existingById = byId.get(parsed.id);
      if (existingById) {
        if (!sameOperation(existingById, parsed, true)) {
          throw new Error("offline branch operation id collision");
        }
        continue;
      }
      const existingDedupeId = byDedupe.get(parsed.dedupeKey);
      if (existingDedupeId) {
        const existing = byId.get(existingDedupeId);
        if (!existing || !sameOperation(existing, parsed, false)) {
          throw new Error("offline branch semantic dedupe collision");
        }
        continue;
      }
      accepted.push(parsed);
      byId.set(parsed.id, parsed);
      byDedupe.set(parsed.dedupeKey, parsed.id);
    }
    if (accepted.length === 0) return 0;
    if (
      Object.keys(this.document.operations).length + accepted.length
      > STUDIO_OFFLINE_BRANCH_LIMITS.maxOperations
    ) throw new Error("offline branch operation budget is exceeded");

    this.change((draft) => {
      for (const operation of accepted) {
        draft.operations[operation.id] = operation;
        draft.dedupe[operation.dedupeKey] = operation.id;
        delete draft.conflicts[operation.id];
      }
      draft.branch.updatedAt = updatedAt;
      draft.branch.state = branchState(draft as StudioOfflineBranchDocument);
    });
    return accepted.length;
  }

  recordReceipts(
    receipts: readonly StudioOfflineBranchReceipt[],
    updatedAt: number,
  ): void {
    this.assertOpen();
    if (receipts.length === 0) return;
    for (const receipt of receipts) {
      if (this.document.resolutions?.[receipt.operationId]) {
        throw new Error("이미 처리한 오프라인 변경에 정본 수신 확인을 추가할 수 없어요. 원본 변경은 보존돼 있어요.");
      }
      if (!this.document.operations[receipt.operationId]
        || !validReceipt(receipt, receipt.operationId)) {
        throw new Error("offline branch receipt cannot be attached");
      }
    }
    this.change((draft) => {
      for (const receipt of receipts) {
        const selected = preferredReceipt(draft.receipts[receipt.operationId], receipt);
        if (selected) draft.receipts[receipt.operationId] = selected;
        if (selected?.state === "server") delete draft.conflicts[receipt.operationId];
      }
      draft.branch.updatedAt = Math.max(draft.branch.updatedAt, updatedAt);
      draft.branch.state = branchState(draft as StudioOfflineBranchDocument);
    });
  }

  recordConflicts(
    conflicts: readonly StudioOfflineBranchConflict[],
    updatedAt: number,
  ): void {
    this.assertOpen();
    if (conflicts.length === 0) return;
    for (const conflict of conflicts) {
      if (!this.document.operations[conflict.operationId] || !validConflict(conflict, conflict.operationId)) {
        throw new Error("offline branch conflict cannot be attached");
      }
    }
    this.change((draft) => {
      for (const conflict of conflicts) {
        if (this.document.receipts[conflict.operationId]?.state === "server") continue;
        if (this.document.resolutions?.[conflict.operationId]) continue;
        const current = draft.conflicts[conflict.operationId];
        if (!current || conflict.detectedAt >= current.detectedAt) {
          draft.conflicts[conflict.operationId] = conflict;
        }
      }
      draft.branch.updatedAt = Math.max(draft.branch.updatedAt, updatedAt);
      draft.branch.state = branchState(draft as StudioOfflineBranchDocument);
    });
  }

  resolveConflict(
    resolution: StudioOfflineBranchResolution,
    replacement: StudioOfflineBranchOperation | null,
    updatedAt: number,
  ): StudioOfflineBranchSnapshot {
    this.assertOpen();
    const original = this.document.operations[resolution.operationId];
    if (!original || !validResolution(resolution, original.id)
      || original.actorId !== this.localActorId || resolution.actorId !== this.localActorId
      || !Number.isSafeInteger(updatedAt) || updatedAt < 0
      || resolution.resolvedAt < original.createdAt || resolution.resolvedAt > updatedAt) {
      throw new Error("충돌 처리 요청의 사용자 또는 시각 정보가 올바르지 않아요.");
    }
    const existing = this.document.resolutions?.[original.id];
    if (existing) {
      if (existing.action !== resolution.action) {
        throw new Error("이미 저장된 선택과 다른 요청이에요. 현재 기기의 선택과 원본 변경을 그대로 보존했어요.");
      }
      return this.snapshot();
    }
    if (!this.document.conflicts[original.id] || this.document.receipts[original.id]
      || updatedAt < this.document.branch.updatedAt) {
      throw new Error("이미 정본에 전달됐거나 더 이상 유효하지 않은 충돌이에요. 원본 변경을 그대로 보존했어요.");
    }
    const parsed = replacement === null ? null : parseStudioOfflineBranchOperation(replacement);
    if (resolution.action === "keep-canonical") {
      if (replacement !== null) throw new Error("정본 유지 선택에는 새 재적용 작업을 함께 보관할 수 없어요.");
    } else if (!parsed || parsed.id !== resolution.replacementOperationId
      || !validReplacement(original, parsed) || parsed.createdAt > updatedAt
      || this.document.operations[parsed.id] || this.document.dedupe[parsed.dedupeKey]) {
      throw new Error("재적용 작업의 대상 또는 결과가 원본 변경과 일치하지 않아요.");
    }
    if (parsed && Object.keys(this.document.operations).length >= STUDIO_OFFLINE_BRANCH_LIMITS.maxOperations) {
      throw new Error("오프라인 작업 보관 한도를 초과해 재적용하지 못했어요. 원본 변경은 보존돼 있어요.");
    }
    this.change((draft) => {
      if (parsed) {
        draft.operations[parsed.id] = parsed;
        draft.dedupe[parsed.dedupeKey] = parsed.id;
      }
      draft.resolutions ??= {};
      draft.resolutions[original.id] = resolution;
      delete draft.conflicts[original.id];
      draft.branch.updatedAt = updatedAt;
      draft.branch.state = branchState(draft as StudioOfflineBranchDocument);
    });
    return this.snapshot();
  }

  importDocument(bytes: Uint8Array, updatedAt: number): StudioOfflineBranchImportResult {
    if (
      !(bytes instanceof Uint8Array)
      || bytes.byteLength === 0
      || bytes.byteLength > STUDIO_OFFLINE_BRANCH_LIMITS.maxDocumentBytes
      || !Number.isSafeInteger(updatedAt)
      || updatedAt < 0
    ) throw new Error("offline branch peer document is invalid");
    this.assertOpen();
    const remote = validateDocument(decodeStudioOfflineBranchYjsDocument(bytes));
    if (
      remote.branch.workId !== this.document.branch.workId
      || remote.branch.scope !== this.document.branch.scope
    ) throw new Error("offline branch peer document crossed its work or user scope");

    const remoteOperations = sortedOperations(remote);
    const remoteByDedupe = new Map(remoteOperations.map((operation) => [operation.dedupeKey, operation]));
    let replyNeeded = false;
    for (const local of sortedOperations(this.document)) {
      const peer = remoteByDedupe.get(local.dedupeKey);
      if (!peer || !sameOperation(local, peer, false)) {
        replyNeeded = true;
        break;
      }
      const localReceipt = this.document.receipts[local.id];
      const peerReceipt = remote.receipts[peer.id];
      const localResolution = this.document.resolutions?.[local.id];
      const peerResolution = remote.resolutions?.[peer.id];
      if (localResolution && !peerResolution) {
        replyNeeded = true;
        break;
      }
      if (preferredReceipt(peerReceipt, localReceipt) === localReceipt && localReceipt !== peerReceipt) {
        replyNeeded = true;
        break;
      }
      if (
        this.document.conflicts[local.id]
        && !remote.conflicts[peer.id]
        && localReceipt?.state !== "server"
      ) {
        replyNeeded = true;
        break;
      }
    }

    const accepted: StudioOfflineBranchOperation[] = [];
    const idMap = new Map<string, string>();
    for (const operation of remoteOperations) {
      const existingById = this.document.operations[operation.id];
      if (existingById) {
        if (!sameOperation(existingById, operation, true)) {
          throw new Error("offline branch peer operation id collision");
        }
        idMap.set(operation.id, existingById.id);
        continue;
      }
      const existingDedupeId = this.document.dedupe[operation.dedupeKey];
      if (existingDedupeId) {
        const existing = this.document.operations[existingDedupeId];
        if (!existing || !sameOperation(existing, operation, false)) {
          throw new Error("offline branch peer semantic dedupe collision");
        }
        idMap.set(operation.id, existing.id);
        continue;
      }
      accepted.push(operation);
      idMap.set(operation.id, operation.id);
    }
    if (
      Object.keys(this.document.operations).length + accepted.length
      > STUDIO_OFFLINE_BRANCH_LIMITS.maxOperations
    ) throw new Error("offline branch operation budget is exceeded");

    // 모든 결정을 먼저 검증한다. 경합을 발견하면 replacement를 포함한 어떤 피어 작업도 반영하지 않는다.
    const resolutionUpdates: StudioOfflineBranchResolution[] = [];
    const selectedResolutions = new Map(Object.entries(this.document.resolutions ?? {}));
    const mergedOperations = new Map(Object.entries(this.document.operations));
    for (const operation of accepted) mergedOperations.set(operation.id, operation);
    for (const resolution of Object.values(remote.resolutions ?? {})) {
      const operationId = idMap.get(resolution.operationId);
      const replacementOperationId = resolution.replacementOperationId
        ? idMap.get(resolution.replacementOperationId)
        : null;
      if (!operationId || (resolution.replacementOperationId && !replacementOperationId)) {
        throw new Error("다른 기기의 충돌 처리 기록이 올바른 원본 작업을 가리키지 않아요.");
      }
      const mapped: StudioOfflineBranchResolution = {
        ...resolution,
        operationId,
        replacementOperationId: replacementOperationId ?? null,
      };
      const original = mergedOperations.get(operationId);
      if (!original || original.actorId !== mapped.actorId || this.document.receipts[operationId]) {
        throw new Error("다른 기기의 충돌 처리 기록이 사용자 또는 정본 수신 확인 경계와 일치하지 않아요. 현재 기기의 선택과 원본 변경을 그대로 보존했어요.");
      }
      const current = selectedResolutions.get(operationId);
      if (current && !sameResolutionMeaning(current, mapped)) {
        throw new Error("두 기기의 충돌 처리 선택이 달라요. 현재 기기의 선택과 원본 변경을 그대로 보존했으며 다른 기기의 변경도 부분 반영하지 않았어요.");
      }
      if (!current) {
        resolutionUpdates.push(mapped);
        selectedResolutions.set(operationId, mapped);
      }
    }

    const receiptUpdates: StudioOfflineBranchReceipt[] = [];
    const conflictUpdates: StudioOfflineBranchConflict[] = [];
    for (const operation of remoteOperations) {
      const localId = idMap.get(operation.id)!;
      const incomingReceipt = remote.receipts[operation.id];
      if (incomingReceipt) {
        if (selectedResolutions.has(localId)) {
          throw new Error("다른 기기의 정본 수신 확인이 저장된 충돌 처리 선택과 충돌해요. 현재 기기의 선택과 원본 변경을 그대로 보존했어요.");
        }
        const mapped = { ...incomingReceipt, operationId: localId };
        const current = this.document.receipts[localId];
        const selected = preferredReceipt(current, mapped);
        if (selected === mapped && selected !== current) receiptUpdates.push(mapped);
      }
      const incomingConflict = remote.conflicts[operation.id];
      if (
        incomingConflict
        && !selectedResolutions.has(localId)
        && preferredReceipt(this.document.receipts[localId], incomingReceipt)?.state !== "server"
      ) {
        const mapped = { ...incomingConflict, operationId: localId };
        const current = this.document.conflicts[localId];
        if (!current || mapped.detectedAt > current.detectedAt) conflictUpdates.push(mapped);
      }
    }

    if (accepted.length === 0 && receiptUpdates.length === 0 && conflictUpdates.length === 0
      && resolutionUpdates.length === 0) {
      return { changed: false, replyNeeded };
    }
    let adoptedUpdatedAt = Math.max(this.document.branch.updatedAt, remote.branch.updatedAt, updatedAt);
    for (const operation of accepted) adoptedUpdatedAt = Math.max(adoptedUpdatedAt, operation.createdAt);
    for (const resolution of selectedResolutions.values()) {
      adoptedUpdatedAt = Math.max(adoptedUpdatedAt, resolution.resolvedAt);
    }
    this.change((draft) => {
      for (const operation of accepted) {
        draft.operations[operation.id] = operation;
        draft.dedupe[operation.dedupeKey] = operation.id;
      }
      for (const receipt of receiptUpdates) {
        draft.receipts[receipt.operationId] = receipt;
        if (receipt.state === "server") delete draft.conflicts[receipt.operationId];
      }
      for (const conflict of conflictUpdates) {
        if (draft.receipts[conflict.operationId]?.state !== "server"
          && !draft.resolutions?.[conflict.operationId]) {
          draft.conflicts[conflict.operationId] = conflict;
        }
      }
      for (const resolution of resolutionUpdates) {
        draft.resolutions ??= {};
        draft.resolutions[resolution.operationId] = resolution;
        delete draft.conflicts[resolution.operationId];
      }
      draft.branch.updatedAt = adoptedUpdatedAt;
      draft.branch.state = branchState(draft as StudioOfflineBranchDocument);
    });
    return { changed: true, replyNeeded };
  }

  snapshot(): StudioOfflineBranchSnapshot {
    this.assertOpen();
    return {
      branch: { ...this.document.branch },
      heads: [this.head],
      operations: sortedOperations(this.document),
      receipts: structuredClone(this.document.receipts),
      conflicts: structuredClone(this.document.conflicts),
      resolutions: structuredClone(this.document.resolutions ?? {}),
      documentBytes: this.bytes.byteLength,
    };
  }

  save(): Uint8Array {
    this.assertOpen();
    return Uint8Array.from(this.bytes);
  }

  close(): void {
    this.closed = true;
    this.bytes = new Uint8Array();
  }
}
