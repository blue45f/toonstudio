import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import type { StudioLoraJobStorage } from "../ai/studio-lora-training";

import { readIllustrationFalGeneratedImage } from "./illustration-fal-image";
import {
  createIllustrationFalScopeGuard, IllustrationFalQueueError, illustrationFalQueueUrl,
  readIllustrationFalQueueJson,
  type IllustrationFalFetch, type IllustrationFalScopeGuard,
} from "./illustration-fal-queue";
import {
  illustrationFalReceiptRow, illustrationFalRecoveryStorage, readStoredIllustrationFalReceipt,
  readStoredIllustrationFalReceipts, recordIllustrationFalRecoveryState,
  type IllustrationFalReceiptRow, type IllustrationFalReceiptSnapshot,
} from "./illustration-fal-receipts";

type IllustrationGenerationResult = Awaited<ReturnType<typeof readIllustrationFalGeneratedImage>> & { model: string };

export { subscribeIllustrationFalReceipts } from "./illustration-fal-receipts";
export type { IllustrationFalReceiptRow } from "./illustration-fal-receipts";

export interface IllustrationFalRecoveryScope {
  readonly actorId: string;
  readonly accountScope: string;
  readonly signal?: AbortSignal;
}

export interface IllustrationFalRecoveryDependencies {
  readonly storage?: StudioLoraJobStorage | null;
  readonly fetchImpl?: IllustrationFalFetch;
  readonly loadApiKey?: () => string;
}

export type IllustrationFalQueryResult =
  | { readonly state: "completed"; readonly receipt: IllustrationFalReceiptRow; readonly result: IllustrationGenerationResult; readonly assertReceiptCurrent: () => void }
  | { readonly state: "queued" | "running" | "failed" | "cancelled" | "not-found"; readonly receipt: IllustrationFalReceiptRow };

interface RecoveryContext {
  readonly scope: IllustrationFalScopeGuard;
  readonly snapshot: IllustrationFalReceiptSnapshot;
  readonly apiKey: string;
  readonly fetchImpl: IllustrationFalFetch;
  readonly requestId: string;
}

function recoveryGuard(input: IllustrationFalRecoveryScope, deps: IllustrationFalRecoveryDependencies) {
  const apiKey = (deps.loadApiKey ?? loadStudioFalApiKey)();
  const scope = createIllustrationFalScopeGuard(input, apiKey);
  return { scope, apiKey };
}

/** 원장 읽기에는 네트워크가 없다. 다른 키·범위 없는 구형 기록은 차단된 항목으로만 표시한다. */
export function listIllustrationFalReceipts(
  input: IllustrationFalRecoveryScope, deps: IllustrationFalRecoveryDependencies = {},
): readonly IllustrationFalReceiptRow[] {
  const { scope } = recoveryGuard(input, deps);
  try {
    const snapshots = readStoredIllustrationFalReceipts(illustrationFalRecoveryStorage(deps.storage), input.actorId);
    scope.assertCurrent();
    return Object.freeze(snapshots.map(({ receipt }) => illustrationFalReceiptRow(receipt, input.accountScope)));
  } finally { scope.dispose(); }
}

function startRecovery(input: IllustrationFalRecoveryScope, operationId: string, deps: IllustrationFalRecoveryDependencies): RecoveryContext {
  const { scope, apiKey } = recoveryGuard(input, deps);
  try {
    const snapshot = readStoredIllustrationFalReceipt(illustrationFalRecoveryStorage(deps.storage), input.actorId, operationId);
    if (snapshot.receipt.version !== 2 || snapshot.receipt.accountScope !== input.accountScope) {
      throw new IllustrationFalQueueError("receipt-scope-mismatch", "이 요청을 접수한 계정·fal 키 범위가 현재 연결과 달라요. 기존 기록은 보존했어요.");
    }
    if (!snapshot.receipt.requestId || snapshot.receipt.state !== "submitted") {
      throw new IllustrationFalQueueError("submission-unknown", "접수된 요청 ID를 확인할 수 없어요. fal 작업 내역을 확인해 주세요. 새 생성 요청은 보내지 않았어요.");
    }
    scope.assertCurrent();
    return { scope, apiKey, snapshot, requestId: snapshot.receipt.requestId,
      fetchImpl: deps.fetchImpl ?? ((url, init) => globalThis.fetch(url, init)) };
  } catch (error) { scope.dispose(); throw error; }
}

async function getQueueResponse(url: string, context: RecoveryContext): Promise<{ readonly found: boolean; readonly payload?: unknown }> {
  context.scope.assertCurrent();
  let response: Response;
  try {
    response = await context.fetchImpl(url, { method: "GET", headers: { Authorization: `Key ${context.apiKey.trim()}` },
      signal: context.scope.signal, credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" });
  } catch {
    context.scope.assertCurrent();
    throw new IllustrationFalQueueError("network-error", "기존 fal 요청을 조회하지 못했어요. 새 생성 요청 없이 다시 확인할 수 있어요.");
  }
  context.scope.assertCurrent();
  if (response.status === 404) {
    await response.body?.cancel();
    context.scope.assertCurrent();
    return { found: false };
  }
  if (!response.ok) throw new IllustrationFalQueueError("provider-error", `fal 요청 조회에 실패했어요(HTTP ${response.status}). 새로 제출하지 않았어요.`);
  const payload = await readIllustrationFalQueueJson(response, context.scope.signal);
  context.scope.assertCurrent();
  return { found: true, payload };
}

/** 요청 ID만 사용해 한 번 조회한다. 원본 입력이 없는 영수증에서도 유료 제출 경로를 호출하지 않는다. */
export async function queryIllustrationFalReceipt(
  input: IllustrationFalRecoveryScope, operationId: string, deps: IllustrationFalRecoveryDependencies = {},
): Promise<IllustrationFalQueryResult> {
  const context = startRecovery(input, operationId, deps);
  const { scope, snapshot, requestId } = context;
  const finish = (state: "queued" | "running" | "failed" | "cancelled" | "not-found") => ({ state,
    receipt: illustrationFalReceiptRow(recordIllustrationFalRecoveryState(snapshot, state, scope), input.accountScope) });
  try {
    if (snapshot.receipt.recoveryState === "cancelled") {
      return { state: "cancelled", receipt: illustrationFalReceiptRow(snapshot.receipt, input.accountScope) };
    }
    const status = await getQueueResponse(illustrationFalQueueUrl(snapshot.receipt.modelId, requestId, "status"), context);
    if (!status.found) return finish("not-found");
    const payload = status.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || !("status" in payload)) {
      throw new IllustrationFalQueueError("invalid-response", "fal 요청 상태를 확인하지 못했어요. 기존 기록은 보존했어요.");
    }
    if (payload.status === "IN_QUEUE") return finish("queued");
    if (payload.status === "IN_PROGRESS") return finish("running");
    if (payload.status !== "COMPLETED") throw new IllustrationFalQueueError("invalid-response", "알 수 없는 fal 요청 상태예요. 새로 제출하지 않았어요.");
    if ("error" in payload && payload.error !== undefined && payload.error !== null) return finish("failed");
    const output = await getQueueResponse(illustrationFalQueueUrl(snapshot.receipt.modelId, requestId, "result"), context);
    if (!output.found) return finish("not-found");
    scope.assertCurrent();
    const image = await readIllustrationFalGeneratedImage(output.payload, context.fetchImpl, scope);
    scope.assertCurrent();
    const receipt = recordIllustrationFalRecoveryState(snapshot, "completed", scope);
    const completed = readStoredIllustrationFalReceipt(snapshot.storage, input.actorId, operationId);
    const assertReceiptCurrent = () => {
      if (completed.receipt.requestId !== requestId || completed.receipt.accountScope !== input.accountScope
        || completed.receipt.fingerprint !== snapshot.receipt.fingerprint || completed.receipt.recoveryState !== "completed"
        || completed.storage.getItem(completed.key) !== completed.raw) {
        throw new IllustrationFalQueueError("receipt-conflict", "접수 기록이 바뀌었어요. 현재 기록에서 결과를 다시 조회해 주세요.");
      }
    };
    assertReceiptCurrent();
    // 구형 영수증에 없는 도구·화풍·가중치·scale을 현재 선택 모델로 추정하지 않는다.
    return { state: "completed", assertReceiptCurrent, receipt: illustrationFalReceiptRow(receipt, input.accountScope), result: { ...image, model: receipt.modelId } };
  } catch (error) { scope.assertCurrent(); throw error; }
  finally { scope.dispose(); }
}
