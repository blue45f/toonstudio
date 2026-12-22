import {
  dispatchStudioBg3dBatchToSidecar,
  type StudioBg3dBatchExecutionLane,
  type StudioBg3dNativeSidecarTransport,
  type StudioBg3dSidecarBatchDispatchOptions,
  type StudioBg3dSidecarBatchDispatchResult,
  type StudioBg3dSidecarBatchRequest,
  type StudioBg3dSidecarFallbackReason,
  type StudioBg3dSidecarGlbPreflightBatchResult,
  type StudioBg3dSidecarGlbPreflightItem,
  type StudioBg3dSidecarGpuVendor,
  type StudioBg3dSidecarLtBakeBatchResult,
  type StudioBg3dSidecarLtShotInput,
  type StudioBg3dSidecarNativeResultFor,
} from "./studio-bg3d-native-sidecar-batch-bridge";
import type { StudioBg3dShotBatchPlan } from "./studio-bg3d-shot-batch-plan";

export type StudioBg3dShotBatchQueueStatus = "pending" | "running" | "succeeded" | "failed";
export type StudioBg3dShotBatchFailureCode =
  | "scene-restore-failed"
  | "view-timeout"
  | "capture-failed"
  | "raster-failed"
  | "encode-failed"
  | "artifact-budget-exceeded"
  | "visibility-interrupted"
  | "unknown";

export const STUDIO_BG3D_SHOT_BATCH_MAX_ATTEMPTS = 1_000;

export interface StudioBg3dShotBatchQueueItem {
  readonly shotId: string;
  readonly status: StudioBg3dShotBatchQueueStatus;
  readonly attempts: number;
  readonly failureCode?: StudioBg3dShotBatchFailureCode;
}

export interface StudioBg3dShotBatchQueue {
  readonly version: 2;
  readonly resumeKey: string;
  readonly items: readonly StudioBg3dShotBatchQueueItem[];
}

function replaceItem(
  queue: StudioBg3dShotBatchQueue,
  shotId: string,
  replace: (item: StudioBg3dShotBatchQueueItem) => StudioBg3dShotBatchQueueItem | null,
): StudioBg3dShotBatchQueue | null {
  const index = queue.items.findIndex((item) => item.shotId === shotId);
  if (index < 0) return null;
  const nextItem = replace(queue.items[index]!);
  if (!nextItem) return null;
  const items = [...queue.items];
  items[index] = nextItem;
  return { ...queue, items };
}

export function createStudioBg3dShotBatchQueue(
  plan: StudioBg3dShotBatchPlan,
): StudioBg3dShotBatchQueue {
  return {
    version: 2,
    resumeKey: plan.resumeKey,
    items: plan.shots.map(({ shotId }) => ({
      shotId,
      status: "pending",
      attempts: 0,
    })),
  };
}

export function isStudioBg3dShotBatchQueueCompatible(
  queue: StudioBg3dShotBatchQueue,
  plan: StudioBg3dShotBatchPlan,
): boolean {
  return queue.version === 2 &&
    queue.resumeKey === plan.resumeKey &&
    queue.items.length === plan.shots.length &&
    queue.items.every((item, index) => item.shotId === plan.shots[index]?.shotId);
}

export function retryStudioBg3dShotBatchQueue(
  queue: StudioBg3dShotBatchQueue,
): StudioBg3dShotBatchQueue {
  return {
    ...queue,
    items: queue.items.map((item) => item.status === "succeeded"
      ? item
      : { shotId: item.shotId, status: "pending", attempts: item.attempts }),
  };
}

export function startStudioBg3dShotBatchQueueItem(
  queue: StudioBg3dShotBatchQueue,
  shotId: string,
): StudioBg3dShotBatchQueue | null {
  if (queue.items.some((item) => item.status === "running")) return null;
  return replaceItem(queue, shotId, (item) => item.status === "pending" &&
    item.attempts < STUDIO_BG3D_SHOT_BATCH_MAX_ATTEMPTS
    ? { shotId, status: "running", attempts: item.attempts + 1 }
    : null);
}

export function succeedStudioBg3dShotBatchQueueItem(
  queue: StudioBg3dShotBatchQueue,
  shotId: string,
): StudioBg3dShotBatchQueue | null {
  return replaceItem(queue, shotId, (item) => item.status === "running"
    ? { shotId, status: "succeeded", attempts: item.attempts }
    : null);
}

export function failStudioBg3dShotBatchQueueItem(
  queue: StudioBg3dShotBatchQueue,
  shotId: string,
  failureCode: StudioBg3dShotBatchFailureCode,
): StudioBg3dShotBatchQueue | null {
  return replaceItem(queue, shotId, (item) => item.status === "running"
    ? { shotId, status: "failed", attempts: item.attempts, failureCode }
    : null);
}

export function studioBg3dShotBatchQueueCompletedCount(
  queue: StudioBg3dShotBatchQueue,
): number {
  return queue.items.filter(({ status }) => status === "succeeded").length;
}

interface VisibilityDocumentLike {
  readonly visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

function visibilityAbortError(): Error {
  const error = new Error("컷 배치 표시 상태 대기를 취소했어요.");
  error.name = "AbortError";
  return error;
}

/** RAF-based capture must not enter a new shot while the browser has suspended a hidden tab. */
export function waitForStudioBg3dBatchDocumentVisible(
  visibilityDocument: VisibilityDocumentLike,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return Promise.reject(visibilityAbortError());
  if (visibilityDocument.visibilityState !== "hidden") return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      visibilityDocument.removeEventListener("visibilitychange", onVisibility);
      signal?.removeEventListener("abort", onAbort);
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const onVisibility = () => {
      if (visibilityDocument.visibilityState !== "hidden") finish(resolve);
    };
    const onAbort = () => finish(() => reject(visibilityAbortError()));
    visibilityDocument.addEventListener("visibilitychange", onVisibility);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface StudioBg3dShotBatchSidecarProvenance {
  readonly resumeKey: string;
  readonly requestKind: StudioBg3dSidecarBatchRequest["kind"];
  readonly executionLane: StudioBg3dBatchExecutionLane;
  readonly fallbackReason: StudioBg3dSidecarFallbackReason | null;
  readonly fallbackDetail: string | null;
  readonly sidecarVendor: StudioBg3dSidecarGpuVendor | null;
  readonly sequence: bigint | null;
  readonly roundTripUs: number;
  readonly actualLatencyUs: number | null;
  readonly frameBudgetUs: number;
  readonly packetFlags: number;
  readonly itemCount: number;
}

export interface StudioBg3dShotBatchSidecarHookOptions<
  TReq extends StudioBg3dSidecarBatchRequest,
  TFallback = StudioBg3dSidecarNativeResultFor<TReq>,
> extends StudioBg3dSidecarBatchDispatchOptions<TReq, TFallback> {
  /** `true`이면 LT 배치 완료 후 큐의 해당 샷 항목을 불변 상태 전이로 `succeeded` 처리한다. */
  readonly advanceQueue?: boolean;
  /** `lt-bake` 요청 샷 ID가 큐에 등록되어 있는지 사전 검증한다(기본 `true`). */
  readonly validateQueueMembership?: boolean;
}

export interface StudioBg3dShotBatchSidecarHookResult<TNative, TFallback = TNative> {
  readonly queue: StudioBg3dShotBatchQueue;
  readonly dispatch: StudioBg3dSidecarBatchDispatchResult<TNative, TFallback>;
  readonly provenance: StudioBg3dShotBatchSidecarProvenance;
}

function advanceQueueForCompletedLtShots(
  queue: StudioBg3dShotBatchQueue,
  shots: readonly StudioBg3dSidecarLtShotInput[],
): StudioBg3dShotBatchQueue {
  let nextQueue = queue;
  for (const shot of shots) {
    const current = nextQueue.items.find((item) => item.shotId === shot.shotId);
    if (!current || current.status === "succeeded") continue;
    if (current.status === "pending") {
      const started = startStudioBg3dShotBatchQueueItem(nextQueue, shot.shotId);
      if (!started) continue;
      const completed = succeedStudioBg3dShotBatchQueueItem(started, shot.shotId);
      if (completed) nextQueue = completed;
    } else if (current.status === "running") {
      const completed = succeedStudioBg3dShotBatchQueueItem(nextQueue, shot.shotId);
      if (completed) nextQueue = completed;
    }
  }
  return nextQueue;
}

/**
 * 샷 배치 큐의 LT 베이크 또는 GLB 프리플라이트 작업을 로컬 Native64 사이드카로 오프로딩하고,
 * 사이드카 미연결·예산 초과·타임아웃·CRC 오류 시 기존 브라우저 워커 경로로 명시적 출처(provenance)와 함께 폴백한다.
 *
 * 영속 복구 레코드의 엄격한 키 규약(`exactKeys`)을 지키기 위해 `StudioBg3dShotBatchQueue` 자체에는
 * 추가 필드를 넣지 않고 실행 출처를 별도 `provenance` 객체로 반환한다.
 */
export async function dispatchStudioBg3dShotBatchQueueToSidecar<
  TReq extends StudioBg3dSidecarBatchRequest,
  TFallback = StudioBg3dSidecarNativeResultFor<TReq>,
>(
  queue: StudioBg3dShotBatchQueue,
  request: TReq,
  options: StudioBg3dShotBatchSidecarHookOptions<TReq, TFallback>,
): Promise<StudioBg3dShotBatchSidecarHookResult<StudioBg3dSidecarNativeResultFor<TReq>, TFallback>> {
  const validateMembership = options.validateQueueMembership ?? true;
  if (request.kind === "lt-bake" && validateMembership) {
    const registeredShotIds = new Set(queue.items.map((item) => item.shotId));
    for (const shot of request.shots) {
      if (!registeredShotIds.has(shot.shotId)) {
        throw new RangeError(`샷 배치 큐(${queue.resumeKey})에 없는 shotId입니다: ${shot.shotId}`);
      }
    }
  }

  const dispatch = await dispatchStudioBg3dBatchToSidecar(request, options);
  const nextQueue = options.advanceQueue && request.kind === "lt-bake"
    ? advanceQueueForCompletedLtShots(queue, request.shots)
    : queue;

  const provenance: StudioBg3dShotBatchSidecarProvenance = Object.freeze({
    resumeKey: queue.resumeKey,
    requestKind: request.kind,
    executionLane: dispatch.executionLane,
    fallbackReason: dispatch.fallbackReason,
    fallbackDetail: dispatch.fallbackDetail,
    sidecarVendor: dispatch.sidecarVendor,
    sequence: dispatch.sequence,
    roundTripUs: dispatch.roundTripUs,
    actualLatencyUs: dispatch.actualLatencyUs,
    frameBudgetUs: dispatch.frameBudgetUs,
    packetFlags: dispatch.packetFlags,
    itemCount: request.kind === "lt-bake" ? request.shots.length : request.items.length,
  });

  return { queue: nextQueue, dispatch, provenance };
}

/** 샷 배치 큐의 멀티샷 LT 베이크를 Native64 사이드카 우선 경로로 실행한다. */
export function offloadStudioBg3dShotBatchLtBake<TFallback = StudioBg3dSidecarLtBakeBatchResult>(
  queue: StudioBg3dShotBatchQueue,
  shots: readonly StudioBg3dSidecarLtShotInput[],
  options: StudioBg3dShotBatchSidecarHookOptions<
    { readonly kind: "lt-bake"; readonly shots: readonly StudioBg3dSidecarLtShotInput[] },
    TFallback
  >,
): Promise<StudioBg3dShotBatchSidecarHookResult<StudioBg3dSidecarLtBakeBatchResult, TFallback>> {
  return dispatchStudioBg3dShotBatchQueueToSidecar(queue, { kind: "lt-bake", shots }, options);
}

/** 샷 배치 큐와 연동된 대량 GLB 프리플라이트를 Native64 사이드카 우선 경로로 실행한다. */
export function offloadStudioBg3dShotBatchGlbPreflight<
  TFallback = StudioBg3dSidecarGlbPreflightBatchResult,
>(
  queue: StudioBg3dShotBatchQueue,
  items: readonly StudioBg3dSidecarGlbPreflightItem[],
  options: StudioBg3dShotBatchSidecarHookOptions<
    { readonly kind: "glb-preflight"; readonly items: readonly StudioBg3dSidecarGlbPreflightItem[] },
    TFallback
  >,
): Promise<StudioBg3dShotBatchSidecarHookResult<StudioBg3dSidecarGlbPreflightBatchResult, TFallback>> {
  return dispatchStudioBg3dShotBatchQueueToSidecar(queue, { kind: "glb-preflight", items }, options);
}

export type { StudioBg3dNativeSidecarTransport };
