import { extname } from "node:path";

import { isStudioOfflinePreparationReport } from "../../apps/web/src/shared/lib/studio-offline-protocol";

const MIME: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".vrm": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
};

/** 검사 서버도 필수 오프라인 글꼴의 실제 콘텐츠 형식을 제공한다. */
export function studioServiceWorkerAssetContentType(file: string): string {
  return MIME[extname(file)] ?? "application/octet-stream";
}

export interface StudioServiceWorkerMessageResult {
  readonly status: "reply" | "timeout" | "no-controller" | "error";
  readonly elapsedMs: number;
  readonly payload?: unknown;
  readonly error?: string;
}

/** page.evaluate에 직접 전달하므로 이 함수 안에서는 외부 식별자를 참조하지 않는다. */
export async function requestStudioServiceWorkerMessage({ message, timeoutMs }: {
  readonly message: { readonly type: string; readonly urls?: readonly string[] };
  readonly timeoutMs: number;
}): Promise<StudioServiceWorkerMessageResult> {
  const started = Date.now();
  const controller = navigator.serviceWorker?.controller;
  if (!controller) return { status: "no-controller", elapsedMs: Date.now() - started };
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    let finished = false;
    // 객체 메서드는 tsx가 외부 __name 도우미를 삽입하지 않아 브라우저 직렬화에도 독립적이다.
    const completion = {
      finish(result: Omit<StudioServiceWorkerMessageResult, "elapsedMs">): void {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        channel.port1.onmessage = null;
        channel.port1.onmessageerror = null;
        channel.port1.close();
        channel.port2.close();
        resolve({ ...result, elapsedMs: Date.now() - started });
      },
    };
    const timer = setTimeout(() => completion.finish({ status: "timeout" }), timeoutMs);
    channel.port1.onmessage = (event: MessageEvent<unknown>) => completion.finish({ status: "reply", payload: event.data });
    channel.port1.onmessageerror = () => completion.finish({ status: "error", error: "서비스 워커 응답을 해석할 수 없습니다." });
    try {
      controller.postMessage(message, [channel.port2]);
    } catch (error) {
      completion.finish({ status: "error", error: String(error) });
    }
  });
}

export function studioServiceWorkerReplyRecord(result: StudioServiceWorkerMessageResult): Record<string, unknown> | null {
  return result.status === "reply" && result.payload !== null && typeof result.payload === "object" && !Array.isArray(result.payload)
    ? result.payload as Record<string, unknown>
    : null;
}

export function isCompleteStudioOfflinePreparation(result: StudioServiceWorkerMessageResult): boolean {
  return result.status === "reply" && isStudioOfflinePreparationReport(result.payload) && result.payload.complete;
}

export interface StudioServiceWorkerWarmUpResult {
  readonly status: "ready" | "timeout" | "error";
  readonly elapsedMs: number;
  readonly attempts: number;
  readonly state: Record<string, unknown> | null;
  readonly request: StudioServiceWorkerMessageResult | null;
}

/** load 이벤트와 분리된 예열 완료를 기다린다. 재탐색하거나 실패한 예열을 다시 시작하지 않는다. */
export async function waitForStudioServiceWorkerWarmUp(
  inspect: (timeoutMs: number) => Promise<StudioServiceWorkerMessageResult>,
  { timeoutMs = 30_000, intervalMs = 200 }: { readonly timeoutMs?: number; readonly intervalMs?: number } = {},
): Promise<StudioServiceWorkerWarmUpResult> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error("서비스 워커 예열 검사에는 양수 제한 시간과 조회 간격이 필요합니다.");
  }
  const started = Date.now();
  const deadline = started + timeoutMs;
  let attempts = 0;
  let state: Record<string, unknown> | null = null;
  let request: StudioServiceWorkerMessageResult | null = null;
  const result = (status: StudioServiceWorkerWarmUpResult["status"]): StudioServiceWorkerWarmUpResult => ({
    status, elapsedMs: Date.now() - started, attempts, state, request,
  });
  while (Date.now() < deadline) {
    const remaining = deadline - Date.now();
    const inspectionStarted = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    attempts += 1;
    try {
      // 브라우저 평가 자체가 멈춰도 전체 대기 예산을 넘기지 않는다.
      request = await Promise.race([
        Promise.resolve().then(() => inspect(Math.min(5_000, remaining))),
        new Promise<StudioServiceWorkerMessageResult>((resolve) => {
          timer = setTimeout(() => resolve({ status: "timeout", elapsedMs: Date.now() - inspectionStarted }), remaining);
        }),
      ]);
    } catch (error) {
      request = { status: "error", elapsedMs: Date.now() - inspectionStarted, error: String(error) };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (request.status !== "reply") return result(request.status === "timeout" ? "timeout" : "error");
    state = studioServiceWorkerReplyRecord(request);
    const entries = state?.entries;
    const data = entries && typeof entries === "object" && "data" in entries ? entries.data : null;
    if (typeof state?.warmUpStarted !== "boolean" || typeof data !== "number" || !Number.isFinite(data) || data < 0) {
      return result("error");
    }
    if (state.warmUpStarted && data > 0 && Date.now() <= deadline) return result("ready");
    const delay = Math.min(intervalMs, deadline - Date.now());
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return result("timeout");
}
