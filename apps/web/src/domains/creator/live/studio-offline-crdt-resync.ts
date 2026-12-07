/**
 * 오프라인 SQLite/OPFS outbox + Yjs CRDT 실시간 협업 재연결·충돌 병합·백오프 큐 조정기.
 * - SQLite/OPFS outbox 미전송 업데이트 중복 제거·인과 순서 정렬
 * - 삭제 후 수정(`modify-after-delete`) 및 컷 충돌 탐지 (`studio-offline-sync-queue-merger` 결합)
 * - Yjs 상태 벡터(State Vector) 차분 동기화 및 지수 백오프 + 결정적 지터 재시도 계획
 */

import type { StudioCrdtDocument } from "./studio-crdt-document";
import type { StudioCrdtOutbox } from "./studio-crdt-outbox";
import { STUDIO_CRDT_ORIGIN_SYNC, type StudioCrdtUpdateRequest } from "./studio-crdt-protocol";
import {
  mergeOfflineSyncQueue,
  planOfflineSyncRetrySchedule,
  type OfflineSyncQueueConflict,
  type OfflineSyncQueueEntry,
  type OfflineSyncQueueMergeResult,
  type OfflineSyncRetrySchedule,
  type OfflineSyncTombstone,
} from "./studio-offline-sync-queue-merger";

export interface OfflineCrdtBackoffOptions {
  readonly minDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly maxExponent?: number;
  readonly jitterRatio?: number;
  readonly jitterSample?: number;
}

export interface OfflineCrdtOutboxRetryRecord {
  readonly attemptCount: number;
  readonly nextRetryAtMs: number;
  readonly lastErrorCode?: string;
}

export interface OfflineCrdtResyncConflictSummary {
  readonly code: "modify-after-delete" | "duplicate-idempotency-divergence";
  readonly cutId: string;
  readonly surface: string;
  readonly conflictingOpId: string;
  readonly messageKo: string;
}

export interface OfflineCrdtReconnectResyncInput {
  readonly scope: string;
  readonly workId: string;
  readonly document: StudioCrdtDocument;
  readonly outbox: StudioCrdtOutbox;
  readonly publishUpdate: (request: StudioCrdtUpdateRequest) => Promise<void>;
  readonly remoteDocument?: StudioCrdtDocument;
  readonly remoteStateVectorBase64?: string;
  readonly queueEntries?: readonly OfflineSyncQueueEntry[];
  readonly acknowledgedUpdateIds?: ReadonlySet<string>;
  readonly acknowledgedIdempotencyKeys?: ReadonlySet<string>;
  readonly deletedCutTombstones?: ReadonlyMap<string, OfflineSyncTombstone>;
  readonly retryStateByUpdateId?: ReadonlyMap<string, OfflineCrdtOutboxRetryRecord>;
  readonly nowMs?: number;
  readonly maxRetries?: number;
  readonly backoff?: OfflineCrdtBackoffOptions;
  readonly maxFlushCount?: number;
}

export interface OfflineCrdtReconnectResyncResult {
  readonly loadedOutboxCount: number;
  readonly deduplicatedOutboxCount: number;
  readonly readyToPublishCount: number;
  readonly deferredByBackoffCount: number;
  readonly publishedUpdateIds: readonly string[];
  readonly failedUpdateIds: readonly string[];
  readonly exhaustedUpdateIds: readonly string[];
  readonly crdtDeltaAppliedBytes: number;
  readonly queueMergeResult: OfflineSyncQueueMergeResult;
  readonly queueRetryPlan: OfflineSyncRetrySchedule;
  readonly conflicts: readonly OfflineCrdtResyncConflictSummary[];
}

/** CRDT 재연결 및 outbox 전송 실패용 지수 백오프(+선택적 지터) 지연을 계산한다. */
export function computeOfflineCrdtResyncRetryDelayMs(
  attempt: number,
  options: OfflineCrdtBackoffOptions = {},
): number {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : 1;
  const minDelayMs = Math.max(50, options.minDelayMs ?? 300);
  const maxDelayMs = Math.max(minDelayMs, options.maxDelayMs ?? 30_000);
  const maxExponent = Math.max(0, Math.min(10, options.maxExponent ?? 5));
  const rawDelay = Math.min(maxDelayMs, minDelayMs * 2 ** Math.min(maxExponent, safeAttempt - 1));
  const jitterRatio = Math.max(0, Math.min(0.35, options.jitterRatio ?? 0));
  if (jitterRatio === 0) return Math.round(rawDelay);
  const sample = Math.max(-1, Math.min(1, options.jitterSample ?? 0));
  return Math.max(minDelayMs, Math.min(maxDelayMs, Math.round(rawDelay * (1 + sample * jitterRatio))));
}

/** Outbox에 잔존한 중복 `updateId`를 제거하고 `clientSequence` 인과 순서로 정렬한다. */
export function deduplicateOfflineCrdtUpdateRequests(
  requests: readonly StudioCrdtUpdateRequest[],
): StudioCrdtUpdateRequest[] {
  const byUpdateId = new Map<string, StudioCrdtUpdateRequest>();
  for (const request of requests) {
    const existing = byUpdateId.get(request.updateId);
    if (!existing || request.clientSequence > existing.clientSequence) {
      byUpdateId.set(request.updateId, request);
    }
  }
  return Array.from(byUpdateId.values()).sort(
    (left, right) =>
      left.clientSequence - right.clientSequence || left.updateId.localeCompare(right.updateId),
  );
}

/** 대기 중인 재전송 백오프 창(nextRetryAtMs)과 최대 시도 초과 여부를 판정한다. */
export function partitionPendingCrdtUpdatesByBackoff(params: {
  readonly requests: readonly StudioCrdtUpdateRequest[];
  readonly retryStateByUpdateId?: ReadonlyMap<string, OfflineCrdtOutboxRetryRecord>;
  readonly nowMs: number;
  readonly maxRetries: number;
}): {
  readonly ready: readonly StudioCrdtUpdateRequest[];
  readonly deferred: readonly StudioCrdtUpdateRequest[];
  readonly exhausted: readonly StudioCrdtUpdateRequest[];
} {
  const ready: StudioCrdtUpdateRequest[] = [];
  const deferred: StudioCrdtUpdateRequest[] = [];
  const exhausted: StudioCrdtUpdateRequest[] = [];

  for (const request of params.requests) {
    const retry = params.retryStateByUpdateId?.get(request.updateId);
    if (!retry) {
      ready.push(request);
      continue;
    }
    if (retry.attemptCount >= params.maxRetries) {
      exhausted.push(request);
      continue;
    }
    if (retry.nextRetryAtMs > params.nowMs) {
      deferred.push(request);
      continue;
    }
    ready.push(request);
  }
  return { ready, deferred, exhausted };
}

function summarizeConflict(conflict: OfflineSyncQueueConflict): OfflineCrdtResyncConflictSummary {
  return {
    code: conflict.code,
    cutId: conflict.cutId,
    surface: conflict.surface,
    conflictingOpId: conflict.conflictingOpId,
    messageKo: conflict.messageKo,
  };
}

/**
 * 재연결 시점에 SQLite/OPFS Outbox 적체분 + Yjs 상태 벡터 차분 + 컷 충돌 병합을 한 번에 조정한다.
 * - 원격 문서(`remoteDocument`)가 전달되면 양방향 상태 벡터 차분을 무손실 교환해 CRDT 수렴을 완료한다.
 * - 실패한 Outbox 업데이트는 `outbox.recordRetry`에 지수 백오프 메타데이터를 영속화한다.
 */
export async function executeOfflineCrdtReconnectResync(
  input: OfflineCrdtReconnectResyncInput,
): Promise<OfflineCrdtReconnectResyncResult> {
  const nowMs = input.nowMs ?? Date.now();
  const maxRetries = Math.max(1, input.maxRetries ?? 5);

  // 1) Yjs CRDT 양방향 상태 벡터 차분 동기화 (오프라인 동안 누적된 로컬/원격 편집 병합)
  let crdtDeltaAppliedBytes = 0;
  if (input.remoteDocument) {
    const localVectorB64 = input.document.getStateVectorBase64();
    const remoteVectorB64 = input.remoteStateVectorBase64 ?? input.remoteDocument.getStateVectorBase64();
    const missingForLocal = input.remoteDocument.encodeMissingUpdate(localVectorB64);
    const missingForRemote = input.document.encodeMissingUpdate(remoteVectorB64);
    if (missingForLocal.byteLength > 0) {
      input.document.applyUpdate(missingForLocal, STUDIO_CRDT_ORIGIN_SYNC);
      crdtDeltaAppliedBytes += missingForLocal.byteLength;
    }
    if (missingForRemote.byteLength > 0) {
      input.remoteDocument.applyUpdate(missingForRemote, STUDIO_CRDT_ORIGIN_SYNC);
      crdtDeltaAppliedBytes += missingForRemote.byteLength;
    }
  }

  // 2) 구조화 컷 오프라인 큐 병합·중복 제거·삭제 후 수정 충돌 추출
  const queueEntries = input.queueEntries ?? [];
  const queueMergeResult = mergeOfflineSyncQueue(queueEntries, {
    acknowledgedIdempotencyKeys: input.acknowledgedIdempotencyKeys,
    deletedCutTombstones: input.deletedCutTombstones,
  });

  // 3) SQLite/OPFS Outbox 열거, 중복/기승인 제거, 백오프 대기 분리
  const rawOutbox = await input.outbox.list(input.scope, input.workId);
  const filteredOutbox = input.acknowledgedUpdateIds
    ? rawOutbox.filter((entry) => !input.acknowledgedUpdateIds?.has(entry.updateId))
    : rawOutbox;
  const dedupedOutbox = deduplicateOfflineCrdtUpdateRequests(filteredOutbox);
  const partitioned = partitionPendingCrdtUpdatesByBackoff({
    requests: dedupedOutbox,
    retryStateByUpdateId: input.retryStateByUpdateId,
    nowMs,
    maxRetries,
  });

  const maxFlushCount = input.maxFlushCount ?? partitioned.ready.length;
  const targets = partitioned.ready.slice(0, Math.max(0, maxFlushCount));
  const publishedUpdateIds: string[] = [];
  const failedUpdateIds: string[] = [];
  const retryFailedEntries: OfflineSyncQueueEntry[] = [];

  for (const request of targets) {
    try {
      await input.publishUpdate(request);
      publishedUpdateIds.push(request.updateId);
      await input.outbox.remove(input.scope, request.workId, request.updateId);
    } catch (error) {
      failedUpdateIds.push(request.updateId);
      const prevAttempt = input.retryStateByUpdateId?.get(request.updateId)?.attemptCount ?? 0;
      const attemptCount = prevAttempt + 1;
      const delayMs = computeOfflineCrdtResyncRetryDelayMs(attemptCount, input.backoff);
      const nextRetryAt = nowMs + delayMs;
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (input.outbox.recordRetry) {
        await input.outbox.recordRetry(input.scope, request.workId, request.updateId, {
          attemptCount,
          attemptedAt: nowMs,
          nextRetryAt,
          errorCode: "reconnect-publish-failed",
          errorMessage: errorMessage.slice(0, 120),
        });
      }
      retryFailedEntries.push({
        opId: request.updateId,
        idempotencyKey: `${request.workId}:${request.updateId}`,
        surface: "crdt-outbox",
        cutId: request.workId,
        kind: "patch",
        causalSequence: request.clientSequence,
        patch: {},
        actorId: input.scope,
        createdAtMs: nowMs,
        retryCount: prevAttempt,
        maxRetries,
        lastError: errorMessage,
      });
    }
  }

  const queueRetryPlan = planOfflineSyncRetrySchedule(retryFailedEntries, {
    nowMs,
    policy: {
      baseDelayMs: input.backoff?.minDelayMs ?? 300,
      maxDelayMs: input.backoff?.maxDelayMs ?? 30_000,
      maxRetries,
      jitterRatio: input.backoff?.jitterRatio ?? 0,
    },
  });

  return {
    loadedOutboxCount: rawOutbox.length,
    deduplicatedOutboxCount: dedupedOutbox.length,
    readyToPublishCount: partitioned.ready.length,
    deferredByBackoffCount: partitioned.deferred.length,
    publishedUpdateIds,
    failedUpdateIds,
    exhaustedUpdateIds: partitioned.exhausted.map((entry) => entry.updateId),
    crdtDeltaAppliedBytes,
    queueMergeResult,
    queueRetryPlan,
    conflicts: queueMergeResult.conflicts.map(summarizeConflict),
  };
}
