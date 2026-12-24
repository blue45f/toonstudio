import {
  STUDIO_ABR_IMPORT_LIMITS,
  StudioAbrImportError,
  isStudioAbrImportErrorCode,
  parseStudioAbrBuffer,
  type StudioAbrApproximation,
  type StudioAbrBrushCandidate,
  type StudioAbrImportResult,
} from "./studio-abr-import";
import { frozenStatusText } from "./studio-library-export-status-i18n";
import {
  STUDIO_ABR_WORKER_PROTOCOL_VERSION,
  type StudioAbrWorkerRequest,
  type StudioAbrWorkerResponse,
} from "./brush/abr-import-worker-protocol";

export const STUDIO_ABR_WORKER_TIMEOUT_MS = 45_000;
export type StudioAbrImportExecutionBackend = "worker" | "direct";

interface WorkerLike {
  postMessage(message: StudioAbrWorkerRequest, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  addEventListener(type: "error" | "messageerror", listener: () => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "error" | "messageerror", listener: () => void): void;
  terminate(): void;
}

export interface StudioAbrImportClientOptions {
  /** Fixed before the file is read. Browser product callers select `worker`. */
  readonly executionBackend?: StudioAbrImportExecutionBackend;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** Test/platform seam for the selected Worker backend. */
  readonly workerFactory?: (() => WorkerLike | null) | null;
  /** Explicit direct/reference provider; never used by the Worker backend. */
  readonly directImporter?: (
    bytes: ArrayBuffer,
  ) => StudioAbrImportResult | Promise<StudioAbrImportResult>;
}

function isResponse(value: unknown, requestId: number): value is StudioAbrWorkerResponse {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (
    record.version !== STUDIO_ABR_WORKER_PROTOCOL_VERSION
    || record.requestId !== requestId
    || typeof record.ok !== "boolean"
  ) return false;
  if (!record.ok) return isStudioAbrImportErrorCode(record.code);
  if (!record.result || typeof record.result !== "object") return false;
  const result = record.result as Record<string, unknown>;
  return Array.isArray(result.brushes)
    && Number.isSafeInteger(result.sourceBrushCount)
    && Number.isSafeInteger(result.sourceSampleCount)
    && Number.isSafeInteger(result.skippedBrushCount)
    && Number.isSafeInteger(result.approximatedBrushCount);
}

const APPROXIMATION_NAMES: Readonly<Record<StudioAbrApproximation, () => string>> = {
  cursorSpacing: () => frozenStatusText("studio.frozenStatus.brush.abrCursorSpacing", "커서 속도로 정하는 간격"),
  dualTipFlip: () => frozenStatusText("studio.frozenStatus.brush.abrDualTipFlip", "촉이 두 개인 브러시의 무작위 뒤집기"),
  erodibleTip: () => frozenStatusText("studio.frozenStatus.brush.abrErodibleTip", "닳는 촉의 모양"),
  fade: () => frozenStatusText("studio.frozenStatus.brush.abrFade", "정해진 도장 수만큼 바뀌는 페이드"),
  initialDirection: () => frozenStatusText("studio.frozenStatus.brush.abrInitialDirection", "처음 획 방향에 맞추는 각도"),
  initialRotation: () => frozenStatusText("studio.frozenStatus.brush.abrInitialRotation", "처음 펜 회전에 맞추는 각도"),
  mixerBrush: () => frozenStatusText("studio.frozenStatus.brush.abrMixerBrush", "혼합 브러시의 촉과 제어"),
  penRotation: () => frozenStatusText("studio.frozenStatus.brush.abrPenRotation", "펜 회전에 연결한 설정(회전을 아는 펜에서만 바뀜)"),
  penTilt: () => frozenStatusText("studio.frozenStatus.brush.abrPenTilt", "펜 기울기에 연결한 설정(기울기를 아는 펜에서만 바뀜)"),
  penWheel: () => frozenStatusText("studio.frozenStatus.brush.abrPenWheel", "펜 휠에 연결한 설정(휠이 있는 펜에서만 바뀜)"),
  smudgeBrush: () => frozenStatusText("studio.frozenStatus.brush.abrSmudgeBrush", "문지르기 브러시의 각도와 제어"),
  strokeColorControl: () => frozenStatusText("studio.frozenStatus.brush.abrStrokeColorControl", "획마다 한 번 정하는 색의 제어"),
  texturePattern: () => frozenStatusText("studio.frozenStatus.brush.abrTexturePattern", "텍스처 무늬 그림"),
  unknownControl: () => frozenStatusText("studio.frozenStatus.brush.abrUnknownControl", "알 수 없는 제어"),
};

/** 그대로 옮기지 못한 설정의 이름을 적은 안내. 모양이 원래와 다를 때 작가가 까닭을 알 수 있어야 한다. */
export function studioAbrApproximationNote({ brushes, approximatedBrushCount }: {
  readonly brushes: readonly Pick<StudioAbrBrushCandidate, "approximatedFeatures">[];
  readonly approximatedBrushCount: number;
}): string {
  const names = new Set(brushes.flatMap(({ approximatedFeatures }) => approximatedFeatures));
  const features = Array.from(names, (name) => APPROXIMATION_NAMES[name]()).join(", ");
  return frozenStatusText("studio.frozenStatus.brush.abrApproximated", { count: approximatedBrushCount, features }, "브러시 {count}개는 Photoshop과 다르게 그려질 수 있어요: {features}.");
}

function fileNameLooksLikeAbr(file: File): boolean {
  return /\.abr$/iu.test(file.name)
    || file.type === "application/x-photoshop"
    || file.type === "application/octet-stream";
}

function defaultWorkerFactory(): WorkerLike {
  return new Worker(new URL("./brush/abr-import.worker.ts", import.meta.url), { type: "module" });
}

/**
 * Decode ABR away from the interaction thread. A one-shot worker is deliberately terminated after
 * every import so malformed third-party parsers cannot retain memory or state across files.
 */
export async function importStudioAbrFile(
  file: File,
  options: StudioAbrImportClientOptions = {}
): Promise<StudioAbrImportResult> {
  const executionBackend = options.executionBackend ?? "worker";
  if (executionBackend !== "worker" && executionBackend !== "direct") {
    throw new TypeError("ABR 가져오기 실행 backend가 올바르지 않아요.");
  }
  if (!fileNameLooksLikeAbr(file)) throw new StudioAbrImportError("file-type");
  if (file.size === 0) throw new StudioAbrImportError("empty");
  if (file.size > STUDIO_ABR_IMPORT_LIMITS.maxBytes) throw new StudioAbrImportError("file-size");
  if (options.signal?.aborted) throw new StudioAbrImportError("aborted");
  const bytes = await file.arrayBuffer();
  if (options.signal?.aborted) throw new StudioAbrImportError("aborted");
  if (executionBackend === "direct") {
    return (options.directImporter ?? parseStudioAbrBuffer)(bytes);
  }

  const factory = options.workerFactory === undefined
    ? defaultWorkerFactory
    : options.workerFactory;
  if (!factory) throw new StudioAbrImportError("worker");
  let createdWorker: WorkerLike | null;
  try {
    createdWorker = factory();
  } catch (cause) {
    throw new StudioAbrImportError("worker", { cause });
  }
  if (!createdWorker) throw new StudioAbrImportError("worker");
  const worker = createdWorker;
  const requestId = 1;
  const timeoutMs = Math.max(1_000, Math.min(120_000, options.timeoutMs ?? STUDIO_ABR_WORKER_TIMEOUT_MS));
  return new Promise<StudioAbrImportResult>((resolve, reject) => {
    let settled = false;
    const finish = (result: { ok: true; value: StudioAbrImportResult } | { ok: false; error: Error }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", onAbort);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onFailure);
      worker.removeEventListener("messageerror", onFailure);
      worker.terminate();
      if (result.ok) resolve(result.value);
      else reject(result.error);
    };
    const onMessage = (event: MessageEvent<unknown>) => {
      if (!isResponse(event.data, requestId)) {
        finish({ ok: false, error: new StudioAbrImportError("worker") });
        return;
      }
      const response = event.data;
      if (response.ok) finish({ ok: true, value: response.result });
      else finish({ ok: false, error: new StudioAbrImportError(response.code) });
    };
    const onFailure = () => finish({ ok: false, error: new StudioAbrImportError("worker") });
    const onAbort = () => finish({ ok: false, error: new StudioAbrImportError("aborted") });
    const timeout = setTimeout(
      () => finish({ ok: false, error: new StudioAbrImportError("timeout") }),
      timeoutMs
    );
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onFailure);
    worker.addEventListener("messageerror", onFailure);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const request: StudioAbrWorkerRequest = {
      version: STUDIO_ABR_WORKER_PROTOCOL_VERSION,
      requestId,
      bytes,
    };
    try {
      worker.postMessage(request, [bytes]);
    } catch {
      finish({ ok: false, error: new StudioAbrImportError("worker") });
    }
  });
}
