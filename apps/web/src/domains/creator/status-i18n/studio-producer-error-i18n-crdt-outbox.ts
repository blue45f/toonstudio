/** 실시간 전송 대기함의 오류를 사용자의 말로 바꾼다. */

import type { StudioCrdtOutboxErrorCode } from "../live/studio-crdt-outbox";
import { resolveProducerError } from "./studio-producer-error-i18n-live-crdt";

const OUTBOX_ERROR_KEYS: Readonly<Record<StudioCrdtOutboxErrorCode, string>> = {
  "persistence-timeout": "studio.producerError.liveOutbox.persistenceTimeout",
  "persistence-corrupted": "studio.producerError.liveOutbox.persistenceCorrupted",
  "capacity-exceeded": "studio.producerError.liveOutbox.capacityExceeded",
  "persistence-unavailable": "studio.producerError.liveOutbox.persistenceUnavailable",
  "idb-unavailable": "studio.producerError.liveOutbox.idbUnavailable",
  "read-unavailable": "studio.producerError.liveOutbox.readUnavailable",
  "scope-mismatch": "studio.producerError.liveOutbox.scopeMismatch",
  "pending-scope-mismatch": "studio.producerError.liveOutbox.pendingScopeMismatch",
  "retry-not-possible": "studio.producerError.liveOutbox.retryNotPossible",
  "request-failed": "studio.producerError.liveOutbox.requestFailed",
  "transaction-aborted": "studio.producerError.liveOutbox.transactionAborted",
  "transaction-failed": "studio.producerError.liveOutbox.transactionFailed",
  "open-failed": "studio.producerError.liveOutbox.openFailed",
  "upgrade-blocked": "studio.producerError.liveOutbox.upgradeBlocked",
  "emergency-copy-invalid": "studio.producerError.liveOutbox.emergencyCopyInvalid",
  "invalid-limits": "studio.producerError.liveOutbox.invalidLimits",
  "degraded-emergency-only": "studio.producerError.liveOutbox.degradedEmergencyOnly",
  "degraded-emergency-only-sqlite": "studio.producerError.liveOutbox.degradedEmergencyOnlySqlite",
  "degraded-fallback-legacy": "studio.producerError.liveOutbox.degradedFallbackLegacy",
  "degraded-fallback-sqlite": "studio.producerError.liveOutbox.degradedFallbackSqlite",
  "degraded-fallback-serialized": "studio.producerError.liveOutbox.degradedFallbackSerialized",
};

/** 코드별 ko 원문 템플릿 — 미등록 로케일·미해석 시 폴백이며 이관 전 원문과 동일하다. */
const OUTBOX_ERROR_KO: Readonly<Record<StudioCrdtOutboxErrorCode, string>> = {
  "persistence-timeout": "CRDT outbox 작업 시간이 초과됐어요.",
  "persistence-corrupted": "CRDT outbox에 손상된 미승인 변경이 있어 원고를 안전하게 열 수 없어요.",
  "capacity-exceeded": "CRDT outbox 한도를 초과했어요({entryCount}개, {totalBytes}바이트). 기존 변경은 삭제하지 않았어요.",
  "persistence-unavailable": "CRDT outbox가 복구 대기 중이에요.",
  "idb-unavailable": "이 브라우저에서는 IndexedDB를 사용할 수 없어 같은 탭의 긴급 사본만 유지해요.",
  "read-unavailable": "SQLite/OPFS CRDT 보관함 전체를 읽지 못해 긴급 사본만으로 원고를 열 수 없어요.",
  "scope-mismatch": "CRDT outbox scope가 문자열이 아니에요.",
  "pending-scope-mismatch": "CRDT outbox scope가 비어 있거나 허용 길이·문자 범위를 벗어났어요.",
  "retry-not-possible": "CRDT outbox retry metadata가 허용 범위를 벗어났어요.",
  "request-failed": "IndexedDB 요청이 실패했어요.",
  "transaction-aborted": "IndexedDB 작업이 취소됐어요.",
  "transaction-failed": "IndexedDB 작업이 실패했어요.",
  "open-failed": "CRDT outbox를 열지 못했어요.",
  "upgrade-blocked": "CRDT outbox 업그레이드가 다른 탭에 의해 차단됐어요.",
  "emergency-copy-invalid": "CRDT outbox 긴급 사본을 만들지 못했어요.",
  "invalid-limits": "CRDT outbox limits는 V12 상한 안의 양의 정수여야 해요.",
  "degraded-emergency-only": "일부 오프라인 변경은 아직 같은 탭의 긴급 사본에만 보관되어 있어요.",
  "degraded-emergency-only-sqlite": "일부 공동 편집 변경은 아직 같은 탭의 긴급 사본에만 보관되어 있어요.",
  "degraded-fallback-legacy": "오프라인 CRDT 보관함을 사용할 수 없어 같은 탭의 긴급 사본을 사용해요.",
  "degraded-fallback-sqlite": "SQLite/OPFS CRDT 보관함을 사용할 수 없어 같은 탭 사본만 남았어요.",
  "degraded-fallback-serialized": "오프라인 CRDT 보관함 대신 같은 탭의 긴급 사본을 사용해요.",
};

const OUTBOX_ERROR_NAMES: ReadonlySet<string> = new Set([
  "StudioCrdtOutboxError",
  "StudioCrdtOutboxUnavailableError",
  "StudioCrdtOutboxReadUnavailableError",
  "StudioCrdtOutboxTimeoutError",
  "StudioCrdtOutboxCorruptionError",
  "StudioCrdtOutboxCapacityError",
]);

/** 표시 지점 전용 해석 (live outbox): 구조화 오류를 직접 받는 표시 지점이 부른다. */
export function resolveStudioCrdtOutboxError(
  error: { readonly code: StudioCrdtOutboxErrorCode; readonly params?: Readonly<Record<string, string>> },
): string {
  return resolveProducerError(OUTBOX_ERROR_KEYS[error.code], OUTBOX_ERROR_KO[error.code], error.params);
}

/**
 * 표시 지점 전용 해석 (live outbox, 원인 객체 진입점): 생산자 오류 클래스를
 * 런타임 import하지 않고 이름+코드 덕 타이핑으로 판정한다(glb·live-raster 선례).
 * 해당하지 않으면 null — 호출자는 기존 메시지 경로(하위 생산자 패스스루)를 유지한다.
 */
export function resolveStudioCrdtOutboxErrorFromCause(cause: unknown): string | null {
  if (!cause || typeof cause !== "object") return null;
  const { name, code, params } = cause as { name?: unknown; code?: unknown; params?: unknown };
  if (typeof name !== "string" || !OUTBOX_ERROR_NAMES.has(name) || typeof code !== "string") return null;
  if (!Object.hasOwn(OUTBOX_ERROR_KEYS, code)) return null;
  return resolveStudioCrdtOutboxError({
    code: code as StudioCrdtOutboxErrorCode,
    params: params as Readonly<Record<string, string>> | undefined,
  });
}
