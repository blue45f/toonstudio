import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { browserStudioLoraJobStorage, type StudioLoraJobStorage } from "../ai/studio-lora-training";

import {
  ILLUSTRATION_FAL_RECEIPT_PREFIX,
  ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT,
  IllustrationFalQueueError,
  illustrationFalReceiptKey,
  parseIllustrationFalReceipt,
  writeIllustrationFalReceipt,
  type IllustrationFalRecoveryState,
  type IllustrationFalScopeGuard,
  type IllustrationFalStoredReceipt,
} from "./illustration-fal-queue";

const MAX_STORAGE_KEYS = 10_000;
const MAX_ACTOR_RECEIPTS = 200;

export interface IllustrationFalReceiptRow {
  readonly actorId: string;
  readonly accountScope: string | null;
  readonly operationId: string;
  readonly modelId: IllustrationFalStoredReceipt["modelId"];
  readonly state: IllustrationFalStoredReceipt["state"];
  readonly requestId?: string;
  readonly recoveryState?: IllustrationFalRecoveryState;
  readonly checkedAtIso?: string;
  readonly access: "current" | "different-scope" | "unverified";
}

export interface IllustrationFalReceiptSnapshot {
  readonly storage: StudioLoraJobStorage;
  readonly key: string;
  readonly raw: string;
  readonly receipt: IllustrationFalStoredReceipt;
}

type EnumerableReceiptStorage = StudioLoraJobStorage & Pick<Storage, "length" | "key">;

function isEnumerable(storage: StudioLoraJobStorage): storage is EnumerableReceiptStorage {
  return "length" in storage && typeof storage.length === "number" && "key" in storage && typeof storage.key === "function";
}

function storageFailure(): never {
  throw new IllustrationFalQueueError("storage-unavailable", "요청 기록을 읽을 수 없어요. 기존 기록을 보존했으며 새 생성 요청은 보내지 않았어요.");
}

export function illustrationFalRecoveryStorage(storage?: StudioLoraJobStorage | null): StudioLoraJobStorage {
  const resolved = storage === undefined ? browserStudioLoraJobStorage() : storage;
  if (!resolved) storageFailure();
  return resolved;
}

export function readStoredIllustrationFalReceipt(
  storage: StudioLoraJobStorage, actorId: string, operationId: string,
): IllustrationFalReceiptSnapshot {
  const key = illustrationFalReceiptKey({ actorId, operationId });
  let raw: string | null;
  try { raw = storage.getItem(key); }
  catch { return storageFailure(); }
  if (raw === null) throw new IllustrationFalQueueError("receipt-missing", "이 요청의 기록을 찾지 못했어요. 새 요청으로 대체하지 않았어요.");
  const receipt = parseIllustrationFalReceipt(raw, { actorId, operationId });
  return { storage, key, raw, receipt };
}

/** 다른 계정의 원문은 읽지 않는다. 제한·손상·읽기 실패를 빈 목록으로 바꾸지 않는다. */
export function readStoredIllustrationFalReceipts(storage: StudioLoraJobStorage, actorId: string): readonly IllustrationFalReceiptSnapshot[] {
  // actor 검증은 실제 저장 키를 만드는 함수와 같게 유지한다.
  illustrationFalReceiptKey({ actorId, operationId: "scope-check" });
  const prefix = ILLUSTRATION_FAL_RECEIPT_PREFIX + encodeURIComponent(actorId) + ":";
  try {
    if (!isEnumerable(storage)) storageFailure();
    const count = storage.length;
    if (!Number.isSafeInteger(count) || count < 0 || count > MAX_STORAGE_KEYS) {
      throw new IllustrationFalQueueError("receipt-list-too-large", "기기 요청 기록이 목록 조회 한도를 넘었어요. 기록은 삭제하지 않았어요.");
    }
    const keys = new Set<string>();
    for (let index = 0; index < count; index += 1) {
      const key = storage.key(index);
      if (key === null) throw new IllustrationFalQueueError("receipt-conflict", "목록을 읽는 동안 기기 기록이 바뀌었어요. 다시 확인해 주세요.");
      if (!key.startsWith(prefix)) continue;
      keys.add(key);
      if (keys.size > MAX_ACTOR_RECEIPTS) {
        throw new IllustrationFalQueueError("receipt-list-too-large", "이 계정의 요청 기록이 200건을 넘었어요. 원문은 보존했으며 fal 작업 내역에서도 확인할 수 있어요.");
      }
    }
    if (storage.length !== count) throw new IllustrationFalQueueError("receipt-conflict", "목록을 읽는 동안 기기 기록이 바뀌었어요. 다시 확인해 주세요.");
    return Object.freeze([...keys].reverse().map((key) => readStoredIllustrationFalReceipt(storage, actorId, key.slice(prefix.length))));
  } catch (error) {
    if (error instanceof IllustrationFalQueueError) throw error;
    return storageFailure();
  }
}

export function illustrationFalReceiptRow(receipt: IllustrationFalStoredReceipt, accountScope: string): IllustrationFalReceiptRow {
  return Object.freeze({
    actorId: receipt.actorId, accountScope: receipt.accountScope, operationId: receipt.operationId,
    modelId: receipt.modelId, state: receipt.state,
    ...(receipt.requestId ? { requestId: receipt.requestId } : {}),
    ...(receipt.recoveryState ? { recoveryState: receipt.recoveryState, checkedAtIso: receipt.checkedAtIso } : {}),
    access: receipt.version !== 2 || !receipt.accountScope ? "unverified"
      : receipt.accountScope === accountScope ? "current" : "different-scope",
  });
}

/** 원문에 이미 있는 부가 필드를 유지하며, 시작 후 바뀐 영수증에는 복구 결과를 쓰지 않는다. */
export function recordIllustrationFalRecoveryState(
  snapshot: IllustrationFalReceiptSnapshot, state: IllustrationFalRecoveryState, scope: IllustrationFalScopeGuard,
): IllustrationFalStoredReceipt {
  scope.assertCurrent();
  const receipt = snapshot.receipt;
  if (receipt.version !== 2 || !receipt.accountScope) {
    throw new IllustrationFalQueueError("receipt-scope-mismatch", "현재 fal 키의 소유권을 확인하지 못한 기록은 수정하지 않아요.");
  }
  const original: unknown = JSON.parse(snapshot.raw);
  if (!original || typeof original !== "object" || Array.isArray(original)) throw new IllustrationFalQueueError("invalid-receipt", "요청 기록 원문을 확인하지 못했어요.");
  const recoveryState = (receipt.recoveryState === "cancel-requested" || receipt.recoveryState === "completed")
    && (state === "queued" || state === "running")
    ? receipt.recoveryState : state;
  const next = { ...original, ...receipt, version: 2 as const, accountScope: receipt.accountScope,
    recoveryState, checkedAtIso: new Date().toISOString() };
  writeIllustrationFalReceipt(snapshot.storage, snapshot.key, next, snapshot.raw);
  scope.assertCurrent();
  return next;
}

export function subscribeIllustrationFalReceipts(actorId: string | null | undefined, listener: () => void): () => void {
  if (!actorId || typeof window === "undefined") return () => undefined;
  const prefix = ILLUSTRATION_FAL_RECEIPT_PREFIX + encodeURIComponent(actorId) + ":";
  const onStorage = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(prefix)) listener(); };
  const onChanged = (event: Event) => {
    const detail: unknown = event instanceof CustomEvent ? event.detail : null;
    if (detail && typeof detail === "object" && "actorId" in detail && detail.actorId === actorId) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, onChanged);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, onChanged);
    window.removeEventListener("focus", listener);
  };
}

/** 접수 시점에 캡처한 소유 범위에 기록한다. 프롬프트·키·가중치 주소는 저장하지 않는다. */
export function saveAcceptedIllustrationGeneration(actorId: string, accountScope: string, requestId: string, fingerprint: string): void {
  const receipt = {
    version: 2, actorId, accountScope, operationId: crypto.randomUUID(), requestId,
    modelId: "fal-ai/flux-lora", state: "submitted",
    fingerprint: sha256HexPortable(new TextEncoder().encode(fingerprint)),
  } as const;
  writeIllustrationFalReceipt(illustrationFalRecoveryStorage(), illustrationFalReceiptKey(receipt), receipt, null);
}
