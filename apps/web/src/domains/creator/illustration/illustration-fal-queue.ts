import type { StudioLoraJobStorage } from "../ai/studio-lora-training";
import { studioLoraAccountScope, currentStudioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";

export type IllustrationFalModelId = "fal-ai/flux-lora" | "fal-ai/flux-lora/image-to-image";
export type IllustrationFalFetch = (url: string, init?: RequestInit) => Promise<Response>;

export class IllustrationFalQueueError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "IllustrationFalQueueError";
  }
}

export type IllustrationFalRecoveryState = "queued" | "running" | "completed" | "failed" | "cancel-requested" | "cancelled" | "not-found";

export interface IllustrationFalStoredReceipt {
  readonly version: 1 | 2;
  readonly actorId: string;
  readonly accountScope: string | null;
  readonly operationId: string;
  readonly modelId: IllustrationFalModelId;
  readonly fingerprint: string;
  readonly state: "submitting" | "submission-unknown" | "submitted" | "rejected" | "failed";
  readonly requestId?: string;
  readonly statusUrl?: string;
  readonly responseUrl?: string;
  readonly recoveryState?: IllustrationFalRecoveryState;
  readonly checkedAtIso?: string;
}

type PendingReceipt = IllustrationFalStoredReceipt & { readonly version: 2; readonly accountScope: string };

interface ReceiptOwner {
  readonly actorId: string;
  readonly accountScope: string;
  readonly sessionRevision?: number;
  readonly signal?: AbortSignal;
}

const QUEUE_ORIGIN = "https://queue.fal.run";
export const ILLUSTRATION_FAL_RECEIPT_PREFIX = "toonstudio:illustration:fal-receipt:";
export const ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT = "toonstudio:illustration:fal-receipts-changed";
const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/u;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function checkIllustrationFalAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("결과 대기를 중단했어요. 이미 접수된 fal 작업과 과금은 취소되지 않아요.", "AbortError");
}

function fail(code: string, message: string): never {
  throw new IllustrationFalQueueError(code, message);
}

export interface IllustrationFalScopeGuard {
  readonly signal: AbortSignal;
  readonly assertCurrent: () => void;
  readonly dispose: () => void;
}

/** 한 번 바뀐 연결은 원래 키로 돌아와도 진행 중 요청에 다시 사용할 수 없다. */
export function createIllustrationFalScopeGuard(
  input: ReceiptOwner,
  apiKey?: string,
): IllustrationFalScopeGuard {
  checkIllustrationFalAborted(input.signal);
  const controller = new AbortController();
  let invalidated = false;
  const observe = () => {
    if (!input.accountScope || getAuthUserId() !== input.actorId || currentStudioLoraAccountScope() !== input.accountScope
      || input.sessionRevision !== undefined && getAuthSessionRevision() !== input.sessionRevision
      || apiKey !== undefined && studioLoraAccountScope(apiKey, input.actorId) !== input.accountScope) {
      invalidated = true;
      controller.abort();
    }
  };
  const assertCurrent = () => {
    observe();
    if (invalidated) fail("account-scope-changed", "계정 또는 fal 키가 바뀌어 이 결과의 대기·적용을 중단했어요. 현재 계정의 학습 모델을 다시 선택해 주세요. 접수 기록은 보존했어요.");
    checkIllustrationFalAborted(controller.signal);
  };
  assertCurrent();
  const onAbort = () => controller.abort();
  input.signal?.addEventListener("abort", onAbort, { once: true });
  const unsubscribe = subscribeStudioLoraConnection(observe);
  return {
    signal: controller.signal,
    assertCurrent,
    dispose: () => { input.signal?.removeEventListener("abort", onAbort); unsubscribe(); },
  };
}

export async function readIllustrationBoundedResponse(response: Response, maximum: number, signal?: AbortSignal): Promise<Uint8Array> {
  checkIllustrationFalAborted(signal);
  const declared = response.headers.get("content-length");
  if (declared && (!/^\d+$/u.test(declared) || Number(declared) > maximum)) {
    fail("response-too-large", "제공자 응답이 허용된 크기를 넘었어요.");
  }
  const reader = response.body?.getReader();
  if (!reader) fail("invalid-response", "제공자가 빈 응답을 보냈어요.");
  const chunks: Uint8Array[] = [];
  let length = 0;
  let finished = false;
  const onAbort = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      checkIllustrationFalAborted(signal);
      const chunk = await reader.read();
      checkIllustrationFalAborted(signal);
      if (chunk.done) { finished = true; break; }
      length += chunk.value.byteLength;
      if (length > maximum) fail("response-too-large", "제공자 응답이 허용된 크기를 넘었어요.");
      chunks.push(chunk.value);
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

export async function readIllustrationFalQueueJson(response: Response, signal?: AbortSignal): Promise<unknown> {
  const bytes = await readIllustrationBoundedResponse(response, 65_536, signal);
  try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown; }
  catch { return fail("invalid-response", "fal 응답을 읽지 못했어요. 같은 요청으로 다시 확인해 주세요."); }
}

/** 하위 추론 경로가 있어도 조회 URL에는 owner/app만 들어간다. */
export function illustrationFalQueueUrl(modelId: IllustrationFalModelId, requestId: string, kind: "status" | "result"): string {
  if (!REQUEST_ID.test(requestId)) fail("invalid-response", "fal 요청 식별자가 올바르지 않아요.");
  const app = modelId.split("/").slice(0, 2).join("/");
  return `${QUEUE_ORIGIN}/${app}/requests/${requestId}${kind === "status" ? "/status" : ""}`;
}

function checkedReturnedUrl(value: unknown, expected: string): string {
  if (value === undefined || value === null) return expected;
  if (typeof value !== "string") fail("unsafe-queue-url", "fal 요청 조회 주소가 올바르지 않아 중단했어요.");
  let url: URL;
  try { url = new URL(value); }
  catch { return fail("unsafe-queue-url", "fal 요청 조회 주소가 올바르지 않아 중단했어요."); }
  if (url.origin !== QUEUE_ORIGIN || url.href !== expected || url.username || url.password) {
    fail("unsafe-queue-url", "fal 요청 조회 주소가 일치하지 않아 중단했어요. 다른 주소로 인증 키를 보내지 않았어요.");
  }
  return expected;
}

export function illustrationFalReceiptKey(input: { readonly actorId: string; readonly operationId: string }): string {
  if (!input.actorId || input.actorId.length > 256 || !REQUEST_ID.test(input.operationId)) {
    fail("invalid-receipt", "요청 기록의 계정 또는 식별자가 올바르지 않아요.");
  }
  return ILLUSTRATION_FAL_RECEIPT_PREFIX + encodeURIComponent(input.actorId) + ":" + input.operationId;
}

/** 목록·복구·기존 요청 확인이 같은 원문 검증을 사용한다. 구형 기록의 키 소유권은 추정하지 않는다. */
export function parseIllustrationFalReceipt(
  raw: string, expected: { readonly actorId: string; readonly operationId: string },
): IllustrationFalStoredReceipt {
  illustrationFalReceiptKey(expected);
  if (raw.length > 4096) fail("invalid-receipt", "요청 기록이 허용된 크기를 넘었어요. 원문을 보존했어요.");
  let value: unknown;
  try { value = JSON.parse(raw); }
  catch { return fail("invalid-receipt", "요청 기록을 읽지 못했어요. 중복 제출을 막기 위해 요청을 중단했어요."); }
  if (!object(value) || value["version"] !== 1 && value["version"] !== 2 || value["actorId"] !== expected.actorId
    || value["operationId"] !== expected.operationId || value["modelId"] !== "fal-ai/flux-lora" && value["modelId"] !== "fal-ai/flux-lora/image-to-image"
    || typeof value["fingerprint"] !== "string" || !/^[a-f0-9]{64}$/u.test(value["fingerprint"])) {
    fail("invalid-receipt", "요청 기록의 계정·식별자·모델·입력 해시를 확인하지 못했어요. 원문을 보존했어요.");
  }
  const accountScope = value["version"] === 2 ? value["accountScope"] : null;
  if (value["version"] === 2 && (typeof accountScope !== "string" || !/^fal:[a-f0-9]{64}$/u.test(accountScope))) {
    fail("invalid-receipt", "요청 기록의 fal 키 범위를 확인하지 못했어요. 원문을 보존했어요.");
  }
  const scope = typeof accountScope === "string" ? accountScope : null;
  const state = value["state"];
  if (state !== "submitting" && state !== "submission-unknown" && state !== "submitted" && state !== "rejected" && state !== "failed") {
    fail("invalid-receipt", "요청 상태를 읽지 못해 중복 제출을 중단했어요.");
  }
  const requestId = value["requestId"];
  if (requestId !== undefined && (typeof requestId !== "string" || !REQUEST_ID.test(requestId))
    || state === "submitted" && requestId === undefined
    || requestId === undefined && (value["statusUrl"] !== undefined || value["responseUrl"] !== undefined)) {
    fail("invalid-receipt", "기존 요청 식별자와 조회 주소를 확인하지 못했어요.");
  }
  const recoveryState = value["recoveryState"];
  const checkedAtIso = value["checkedAtIso"];
  if (recoveryState !== undefined && recoveryState !== "queued" && recoveryState !== "running" && recoveryState !== "completed"
    && recoveryState !== "failed" && recoveryState !== "cancel-requested" && recoveryState !== "cancelled" && recoveryState !== "not-found") {
    fail("invalid-receipt", "요청 복구 상태가 올바르지 않아요. 원문을 보존했어요.");
  }
  if ((recoveryState === undefined) !== (checkedAtIso === undefined)
    || checkedAtIso !== undefined && (typeof checkedAtIso !== "string" || checkedAtIso.length !== 24
      || !Number.isFinite(Date.parse(checkedAtIso)) || new Date(checkedAtIso).toISOString() !== checkedAtIso)
    || recoveryState !== undefined && requestId === undefined) {
    fail("invalid-receipt", "요청 상태를 확인한 기록이 올바르지 않아요. 원문을 보존했어요.");
  }
  const modelId = value["modelId"];
  return Object.freeze({ version: value["version"], actorId: expected.actorId, accountScope: scope,
    operationId: expected.operationId, modelId, fingerprint: value["fingerprint"], state,
    ...(typeof requestId === "string" ? { requestId,
      statusUrl: checkedReturnedUrl(value["statusUrl"], illustrationFalQueueUrl(modelId, requestId, "status")),
      responseUrl: checkedReturnedUrl(value["responseUrl"], illustrationFalQueueUrl(modelId, requestId, "result")),
    } : {}),
    ...(recoveryState !== undefined && typeof checkedAtIso === "string" ? { recoveryState, checkedAtIso } : {}),
  });
}

/** 저장 확인 뒤에만 접수·조회 상태를 발표한다. expectedRaw는 늦은 복구가 새 기록을 덮어쓰지 않게 한다. */
export function writeIllustrationFalReceipt(storage: StudioLoraJobStorage, key: string, receipt: PendingReceipt, expectedRaw?: string | null): string {
  if (key !== illustrationFalReceiptKey(receipt)) fail("invalid-receipt", "요청 기록의 저장 위치가 달라요.");
  const raw = JSON.stringify(receipt);
  parseIllustrationFalReceipt(raw, receipt);
  try {
    if (expectedRaw !== undefined && storage.getItem(key) !== expectedRaw) fail("receipt-conflict", "다른 화면에서 요청 기록이 바뀌었어요. 새 목록에서 다시 확인해 주세요.");
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) fail("storage-unavailable", "요청 기록의 저장을 확인하지 못했어요.");
  }
  catch (error) {
    if (error instanceof IllustrationFalQueueError) throw error;
    fail("storage-unavailable", "요청 기록을 저장하지 못했어요. fal 대시보드에서 접수 여부를 확인해 주세요. 자동 재제출은 하지 않아요.");
  }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(ILLUSTRATION_FAL_RECEIPTS_CHANGED_EVENT, { detail: { actorId: receipt.actorId } }));
  return raw;
}
