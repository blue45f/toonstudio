import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  openStudioLocalDatabase,
  type StudioLocalDatabase,
  type StudioSqliteApiHandle,
} from "../workspace/local-database";
import { StudioCrdtDocument, type StudioCrdtDrawStrokePayload } from "./studio-crdt-document";
import { createStudioCrdtOutbox } from "./studio-crdt-outbox";
import {
  encodeStudioCrdtUpdate,
  STUDIO_CRDT_PROTOCOL_VERSION,
  type StudioCrdtUpdateRequest,
} from "./studio-crdt-protocol";
import {
  computeOfflineCrdtResyncRetryDelayMs,
  deduplicateOfflineCrdtUpdateRequests,
  executeOfflineCrdtReconnectResync,
  partitionPendingCrdtUpdatesByBackoff,
} from "./studio-offline-crdt-resync";
import { deriveOfflineSyncIdempotencyKey, offlineSyncCutKey } from "./studio-offline-sync-queue-merger";

let sqlite3: StudioSqliteApiHandle;
const opened: StudioLocalDatabase[] = [];

beforeAll(async () => {
  const mod = await import("@sqlite.org/sqlite-wasm");
  sqlite3 = (await mod.default()) as unknown as StudioSqliteApiHandle;
});

afterAll(async () => {
  for (const db of opened) await db.close();
});

function strokePayload(x: number): StudioCrdtDrawStrokePayload {
  return {
    version: 1,
    type: "draw",
    kind: "freehand",
    mode: "pen",
    points: [x, x, x + 4, x + 4],
    pressures: [0.5, 0.7],
    stroke: "#223344",
    strokeWidth: 4,
  };
}

function makeUuid(idx: number): string {
  return `aaaaaaaa-1111-4222-8333-${String(idx).padStart(12, "0")}`;
}

describe("오프라인 SQLite/OPFS + Yjs CRDT 재연결·충돌 병합·백오프 큐 조정", () => {
  it("지수 백오프 및 지터 계산과 백오프 창/초과 항목 분리를 정확히 수행한다", () => {
    expect(computeOfflineCrdtResyncRetryDelayMs(1, { minDelayMs: 300, maxDelayMs: 5_000 })).toBe(300);
    expect(computeOfflineCrdtResyncRetryDelayMs(3, { minDelayMs: 300, maxDelayMs: 5_000 })).toBe(1_200);
    expect(computeOfflineCrdtResyncRetryDelayMs(10, { minDelayMs: 300, maxDelayMs: 5_000 })).toBe(5_000);
    expect(
      computeOfflineCrdtResyncRetryDelayMs(2, {
        minDelayMs: 500,
        maxDelayMs: 10_000,
        jitterRatio: 0.2,
        jitterSample: 0.5,
      }),
    ).toBe(1_100);

    const requests: StudioCrdtUpdateRequest[] = [
      { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "w1", updateId: makeUuid(2), clientSequence: 2, update: encodeStudioCrdtUpdate(new Uint8Array([2])) },
      { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "w1", updateId: makeUuid(1), clientSequence: 1, update: encodeStudioCrdtUpdate(new Uint8Array([1])) },
      { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "w1", updateId: makeUuid(3), clientSequence: 3, update: encodeStudioCrdtUpdate(new Uint8Array([3])) },
      { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "w1", updateId: makeUuid(1), clientSequence: 1, update: encodeStudioCrdtUpdate(new Uint8Array([1])) },
    ];
    const deduped = deduplicateOfflineCrdtUpdateRequests(requests);
    expect(deduped.map((r) => r.clientSequence)).toEqual([1, 2, 3]);

    const partitioned = partitionPendingCrdtUpdatesByBackoff({
      requests: deduped,
      retryStateByUpdateId: new Map([
        [makeUuid(1), { attemptCount: 1, nextRetryAtMs: 5_000 }],
        [makeUuid(2), { attemptCount: 2, nextRetryAtMs: 15_000 }],
        [makeUuid(3), { attemptCount: 5, nextRetryAtMs: 12_000 }],
      ]),
      nowMs: 10_000,
      maxRetries: 5,
    });
    expect(partitioned.ready.map((r) => r.updateId)).toEqual([makeUuid(1)]);
    expect(partitioned.deferred.map((r) => r.updateId)).toEqual([makeUuid(2)]);
    expect(partitioned.exhausted.map((r) => r.updateId)).toEqual([makeUuid(3)]);
  });

  it("실제 SQLite outbox + 두 Yjs 문서 재연결 시 차분 수렴, 충돌 보존, 실패 백오프 기록을 수행한다", async () => {
    const db = await openStudioLocalDatabase({
      vfs: "memory",
      loadSqlite: () => Promise.resolve(sqlite3),
    });
    opened.push(db);
    const outbox = createStudioCrdtOutbox({ acquireDatabase: () => Promise.resolve(db) });

    const localDoc = new StudioCrdtDocument();
    const remoteDoc = new StudioCrdtDocument();
    localDoc.addStroke({ id: "stroke-offline-local", pageId: "page-1", layerId: "page-root", payload: strokePayload(12) });
    remoteDoc.addStroke({ id: "stroke-offline-remote", pageId: "page-1", layerId: "page-root", payload: strokePayload(48) });

    const scope = "offline-user-alice";
    const workId = "resync-work-1";
    const u1: StudioCrdtUpdateRequest = {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId,
      updateId: makeUuid(10),
      clientSequence: 1,
      update: encodeStudioCrdtUpdate(localDoc.encodeStateAsUpdate()),
    };
    const u2: StudioCrdtUpdateRequest = {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId,
      updateId: makeUuid(11),
      clientSequence: 2,
      update: encodeStudioCrdtUpdate(new Uint8Array([0, 9])),
    };
    await outbox.put(scope, u1);
    await outbox.put(scope, u2);
    const spyRecordRetry = vi.spyOn(outbox, "recordRetry");

    const cutKey = offlineSyncCutKey("cut-dialogue", "cut-9");
    const conflictOpId = "op-late-patch";
    const publishMock = vi.fn(async (req: StudioCrdtUpdateRequest) => {
      if (req.updateId === u2.updateId) {
        throw new Error("temporary network timeout");
      }
    });

    const firstPass = await executeOfflineCrdtReconnectResync({
      scope,
      workId,
      document: localDoc,
      remoteDocument: remoteDoc,
      outbox,
      publishUpdate: publishMock,
      queueEntries: [
        {
          opId: conflictOpId,
          idempotencyKey: deriveOfflineSyncIdempotencyKey({
            surface: "cut-dialogue",
            cutId: "cut-9",
            kind: "patch",
            causalSequence: 15,
            actorId: "alice",
            patch: { text: "오프라인 대사 수정" },
          }),
          surface: "cut-dialogue",
          cutId: "cut-9",
          kind: "patch",
          causalSequence: 15,
          patch: { text: "오프라인 대사 수정" },
          actorId: "alice",
          createdAtMs: 2_000,
        },
      ],
      deletedCutTombstones: new Map([[cutKey, { opId: "remote-del-cut-9", causalSequence: 12 }]]),
      nowMs: 10_000,
      backoff: { minDelayMs: 400, maxDelayMs: 8_000 },
    });

    // 1. 두 Yjs 문서 양방향 수렴
    expect(localDoc.getStrokes().map((s) => s.id).sort()).toEqual(["stroke-offline-local", "stroke-offline-remote"]);
    expect(remoteDoc.getStrokes().map((s) => s.id).sort()).toEqual(["stroke-offline-local", "stroke-offline-remote"]);
    expect(firstPass.crdtDeltaAppliedBytes).toBeGreaterThan(0);

    // 2. 성공 항목 outbox 삭제 + 실패 항목 SQLite recordRetry 지수 백오프 저장
    expect(firstPass.publishedUpdateIds).toEqual([u1.updateId]);
    expect(firstPass.failedUpdateIds).toEqual([u2.updateId]);
    expect(spyRecordRetry).toHaveBeenCalledWith(
      scope,
      workId,
      u2.updateId,
      expect.objectContaining({
        attemptCount: 1,
        attemptedAt: 10_000,
        nextRetryAt: 10_400,
        errorCode: "reconnect-publish-failed",
      }),
    );
    expect(firstPass.queueRetryPlan.entries).toHaveLength(1);
    expect(firstPass.queueRetryPlan.entries[0]?.nextRetryAtMs).toBe(10_800);

    // 3. 삭제 후 수정 충돌 보존
    expect(firstPass.conflicts).toHaveLength(1);
    expect(firstPass.conflicts[0]?.code).toBe("modify-after-delete");

    // 4. 남은 SQLite outbox 항목이 백오프 경과 후 2차 재연결 시 완전히 flush됨
    const remaining = await outbox.list(scope, workId);
    expect(remaining.map((r) => r.updateId)).toEqual([u2.updateId]);

    const secondPass = await executeOfflineCrdtReconnectResync({
      scope,
      workId,
      document: localDoc,
      outbox,
      publishUpdate: async () => undefined,
      retryStateByUpdateId: new Map([[u2.updateId, { attemptCount: 1, nextRetryAtMs: 10_400 }]]),
      nowMs: 10_500,
    });
    expect(secondPass.publishedUpdateIds).toEqual([u2.updateId]);
    expect(await outbox.list(scope, workId)).toEqual([]);

    localDoc.destroy();
    remoteDoc.destroy();
  });
});
