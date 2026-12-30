import * as Y from "yjs";
import { decodeStudioOfflineBranchYjsDocument, encodeStudioOfflineBranchYjsDocument, STUDIO_OFFLINE_BRANCH_YJS_ROOT } from "./studio-offline-branch-yjs-codec";
import { describe, expect, it } from "vitest";

import {
  StudioOfflineBranchYjsEngine,
} from "./studio-offline-branch-yjs";
import {
  STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION,
  STUDIO_OFFLINE_BRANCH_SCHEMA_VERSION,
  studioOfflineBranchPendingOperations,
  studioOfflineBranchRetainedPayloadOperations,
} from "./studio-offline-branch-contract";
import {
  decodeStudioOfflineBranchPayload,
  encodeStudioOfflineBranchPayload,
} from "./studio-offline-branch-payload";

import type {
  StudioOfflineBranchOperation,
  StudioOfflineBranchReceipt,
  StudioOfflineBranchDocument,
  StudioOfflineBranchResolution,
} from "./studio-offline-branch-contract";

const HASH_A = `sha256:${"a".repeat(64)}`;
const HASH_B = `sha256:${"b".repeat(64)}`;
const FP_A = `fp1:${"1".repeat(16)}`;
const FP_B = `fp1:${"2".repeat(16)}`;

// Synthetic pre-cutover Automerge 3.6 document schema v2 (b409253c).
// Generated once with an unmerged stroke. Keep these persisted bytes independent of the current writer.
const LEGACY_AUTOMERGE_V2_FIXTURE_BASE64 = [
  "hW9Kg16fp1YAgAgBEAVXuBtZ+1zSn3kV+BcpaTIB65OXitOtg4GQTV7RxOQCpINEmQLPBRnsGzqPmrHwSZEIAQIDAhMFIws1J0AD",
  "QwJWAg4BBQIuEUUTdB3yASEDIyE0BUIlViVX9wGAAQmBAQKDAQQCAAIBftIAugF+lJrS2Qbs5a2meQABfyNhcHBlbmQgMSBvZmZs",
  "aW5lIGRyYXdpbmcgb3BlcmF0aW9uc34AAX8AAgcAB4UCAAAHCwF+AwQPCBAMDg0HDg4QElMGVA9VCFgEWglbBlzHAF4UYghjBmQE",
  "/wEHhQIAFQ4AAAEPAAABDQAAAQYAAAENAAATBQAAAQ4AAAEHAAABAwAAAQgAAAEFAAABxgAAAAETAAABBwAAAQUAAAEDAAABBgAA",
  "FH4AEQ0BfmIgDgF+UjAMAX5EPgUBfr1/xQAMAQASfq9/5gAEAX6Wf+wADQF+h3/7AAYBfv9+gwECAX77focBBwF+8n6QAQQBfux+",
  "lgHFAAF+pX7dARIBfpF+8QEGAX6JfvkBBAF+g36AAgIBfv59hgIFAV2QQU7DQAxFS0TTpC0SqFyjix6BLhARG4QQe2f8m4wIMyPb",
  "KWTBbTgoKmlFxc5+8v9Psua1UHBt6WLYdd6Z5gzuE+YxQch8DFoIHHwyXQg0dv0vvFLX4p1eIepjmJGzKBUva1I8Y+8PsHQCMvCd",
  "TZGiazPPU3UxIZuqkSEr+8TjwVf+EeWt4mKUrzeXMa03k23IyR10p/6ixi4KKv7rLsfII4YVPhOcge99aCBJfLDM86yjAVJxnqhB",
  "xctEQxeJt4NBF8flgbS9ToK9j71uj47bE3g6S6z+wUPyRqB9Z2fawkgaWMXzcXgZEmb78VeT74sfjAIADgF59wGKfvUBjH7vAdR+",
  "vn/BAAF/AqoBAX8CAwF/AwYBFEISpAEGAH4BBAMBBAQCAQIEfwDCAAECBAIBfgQBAwR+AQQDAQMEpQEBBgB/FAIAAhQEAAIUAwDC",
  "ABYDAH8UBQB/JAIAf4UBBAB/FKQBFgIBAQECYWN0b3Itc3ludGhldGljYnJhbmNoLXN5bnRoZXRpY3VzZXItc3ludGhldGljZWRp",
  "dGluZ3dvcmstc3ludGhldGljAoABAAAAAAAAAAABdXBzZXJ0YWN0b3Itc3ludGhldGljZGVkdXBlLTFvcC0xcGFnZS1yb290cGFn",
  "ZS0xc2hhMjU2OmFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFm",
  "cDE6MTExMTExMTExMTExMTExMXN0cm9rZS0xc3Ryb2tlb3AtMWVkaXRpbmcNAH0BAAH8AQACAH6FAn8B",
].join("");

function operation(input: {
  id: string;
  actorId: string;
  targetId: string;
  createdAt: number;
  hash?: string;
  fingerprint?: string;
  dedupeKey?: string;
}): StudioOfflineBranchOperation {
  return {
    version: 1,
    id: input.id,
    dedupeKey: input.dedupeKey ?? `dedupe-${input.targetId}`,
    targetType: "stroke",
    action: "upsert",
    targetId: input.targetId,
    pageId: "page-1",
    layerId: "page-root",
    beforeId: null,
    previousBeforeId: null,
    expectedFingerprint: null,
    resultFingerprint: input.fingerprint ?? FP_A,
    payloadHash: input.hash ?? HASH_A,
    payloadBytes: 128,
    previousPayloadHash: null,
    previousPayloadBytes: 0,
    actorId: input.actorId,
    createdAt: input.createdAt,
  };
}

function engine(id: string, actorId: string, createdAt: number) {
  return StudioOfflineBranchYjsEngine.create({
    id,
    workId: "work-1",
    scope: "user-1",
    actorId,
    createdAt,
  });
}

function conflictedEngine() {
  const branch = engine("branch-conflict", "actor-1", 1);
  const original = operation({ id: "op-conflict", actorId: "actor-1", targetId: "stroke-1", createdAt: 2 });
  branch.append([original], 2);
  branch.recordConflicts([{
    operationId: original.id, code: "target-exists", message: "정본의 같은 대상이 변경됐습니다.", detectedAt: 3,
  }], 3);
  return { branch, original };
}

function decision(action: StudioOfflineBranchResolution["action"]): StudioOfflineBranchResolution {
  return {
    operationId: "op-conflict", action,
    replacementOperationId: action === "reapply-local" ? "op-replacement" : null,
    actorId: "actor-1", resolvedAt: 5,
  };
}

function replacement(original: StudioOfflineBranchOperation): StudioOfflineBranchOperation {
  return {
    ...original, id: "op-replacement", dedupeKey: "replacement-semantic-key", createdAt: 4,
    expectedFingerprint: FP_B, previousPayloadHash: HASH_B, previousPayloadBytes: 64,
  };
}

describe("StudioOfflineBranchYjsEngine", () => {
  it("uses a single immutable Yjs record with no legacy reader", () => {
    const branch = engine("branch", "actor-1", 1);
    const bytes = branch.save();
    const decoded = Y.decodeUpdate(bytes);
    expect(decoded.structs).toHaveLength(1);
    expect(decoded.ds.clients.size).toBe(0);
    expect(decodeStudioOfflineBranchYjsDocument(bytes)).toMatchObject({ schemaVersion: 2 });
    branch.close();
  });

  it("imports independently-created journals without root-map data loss", () => {
    const left = engine("branch-left", "actor-left", 1);
    const right = engine("branch-right", "actor-right", 1);
    left.append([
      operation({ id: "op-left", actorId: "actor-left", targetId: "stroke-left", createdAt: 2 }),
    ], 2);
    right.append([
      operation({
        id: "op-right",
        actorId: "actor-right",
        targetId: "stroke-right",
        createdAt: 2,
        hash: HASH_B,
        fingerprint: FP_B,
      }),
    ], 2);

    expect(left.importDocument(right.save(), 3)).toEqual({
      changed: true,
      replyNeeded: true,
    });
    expect(left.snapshot().operations.map(({ id }) => id)).toEqual(["op-left", "op-right"]);

    expect(right.importDocument(left.save(), 4)).toEqual({
      changed: true,
      replyNeeded: false,
    });
    expect(right.snapshot().operations.map(({ id }) => id)).toEqual(["op-left", "op-right"]);
    left.close();
    right.close();
  });

  it("propagates monotonic server receipts across semantic imports", () => {
    const left = engine("branch-left", "actor-left", 10);
    const right = engine("branch-right", "actor-right", 10);
    const candidate = operation({
      id: "op-server",
      actorId: "actor-left",
      targetId: "stroke-server",
      createdAt: 11,
    });
    left.append([candidate], 11);
    right.importDocument(left.save(), 12);
    const receipt: StudioOfflineBranchReceipt = {
      operationId: candidate.id,
      state: "server",
      yjsUpdateId: "update-server",
      serverSequence: "42",
      appliedAt: 13,
    };
    right.recordReceipts([receipt], 13);

    expect(left.importDocument(right.save(), 14)).toEqual({
      changed: true,
      replyNeeded: false,
    });
    expect(left.snapshot().receipts[candidate.id]).toEqual(receipt);
    expect(left.snapshot().branch.state).toBe("merged");
    left.close();
    right.close();
  });

  it("refuses fixed pre-cutover Automerge bytes without modifying them", () => {
    const bytes = Uint8Array.from(atob(LEGACY_AUTOMERGE_V2_FIXTURE_BASE64), char => char.charCodeAt(0));
    const copy = Uint8Array.from(bytes);
    expect(bytes.byteLength).toBe(1035);
    expect(() => StudioOfflineBranchYjsEngine.load(bytes, {
      workId: "work-synthetic", scope: "user-synthetic", actorId: "actor-reopened",
    })).toThrow(/encoding is invalid/u);
    expect(bytes).toEqual(copy);
  });

  it("rejects raw merged snapshots and delete-only updates without changing either source", () => {
    const left = engine("same-branch", "actor-1", 1);
    const right = engine("same-branch", "actor-1", 1);
    const op = operation({ id: "op", actorId: "actor-1", targetId: "stroke", createdAt: 2 });
    left.append([op], 2);
    right.append([{ ...op, payloadHash: HASH_B, resultFingerprint: FP_B }], 2);
    const a = left.save();
    const b = right.save();
    const merged = Y.mergeUpdates([a, b]);
    const identity = { workId: "work-1", scope: "user-1", actorId: "actor-1" };
    expect(() => StudioOfflineBranchYjsEngine.load(merged, identity)).toThrow(/encoding is invalid/u);
    expect(() => left.importDocument(b, 3)).toThrow(/operation id collision/u);
    expect(left.save()).toEqual(a);
    expect(right.save()).toEqual(b);

    const deleted = new Y.Doc();
    Y.applyUpdate(deleted, a);
    const stateVector = Y.encodeStateVector(deleted);
    deleted.getArray(STUDIO_OFFLINE_BRANCH_YJS_ROOT).delete(0, 1);
    expect(Y.encodeStateVector(deleted)).toEqual(stateVector);
    const deletion = Y.encodeStateAsUpdate(deleted, stateVector);
    expect(() => left.importDocument(deletion, 3)).toThrow(/encoding is invalid/u);
    expect(() => StudioOfflineBranchYjsEngine.load(Y.encodeStateAsUpdate(deleted), identity)).toThrow(/encoding is invalid/u);
    expect(left.save()).toEqual(a);
    deleted.destroy(); left.close(); right.close();
  });

  it("rejects two distinct values in one local append batch and accepts an exact replay once", () => {
    const branch = engine("branch", "actor-1", 1);
    const original = operation({ id: "op", actorId: "actor-1", targetId: "stroke", createdAt: 2 });
    const before = branch.save();
    expect(() => branch.append([original, { ...original, payloadHash: HASH_B }], 2)).toThrow(/id collision/u);
    expect(branch.save()).toEqual(before);
    expect(() => branch.append([original, { ...original, id: "different", payloadHash: HASH_B }], 2)).toThrow(/dedupe collision/u);
    expect(branch.save()).toEqual(before);
    expect(branch.append([original, original], 2)).toBe(1);
    expect(branch.snapshot().operations).toEqual([original]);
    branch.close();
  });

  it("allows a persisted journal to reopen with a new local writer identity", () => {
    const first = engine("branch", "actor-old", 20);
    first.append([
      operation({ id: "op-old", actorId: "actor-old", targetId: "stroke-old", createdAt: 21 }),
    ], 21);
    const bytes = first.save();
    first.close();

    const reopened = StudioOfflineBranchYjsEngine.load(bytes, {
      workId: "work-1",
      scope: "user-1",
      actorId: "actor-new",
    });
    expect(reopened.append([
      operation({
        id: "op-new",
        actorId: "actor-new",
        targetId: "stroke-new",
        createdAt: 22,
        hash: HASH_B,
        fingerprint: FP_B,
      }),
    ], 22)).toBe(1);
    expect(reopened.snapshot().operations).toHaveLength(2);
    reopened.close();
  });

  it("rejects a semantic dedupe collision instead of selecting a winner", () => {
    const left = engine("branch-left", "actor-left", 30);
    const right = engine("branch-right", "actor-right", 30);
    left.append([
      operation({
        id: "op-left",
        actorId: "actor-left",
        targetId: "stroke-left",
        createdAt: 31,
        dedupeKey: "same-semantic-key",
      }),
    ], 31);
    right.append([
      operation({
        id: "op-right",
        actorId: "actor-right",
        targetId: "stroke-right",
        createdAt: 31,
        hash: HASH_B,
        fingerprint: FP_B,
        dedupeKey: "same-semantic-key",
      }),
    ], 31);

    expect(() => left.importDocument(right.save(), 32)).toThrow(/dedupe collision/u);
    left.close();
    right.close();
  });

  it("rejects old schema and incomplete current snapshot without changing valid journal", () => {
    const { branch, original } = conflictedEngine();
    const before = branch.save();
    const document = decodeStudioOfflineBranchYjsDocument(before) as StudioOfflineBranchDocument;
    const incomplete: Partial<StudioOfflineBranchDocument> = { ...document };
    delete incomplete.resolutions;
    const identity = { workId: "work-1", scope: "user-1", actorId: "actor-1" };
    expect(() => StudioOfflineBranchYjsEngine.load(encodeStudioOfflineBranchYjsDocument(incomplete), identity)).toThrow(/resolutions/u);
    expect(() => branch.importDocument(encodeStudioOfflineBranchYjsDocument({ ...incomplete, schemaVersion: 1 }), 4)).toThrow(/schema/u);
    expect(branch.save()).toEqual(before);
    expect(branch.snapshot().operations).toEqual([original]);
    expect(studioOfflineBranchPendingOperations(branch.snapshot())).toEqual([original]);
    expect(studioOfflineBranchRetainedPayloadOperations(branch.snapshot())).toEqual([original]);
    expect(document.schemaVersion).toBe(STUDIO_OFFLINE_BRANCH_DOCUMENT_VERSION);
    expect(document.schemaVersion).not.toBe(STUDIO_OFFLINE_BRANCH_SCHEMA_VERSION);
    const payload = encodeStudioOfflineBranchPayload("layer-group", {
      id: "group-1", pageId: "page-1",
      payload: { version: 1, props: { name: "선화", hidden: false, locked: false } },
    });
    expect(decodeStudioOfflineBranchPayload(payload, "layer-group").version).toBe(1);
    branch.close();
  });

  it("정본 유지 선택을 재열기 뒤에도 보관하며 서버 receipt를 만들지 않는다", () => {
    const { branch, original } = conflictedEngine();
    branch.resolveConflict(decision("keep-canonical"), null, 5);
    const reopened = StudioOfflineBranchYjsEngine.load(branch.save(), {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    expect(reopened.snapshot().operations).toEqual([original]);
    expect(reopened.snapshot().receipts).toEqual({});
    expect(reopened.snapshot().conflicts).toEqual({});
    expect(studioOfflineBranchPendingOperations(reopened.snapshot())).toEqual([]);
    expect(studioOfflineBranchRetainedPayloadOperations(reopened.snapshot())).toEqual([original]);
    reopened.close(); branch.close();
  });

  it("재적용 작업과 원래 작업의 처리 기록을 원자적으로 보관한다", () => {
    const { branch, original } = conflictedEngine();
    const retry = replacement(original);
    branch.resolveConflict(decision("reapply-local"), retry, 5);
    const reopened = StudioOfflineBranchYjsEngine.load(branch.save(), {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    expect(reopened.snapshot().operations).toEqual([original, retry]);
    expect(reopened.snapshot().resolutions?.[original.id]).toEqual(decision("reapply-local"));
    expect(studioOfflineBranchPendingOperations(reopened.snapshot())).toEqual([retry]);
    expect(studioOfflineBranchRetainedPayloadOperations(reopened.snapshot())).toEqual([original, retry]);
    expect(reopened.snapshot().receipts).toEqual({});
    reopened.close(); branch.close();
  });

  it("같은 선택을 반복하면 최초 replacement를 재사용하고 다른 선택은 거절한다", () => {
    const { branch, original } = conflictedEngine();
    const first = branch.resolveConflict(decision("reapply-local"), replacement(original), 5);
    expect(branch.resolveConflict({ ...decision("reapply-local"), replacementOperationId: "another-retry" }, {
      ...replacement(original), id: "another-retry", dedupeKey: "another-key", createdAt: 6,
    }, 6)).toEqual(first);
    expect(() => branch.resolveConflict(decision("keep-canonical"), null, 7)).toThrow(/선택.*원본 변경.*보존/u);
    expect(branch.snapshot()).toEqual(first);
    branch.close();
  });

  it("같은 결과 payload의 순서 기준이 정규화되면 새 fingerprint를 보관한다", () => {
    const { branch, original } = conflictedEngine();
    const retry = { ...replacement(original), beforeId: "canonical-next", resultFingerprint: FP_B };
    branch.resolveConflict(decision("reapply-local"), retry, 5);
    expect(studioOfflineBranchPendingOperations(branch.snapshot())).toEqual([retry]);
    branch.close();
  });

  it("다른 local actor는 기존 작업을 처리할 수 없다", () => {
    const { branch } = conflictedEngine();
    const other = StudioOfflineBranchYjsEngine.load(branch.save(), {
      workId: "work-1", scope: "user-1", actorId: "another-actor",
    });
    expect(() => other.resolveConflict(decision("keep-canonical"), null, 5)).toThrow(/사용자.*시각/u);
    other.close(); branch.close();
  });

  it.each(["canonical-local", "server"] as const)("%s receipt가 있는 작업의 처리 선택은 거절한다", (state) => {
    const { branch, original } = conflictedEngine();
    branch.recordReceipts([{
      operationId: original.id, state, yjsUpdateId: "update-1", serverSequence: state === "server" ? "4" : null,
      appliedAt: 4,
    }], 4);
    const before = branch.save();
    expect(() => branch.resolveConflict(decision("keep-canonical"), null, 5)).toThrow(/정본.*보존/u);
    expect(branch.save()).toEqual(before);
    branch.close();
  });

  it("충돌 선택을 서버 receipt로 위장하거나 다른 결과 payload로 재적용할 수 없다", () => {
    const { branch, original } = conflictedEngine();
    const before = branch.save();
    const forged = { ...decision("keep-canonical"), action: "server" } as unknown as StudioOfflineBranchResolution;
    expect(() => branch.resolveConflict(forged, null, 5)).toThrow(/올바르지/u);
    expect(() => branch.resolveConflict(decision("reapply-local"), {
      ...replacement(original), payloadHash: HASH_B,
    }, 5)).toThrow(/재적용 작업/u);
    expect(branch.save()).toEqual(before);
    branch.close();
  });

  it("해결 기록을 피어에 전파하며 오래된 충돌 문서로 다시 활성화하지 않는다", () => {
    const { branch } = conflictedEngine();
    const old = branch.save();
    const peer = StudioOfflineBranchYjsEngine.load(old, {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    branch.resolveConflict(decision("keep-canonical"), null, 5);
    expect(peer.importDocument(branch.save(), 6).changed).toBe(true);
    expect(peer.importDocument(old, 7)).toEqual({ changed: false, replyNeeded: true });
    expect(peer.snapshot().resolutions?.["op-conflict"]?.action).toBe("keep-canonical");
    expect(peer.snapshot().conflicts).toEqual({});
    expect(studioOfflineBranchPendingOperations(peer.snapshot())).toEqual([]);
    expect(peer.importDocument(branch.save(), 8).changed).toBe(false);
    peer.close(); branch.close();
  });

  it("두 기기의 다른 결정은 replacement를 부분 반영하지 않고 원자적으로 거절한다", () => {
    const { branch, original } = conflictedEngine();
    const peer = StudioOfflineBranchYjsEngine.load(branch.save(), {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    branch.resolveConflict(decision("keep-canonical"), null, 5);
    peer.resolveConflict(decision("reapply-local"), replacement(original), 5);
    const before = branch.save();
    expect(() => branch.importDocument(peer.save(), 6)).toThrow(/선택.*원본 변경.*보존/u);
    expect(branch.save()).toEqual(before);
    expect(branch.snapshot().operations).toEqual([original]);
    expect(studioOfflineBranchPendingOperations(branch.snapshot())).toEqual([]);
    peer.close(); branch.close();
  });

  it("서로 다른 현재 기준에서 만든 두 replacement를 동시에 활성화하지 않는다", () => {
    const { branch, original } = conflictedEngine();
    const peer = StudioOfflineBranchYjsEngine.load(branch.save(), {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    branch.resolveConflict(decision("reapply-local"), replacement(original), 5);
    peer.resolveConflict({ ...decision("reapply-local"), replacementOperationId: "peer-replacement" }, {
      ...replacement(original), id: "peer-replacement", dedupeKey: "different-baseline", expectedFingerprint: FP_A,
    }, 5);
    const before = branch.save();
    expect(() => branch.importDocument(peer.save(), 6)).toThrow(/선택.*원본 변경.*보존/u);
    expect(branch.save()).toEqual(before);
    expect(studioOfflineBranchPendingOperations(branch.snapshot()).map(({ id }) => id)).toEqual(["op-replacement"]);
    peer.close(); branch.close();
  });

  it("같은 의미의 재적용은 dedupe 후 연결을 비교해 중복 replacement를 만들지 않는다", () => {
    const { branch, original } = conflictedEngine();
    const peer = StudioOfflineBranchYjsEngine.load(branch.save(), {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    branch.resolveConflict(decision("reapply-local"), replacement(original), 5);
    peer.resolveConflict({ ...decision("reapply-local"), replacementOperationId: "peer-equivalent" }, {
      ...replacement(original), id: "peer-equivalent",
    }, 5);
    expect(branch.importDocument(peer.save(), 6).changed).toBe(false);
    expect(branch.snapshot().operations.map(({ id }) => id)).toEqual([original.id, "op-replacement"]);
    expect(studioOfflineBranchPendingOperations(branch.snapshot()).map(({ id }) => id)).toEqual(["op-replacement"]);
    peer.close(); branch.close();
  });

  it("폐기 선택 뒤 거짓 서버 receipt를 추가하거나 피어로 주입할 수 없다", () => {
    const { branch, original } = conflictedEngine();
    branch.resolveConflict(decision("keep-canonical"), null, 5);
    const receipt: StudioOfflineBranchReceipt = {
      operationId: original.id, state: "server", yjsUpdateId: "fake-ack", serverSequence: "99", appliedAt: 6,
    };
    const before = branch.save();
    expect(() => branch.recordReceipts([receipt], 6)).toThrow(/수신 확인/u);
    const document = decodeStudioOfflineBranchYjsDocument(before) as StudioOfflineBranchDocument;
    document.receipts[original.id] = receipt;
    expect(() => branch.importDocument(encodeStudioOfflineBranchYjsDocument(document), 7)).toThrow(/충돌 처리 기록/u);
    expect(branch.save()).toEqual(before);
    branch.close();
  });

  it("dedupe 연결의 최종 검증이 실패해도 기존 journal을 계속 편집할 수 있다", () => {
    const { branch: peer, original } = conflictedEngine();
    peer.resolveConflict(decision("reapply-local"), replacement(original), 5);
    const local = engine("newer-local-copy", "actor-1", 1);
    local.append([{ ...original, id: "local-original", createdAt: 100 }], 100);
    local.recordConflicts([{
      operationId: "local-original", code: "target-exists", message: "정본과 충돌했습니다.", detectedAt: 101,
    }], 101);
    const before = local.save();
    expect(() => local.importDocument(peer.save(), 102)).toThrow(/충돌 처리 기록/u);
    expect(local.save()).toEqual(before);
    expect(local.append([operation({
      id: "after-rejected-import", actorId: "actor-1", targetId: "stroke-after", createdAt: 103,
    })], 103)).toBe(1);
    expect(local.snapshot().operations.some(({ id }) => id === "op-replacement")).toBe(false);
    local.close(); peer.close();
  });

  it("미래 시계의 피어 결정을 저장하고 재열기 뒤 새 선택도 단조롭게 기록한다", () => {
    const { branch: local } = conflictedEngine();
    const peer = engine("future-clock-peer", "actor-1", 1);
    const future = operation({
      id: "future-operation", actorId: "actor-1", targetId: "future-stroke", createdAt: 1_000,
    });
    peer.append([future], 1_000);
    peer.recordConflicts([{
      operationId: future.id, code: "target-exists", message: "다른 정본 대상이 있습니다.", detectedAt: 1_001,
    }], 1_001);
    peer.resolveConflict({
      operationId: future.id, actorId: "actor-1", action: "keep-canonical",
      replacementOperationId: null, resolvedAt: 1_100,
    }, null, 1_100);
    expect(local.importDocument(peer.save(), 10).changed).toBe(true);
    expect(local.snapshot().branch.updatedAt).toBe(1_100);
    const reopened = StudioOfflineBranchYjsEngine.load(local.save(), {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    reopened.resolveConflict({ ...decision("keep-canonical"), resolvedAt: 1_101 }, null, 1_101);
    expect(reopened.snapshot().branch.updatedAt).toBe(1_101);
    expect(studioOfflineBranchPendingOperations(reopened.snapshot())).toEqual([]);
    expect(reopened.snapshot().operations).toHaveLength(2);
    reopened.close(); local.close(); peer.close();
  });

  it("기존 피어 metadata보다 늦은 operation 시각도 import 상한에 포함한다", () => {
    const local = engine("local-clock", "actor-1", 1);
    const peer = engine("legacy-clock-peer", "actor-1", 1);
    peer.append([operation({
      id: "late-operation", actorId: "actor-1", targetId: "late-stroke", createdAt: 2_000,
    })], 2);
    expect(peer.snapshot().branch.updatedAt).toBe(2);
    local.importDocument(peer.save(), 3);
    expect(local.snapshot().branch.updatedAt).toBe(2_000);
    const reopened = StudioOfflineBranchYjsEngine.load(local.save(), {
      workId: "work-1", scope: "user-1", actorId: "actor-1",
    });
    expect(reopened.snapshot().branch.updatedAt).toBe(2_000);
    reopened.append([operation({
      id: "after-clock-adoption", actorId: "actor-1", targetId: "next-stroke", createdAt: 2_001,
    })], 2_001);
    expect(reopened.snapshot().operations).toHaveLength(2);
    reopened.close(); local.close(); peer.close();
  });
});
