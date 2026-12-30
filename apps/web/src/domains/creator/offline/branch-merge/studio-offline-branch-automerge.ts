import { sha256HexPortable } from "@toonstudio/contracts/sha256-portable";
import * as Y from "yjs";

import {
  STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION,
  STUDIO_OFFLINE_BRANCH_LIMITS,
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

const ROOT_MAP_KEY = "studioOfflineBranch";
const METADATA_KEYS = [
  "id",
  "workId",
  "scope",
  "actorId",
  "epoch",
  "baseRevision",
  "createdAt",
  "updatedAt",
  "state",
] as const;

interface OfflineBranchYMaps {
  readonly root: Y.Map<unknown>;
  readonly branch: Y.Map<unknown>;
  readonly operations: Y.Map<StudioOfflineBranchOperation>;
  readonly dedupe: Y.Map<string>;
  readonly receipts: Y.Map<StudioOfflineBranchReceipt>;
  readonly conflicts: Y.Map<StudioOfflineBranchConflict>;
  readonly resolutions: Y.Map<StudioOfflineBranchResolution>;
}

export function initializeStudioOfflineBranchAutomerge(): Promise<void> {
  return Promise.resolve();
}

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

function ignoreLwwConflicts(): void {
  // Yjs Y.Map은 단일 승자 LWW 구조이므로 다중 값 충돌은 별도 검증 단계(importDocument·resolveConflict)에서 차단한다.
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function mapToRecord<T>(map: Y.Map<T>): Record<string, T> {
  const out = Object.create(null) as Record<string, T>;
  for (const [key, value] of map.entries()) {
    out[key] = value;
  }
  return out;
}

function requireChildMap<T>(root: Y.Map<unknown>, key: string): Y.Map<T> {
  const value = root.get(key);
  if (!(value instanceof Y.Map)) {
    throw new Error("offline branch document roots are invalid");
  }
  return value as Y.Map<T>;
}

function readMaps(yDoc: Y.Doc): OfflineBranchYMaps {
  if (yDoc.share.size !== 1 || !yDoc.share.has(ROOT_MAP_KEY)) {
    throw new Error("offline branch document roots are invalid");
  }
  const root = yDoc.getMap<unknown>(ROOT_MAP_KEY);
  const schemaVersion = root.get("schemaVersion");
  if (schemaVersion !== STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION) {
    throw new Error("offline branch schema version is unsupported");
  }
  if (!root.has("resolutions") || !(root.get("resolutions") instanceof Y.Map)) {
    throw new Error("오프라인 충돌 처리 지원 문서에 처리 기록이 없어요.");
  }
  return {
    root,
    branch: requireChildMap<unknown>(root, "branch"),
    operations: requireChildMap<StudioOfflineBranchOperation>(root, "operations"),
    dedupe: requireChildMap<string>(root, "dedupe"),
    receipts: requireChildMap<StudioOfflineBranchReceipt>(root, "receipts"),
    conflicts: requireChildMap<StudioOfflineBranchConflict>(root, "conflicts"),
    resolutions: requireChildMap<StudioOfflineBranchResolution>(root, "resolutions"),
  };
}

function readMetadata(branchMap: Y.Map<unknown>): StudioOfflineBranchMetadata {
  const raw = Object.create(null) as Record<string, unknown>;
  for (const key of METADATA_KEYS) {
    raw[key] = branchMap.get(key);
  }
  assertMetadata(raw);
  return raw;
}

function readDocument(yDoc: Y.Doc): {
  readonly maps: OfflineBranchYMaps;
  readonly doc: StudioOfflineBranchDocument;
} {
  const maps = readMaps(yDoc);
  const doc: StudioOfflineBranchDocument = {
    schemaVersion: STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION,
    branch: readMetadata(maps.branch),
    operations: mapToRecord(maps.operations),
    dedupe: mapToRecord(maps.dedupe),
    receipts: mapToRecord(maps.receipts),
    conflicts: mapToRecord(maps.conflicts),
    resolutions: mapToRecord(maps.resolutions),
  };
  return { maps, doc };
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

function assertDocumentStructure(doc: StudioOfflineBranchDocument): void {
  if (doc.schemaVersion !== STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION) {
    throw new Error("offline branch schema version is unsupported");
  }
  if (!record(doc.resolutions)) {
    throw new Error("오프라인 충돌 처리 지원 문서에 처리 기록이 없어요.");
  }
  assertMetadata(doc.branch);
  if (
    !record(doc.operations)
    || !record(doc.dedupe)
    || !record(doc.receipts)
    || !record(doc.conflicts)
  ) throw new Error("offline branch document roots are invalid");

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

  for (const [key, operationId] of Object.entries(doc.dedupe)) {
    if (
      !isStudioOfflineBranchIdentifier(key)
      || !isStudioOfflineBranchIdentifier(operationId)
      || doc.operations[operationId]?.dedupeKey !== key
    ) throw new Error("offline branch dedupe index is invalid");
  }

  for (const [operationId, receipt] of Object.entries(doc.receipts)) {
    if (!doc.operations[operationId] || !validReceipt(receipt, operationId)) {
      throw new Error("offline branch receipt is invalid");
    }
  }

  for (const [operationId, conflict] of Object.entries(doc.conflicts)) {
    if (
      !doc.operations[operationId]
      || doc.receipts[operationId]?.state === "server"
      || doc.resolutions[operationId] !== undefined
      || !validConflict(conflict, operationId)
    ) throw new Error("offline branch conflict is invalid");
  }

  assertStudioOfflineBranchResolutions(doc, ignoreLwwConflicts);
}

function assertAndEncodeDocument(yDoc: Y.Doc): {
  readonly doc: StudioOfflineBranchDocument;
  readonly bytes: Uint8Array;
} {
  if (yDoc.share.size !== 1 || !yDoc.share.has(ROOT_MAP_KEY)) {
    throw new Error("offline branch document roots are invalid");
  }
  const { doc } = readDocument(yDoc);
  assertDocumentStructure(doc);
  const bytes = Y.encodeStateAsUpdate(yDoc);
  if (bytes.byteLength === 0 || bytes.byteLength > STUDIO_OFFLINE_BRANCH_LIMITS.maxDocumentBytes) {
    throw new Error("offline branch document byte budget is exceeded");
  }
  return { doc, bytes };
}

function loadRawYDoc(bytes: Uint8Array): Y.Doc {
  const yDoc = new Y.Doc();
  try {
    Y.applyUpdate(yDoc, bytes);
    // yjs@13 V1 정본(gc: true) 인코딩 동일성으로 트레일링 가비지·비정본 스냅샷을 차단한다(향후 Yjs 업그레이드 시 왕복 호환 확인 필요).
    const reencoded = Y.encodeStateAsUpdate(yDoc);
    if (!sameBytes(reencoded, bytes)) {
      throw new Error("offline branch document encoding is invalid");
    }
    assertAndEncodeDocument(yDoc);
    return yDoc;
  } catch (cause) {
    yDoc.destroy();
    throw cause;
  }
}

function buildInitialYDoc(input: CreateStudioOfflineBranchInput): Y.Doc {
  for (const value of [input.id, input.workId, input.scope, input.actorId]) {
    if (!isStudioOfflineBranchIdentifier(value)) {
      throw new Error("offline branch identity is invalid");
    }
  }
  if (!Number.isSafeInteger(input.createdAt) || input.createdAt < 0) {
    throw new Error("offline branch creation time is invalid");
  }
  const yDoc = new Y.Doc();
  yDoc.transact(() => {
    const root = yDoc.getMap<unknown>(ROOT_MAP_KEY);
    const branch = new Y.Map<unknown>();
    branch.set("id", input.id);
    branch.set("workId", input.workId);
    branch.set("scope", input.scope);
    branch.set("actorId", input.actorId);
    branch.set("epoch", 1);
    branch.set("baseRevision", input.baseRevision ?? null);
    branch.set("createdAt", input.createdAt);
    branch.set("updatedAt", input.createdAt);
    branch.set("state", "editing");
    root.set("schemaVersion", STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION);
    root.set("branch", branch);
    root.set("operations", new Y.Map<StudioOfflineBranchOperation>());
    root.set("dedupe", new Y.Map<string>());
    root.set("receipts", new Y.Map<StudioOfflineBranchReceipt>());
    root.set("conflicts", new Y.Map<StudioOfflineBranchConflict>());
    root.set("resolutions", new Y.Map<StudioOfflineBranchResolution>());
  });
  return yDoc;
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

function computeBranchState(maps: OfflineBranchYMaps): StudioOfflineBranchMetadata["state"] {
  if (maps.conflicts.size > 0) return "conflicted";
  if (maps.operations.size === 0) return "editing";
  let unresolvedCount = 0;
  let serverCount = 0;
  let anyReceipt = false;
  for (const id of maps.operations.keys()) {
    if (maps.resolutions.has(id)) continue;
    unresolvedCount += 1;
    const receipt = maps.receipts.get(id);
    if (receipt !== undefined) {
      anyReceipt = true;
      if (receipt.state === "server") serverCount += 1;
    }
  }
  if (unresolvedCount === 0) return "merged";
  if (serverCount === unresolvedCount) return "merged";
  if (anyReceipt) return "syncing";
  return "editing";
}

function sortedOperations(doc: StudioOfflineBranchDocument): StudioOfflineBranchOperation[] {
  return Object.values(doc.operations)
    .map((operation) => parseStudioOfflineBranchOperation(operation))
    .filter((operation): operation is StudioOfflineBranchOperation => operation !== null)
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

export class StudioOfflineBranchAutomergeEngine {
  private yDoc: Y.Doc;
  private readonly localActorId: string;

  private runValidatedMutation(mutate: (maps: OfflineBranchYMaps) => void): void {
    const previousBytes = this.save();
    try {
      const maps = readMaps(this.yDoc);
      this.yDoc.transact(() => {
        mutate(maps);
        maps.branch.set("state", computeBranchState(maps));
      });
      assertAndEncodeDocument(this.yDoc);
    } catch (cause) {
      // 변경 뒤의 용량·연결 검증이 실패해도 기존 journal을 다시 쓸 수 있는 상태로 복구한다.
      this.yDoc.destroy();
      this.yDoc = loadRawYDoc(previousBytes);
      throw cause;
    }
  }

  private constructor(yDoc: Y.Doc, localActorId: string) {
    try {
      assertAndEncodeDocument(yDoc);
      if (!isStudioOfflineBranchIdentifier(localActorId)) {
        throw new Error("offline branch local actor is invalid");
      }
    } catch (cause) {
      yDoc.destroy();
      throw cause;
    }
    this.yDoc = yDoc;
    this.localActorId = localActorId;
  }

  static create(input: CreateStudioOfflineBranchInput): StudioOfflineBranchAutomergeEngine {
    const yDoc = buildInitialYDoc(input);
    return new StudioOfflineBranchAutomergeEngine(yDoc, input.actorId);
  }

  static load(
    bytes: Uint8Array,
    expected: Pick<CreateStudioOfflineBranchInput, "workId" | "scope" | "actorId">,
  ): StudioOfflineBranchAutomergeEngine {
    if (
      !(bytes instanceof Uint8Array)
      || bytes.byteLength === 0
      || bytes.byteLength > STUDIO_OFFLINE_BRANCH_LIMITS.maxDocumentBytes
    ) throw new Error("offline branch document bytes are invalid");
    const yDoc = loadRawYDoc(bytes);
    const { doc } = readDocument(yDoc);
    if (doc.branch.workId !== expected.workId || doc.branch.scope !== expected.scope) {
      yDoc.destroy();
      throw new Error("offline branch document belongs to another work or user scope");
    }
    return new StudioOfflineBranchAutomergeEngine(yDoc, expected.actorId);
  }

  append(operations: readonly StudioOfflineBranchOperation[], updatedAt: number): number {
    const { doc } = readDocument(this.yDoc);
    if (!Number.isSafeInteger(updatedAt) || updatedAt < doc.branch.updatedAt) {
      throw new Error("offline branch update time is invalid");
    }
    const accepted: StudioOfflineBranchOperation[] = [];
    for (const candidate of operations) {
      const parsed = parseStudioOfflineBranchOperation(candidate);
      if (!parsed || parsed.actorId !== this.localActorId) {
        throw new Error("offline branch operation is invalid for this local actor");
      }
      const existingById = doc.operations[parsed.id];
      if (existingById) {
        if (!sameOperation(existingById, parsed, true)) {
          throw new Error("offline branch operation id collision");
        }
        continue;
      }
      const existingDedupeId = doc.dedupe[parsed.dedupeKey];
      if (existingDedupeId) {
        const existing = doc.operations[existingDedupeId];
        if (!existing || !sameOperation(existing, parsed, false)) {
          throw new Error("offline branch semantic dedupe collision");
        }
        continue;
      }
      accepted.push(parsed);
    }
    if (accepted.length === 0) return 0;
    if (
      Object.keys(doc.operations).length + accepted.length
      > STUDIO_OFFLINE_BRANCH_LIMITS.maxOperations
    ) throw new Error("offline branch operation budget is exceeded");

    this.runValidatedMutation((maps) => {
      for (const operation of accepted) {
        maps.operations.set(operation.id, structuredClone(operation));
        maps.dedupe.set(operation.dedupeKey, operation.id);
        maps.conflicts.delete(operation.id);
      }
      maps.branch.set("updatedAt", updatedAt);
    });
    return accepted.length;
  }

  recordReceipts(
    receipts: readonly StudioOfflineBranchReceipt[],
    updatedAt: number,
  ): void {
    if (receipts.length === 0) return;
    const { doc } = readDocument(this.yDoc);
    for (const receipt of receipts) {
      if (doc.resolutions?.[receipt.operationId]) {
        throw new Error("이미 처리한 오프라인 변경에 정본 수신 확인을 추가할 수 없어요. 원본 변경은 보존돼 있어요.");
      }
      if (!doc.operations[receipt.operationId] || !validReceipt(receipt, receipt.operationId)) {
        throw new Error("offline branch receipt cannot be attached");
      }
    }
    this.runValidatedMutation((maps) => {
      for (const receipt of receipts) {
        const selected = preferredReceipt(maps.receipts.get(receipt.operationId), receipt);
        if (selected) maps.receipts.set(receipt.operationId, structuredClone(selected));
        if (selected?.state === "server") maps.conflicts.delete(receipt.operationId);
      }
      const currentUpdatedAt = Number(maps.branch.get("updatedAt"));
      maps.branch.set("updatedAt", Math.max(currentUpdatedAt, updatedAt));
    });
  }

  recordConflicts(
    conflicts: readonly StudioOfflineBranchConflict[],
    updatedAt: number,
  ): void {
    if (conflicts.length === 0) return;
    const { doc } = readDocument(this.yDoc);
    for (const conflict of conflicts) {
      if (!doc.operations[conflict.operationId] || !validConflict(conflict, conflict.operationId)) {
        throw new Error("offline branch conflict cannot be attached");
      }
    }
    this.runValidatedMutation((maps) => {
      for (const conflict of conflicts) {
        if (doc.receipts[conflict.operationId]?.state === "server") continue;
        if (doc.resolutions?.[conflict.operationId]) continue;
        const current = doc.conflicts[conflict.operationId];
        if (!current || conflict.detectedAt >= current.detectedAt) {
          maps.conflicts.set(conflict.operationId, structuredClone(conflict));
        }
      }
      const currentUpdatedAt = Number(maps.branch.get("updatedAt"));
      maps.branch.set("updatedAt", Math.max(currentUpdatedAt, updatedAt));
    });
  }

  resolveConflict(
    resolution: StudioOfflineBranchResolution,
    replacement: StudioOfflineBranchOperation | null,
    updatedAt: number,
  ): StudioOfflineBranchSnapshot {
    const { doc } = readDocument(this.yDoc);
    const original = doc.operations[resolution.operationId];
    if (!original || !validResolution(resolution, original.id)
      || original.actorId !== this.localActorId || resolution.actorId !== this.localActorId
      || !Number.isSafeInteger(updatedAt) || updatedAt < 0
      || resolution.resolvedAt < original.createdAt || resolution.resolvedAt > updatedAt) {
      throw new Error("충돌 처리 요청의 사용자 또는 시각 정보가 올바르지 않아요.");
    }
    const existing = doc.resolutions?.[original.id];
    if (existing) {
      if (existing.action !== resolution.action) {
        throw new Error("이미 저장된 선택과 다른 요청이에요. 현재 기기의 선택과 원본 변경을 그대로 보존했어요.");
      }
      return this.snapshot();
    }
    if (!doc.conflicts[original.id] || doc.receipts[original.id]
      || updatedAt < doc.branch.updatedAt) {
      throw new Error("이미 정본에 전달됐거나 더 이상 유효하지 않은 충돌이에요. 원본 변경을 그대로 보존했어요.");
    }
    const parsed = replacement === null ? null : parseStudioOfflineBranchOperation(replacement);
    if (resolution.action === "keep-canonical") {
      if (replacement !== null) throw new Error("정본 유지 선택에는 새 재적용 작업을 함께 보관할 수 없어요.");
    } else if (!parsed || parsed.id !== resolution.replacementOperationId
      || !validReplacement(original, parsed) || parsed.createdAt > updatedAt
      || doc.operations[parsed.id] || doc.dedupe[parsed.dedupeKey]) {
      throw new Error("재적용 작업의 대상 또는 결과가 원본 변경과 일치하지 않아요.");
    }
    if (parsed && Object.keys(doc.operations).length >= STUDIO_OFFLINE_BRANCH_LIMITS.maxOperations) {
      throw new Error("오프라인 작업 보관 한도를 초과해 재적용하지 못했어요. 원본 변경은 보존돼 있어요.");
    }

    this.runValidatedMutation((maps) => {
      if (parsed) {
        maps.operations.set(parsed.id, structuredClone(parsed));
        maps.dedupe.set(parsed.dedupeKey, parsed.id);
      }
      maps.resolutions.set(original.id, structuredClone(resolution));
      maps.conflicts.delete(original.id);
      maps.branch.set("updatedAt", updatedAt);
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
    const remoteYDoc = loadRawYDoc(bytes);
    try {
      const { doc: localDoc } = readDocument(this.yDoc);
      const { doc: remote } = readDocument(remoteYDoc);
      if (
        remote.branch.workId !== localDoc.branch.workId
        || remote.branch.scope !== localDoc.branch.scope
      ) throw new Error("offline branch peer document crossed its work or user scope");

      const remoteOperations = sortedOperations(remote);
      const remoteByDedupe = new Map(remoteOperations.map((operation) => [operation.dedupeKey, operation]));
      let replyNeeded = false;
      for (const local of sortedOperations(localDoc)) {
        const peer = remoteByDedupe.get(local.dedupeKey);
        if (!peer || !sameOperation(local, peer, false)) {
          replyNeeded = true;
          break;
        }
        const localReceipt = localDoc.receipts[local.id];
        const peerReceipt = remote.receipts[peer.id];
        const localResolution = localDoc.resolutions?.[local.id];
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
          localDoc.conflicts[local.id]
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
        const existingById = localDoc.operations[operation.id];
        if (existingById) {
          if (!sameOperation(existingById, operation, true)) {
            throw new Error("offline branch peer operation id collision");
          }
          idMap.set(operation.id, existingById.id);
          continue;
        }
        const existingDedupeId = localDoc.dedupe[operation.dedupeKey];
        if (existingDedupeId) {
          const existing = localDoc.operations[existingDedupeId];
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
        Object.keys(localDoc.operations).length + accepted.length
        > STUDIO_OFFLINE_BRANCH_LIMITS.maxOperations
      ) throw new Error("offline branch operation budget is exceeded");

      // 모든 결정을 먼저 검증한다. 경합을 발견하면 replacement를 포함한 어떤 피어 작업도 반영하지 않는다.
      const resolutionUpdates: StudioOfflineBranchResolution[] = [];
      const selectedResolutions = new Map(Object.entries(localDoc.resolutions ?? {}));
      const mergedOperations = new Map(Object.entries(localDoc.operations));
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
        if (!original || original.actorId !== mapped.actorId || localDoc.receipts[operationId]) {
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
          const current = localDoc.receipts[localId];
          const selected = preferredReceipt(current, mapped);
          if (selected === mapped && selected !== current) receiptUpdates.push(mapped);
        }
        const incomingConflict = remote.conflicts[operation.id];
        if (
          incomingConflict
          && !selectedResolutions.has(localId)
          && preferredReceipt(localDoc.receipts[localId], incomingReceipt)?.state !== "server"
        ) {
          const mapped = { ...incomingConflict, operationId: localId };
          const current = localDoc.conflicts[localId];
          if (!current || mapped.detectedAt > current.detectedAt) conflictUpdates.push(mapped);
        }
      }

      if (accepted.length === 0 && receiptUpdates.length === 0 && conflictUpdates.length === 0
        && resolutionUpdates.length === 0) {
        return { changed: false, replyNeeded };
      }
      let adoptedUpdatedAt = Math.max(localDoc.branch.updatedAt, remote.branch.updatedAt, updatedAt);
      for (const operation of accepted) adoptedUpdatedAt = Math.max(adoptedUpdatedAt, operation.createdAt);
      for (const resolution of selectedResolutions.values()) {
        adoptedUpdatedAt = Math.max(adoptedUpdatedAt, resolution.resolvedAt);
      }

      this.runValidatedMutation((maps) => {
        for (const operation of accepted) {
          maps.operations.set(operation.id, structuredClone(operation));
          maps.dedupe.set(operation.dedupeKey, operation.id);
        }
        for (const receipt of receiptUpdates) {
          maps.receipts.set(receipt.operationId, structuredClone(receipt));
          if (receipt.state === "server") maps.conflicts.delete(receipt.operationId);
        }
        for (const conflict of conflictUpdates) {
          if (maps.receipts.get(conflict.operationId)?.state !== "server"
            && !maps.resolutions.has(conflict.operationId)) {
            maps.conflicts.set(conflict.operationId, structuredClone(conflict));
          }
        }
        for (const resolution of resolutionUpdates) {
          maps.resolutions.set(resolution.operationId, structuredClone(resolution));
          maps.conflicts.delete(resolution.operationId);
        }
        maps.branch.set("updatedAt", adoptedUpdatedAt);
      });
      return { changed: true, replyNeeded };
    } finally {
      remoteYDoc.destroy();
    }
  }

  snapshot(): StudioOfflineBranchSnapshot {
    const { doc, bytes } = assertAndEncodeDocument(this.yDoc);
    return {
      branch: { ...doc.branch },
      heads: [sha256HexPortable(bytes)],
      operations: sortedOperations(doc),
      receipts: structuredClone(doc.receipts),
      conflicts: structuredClone(doc.conflicts),
      resolutions: structuredClone(doc.resolutions ?? {}),
      documentBytes: bytes.byteLength,
    };
  }

  save(): Uint8Array {
    return Uint8Array.from(assertAndEncodeDocument(this.yDoc).bytes);
  }

  close(): void {
    this.yDoc.destroy();
  }
}
