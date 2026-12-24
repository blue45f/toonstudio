import { assertGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

export type ScenarioFetchFn = (
  url: string,
  init?: RequestInit
) => Promise<Response>;
export const SCENARIO_RUNTIME_LIMITS = Object.freeze({
  jsonBytes: 2_000_000,
  imageBytes: 16_000_000,
  videoBytes: 64_000_000,
  timeoutMs: 45_000,
});

export function record(value: unknown): Readonly<Record<string, unknown>> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

/** 서버 주소와 토큰을 분리하고 자격증명·쿼리가 든 주소는 설정에 저장하지 않는다. */
export function sanitizeEndpointUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    )
      return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/u, "")}`;
  } catch {
    return null;
  }
}

export function safeRuntimeMediaUrl(value: string): string | null {
  if (value.length > 4096) return null;
  try {
    const parsed = new URL(value);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.hash
    )
      return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function isolatedRuntimeHeaders(token = "", json = false): Headers {
  const headers = new Headers({ Accept: "application/json" });
  if (json) headers.set("Content-Type", "application/json");
  if (token.trim()) headers.set("Authorization", `Bearer ${token.trim()}`);
  return headers;
}

export async function withRuntimeResponse<T>(
  fetchImpl: ScenarioFetchFn,
  url: string,
  init: RequestInit,
  consume: (response: Response) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  signal?.throwIfAborted();
  // 이 서버들로 보내는 쓰기 요청은 모두 글, 그림, 영상을 만드는 일이다.
  if (init.method === "POST") assertGenerativeAiOn();
  const controller = new AbortController();
  const relay = (): void => controller.abort(signal?.reason);
  signal?.addEventListener("abort", relay, { once: true });
  const timeout = setTimeout(
    () =>
      controller.abort(
        new DOMException("생성 서버 응답 시간이 초과되었어요.", "TimeoutError")
      ),
    SCENARIO_RUNTIME_LIMITS.timeoutMs
  );
  let rejectAborted: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectAborted = () =>
      reject(
        controller.signal.reason ??
          new DOMException("요청을 취소했어요.", "AbortError")
      );
    controller.signal.addEventListener("abort", rejectAborted, { once: true });
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetchImpl(url, {
          ...init,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
          cache: "no-store",
          signal: controller.signal,
        });
        controller.signal.throwIfAborted();
        const value = await consume(response);
        controller.signal.throwIfAborted();
        return value;
      })(),
      aborted,
    ]);
  } finally {
    controller.abort();
    clearTimeout(timeout);
    signal?.removeEventListener("abort", relay);
    if (rejectAborted)
      controller.signal.removeEventListener("abort", rejectAborted);
  }
}

export async function readRuntimeBytes(
  response: Response,
  max: number
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) {
    await response.body?.cancel();
    throw new Error("생성 서버 응답 크기가 제한을 넘었어요.");
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new Error("생성 서버 응답 크기가 제한을 넘었어요.");
      }
      chunks.push(item.value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export async function readRuntimeJson(response: Response): Promise<unknown> {
  const bytes = await readRuntimeBytes(
    response,
    SCENARIO_RUNTIME_LIMITS.jsonBytes
  );
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
export function requireRuntimeSuccess(response: Response): void {
  if (!response.ok)
    throw new Error(`생성 서버가 HTTP ${response.status} 오류를 반환했어요.`);
}
export function runtimeFailure(
  error: unknown,
  fallback: string
): { readonly ok: false; readonly reasonKo: string } {
  const known = error instanceof Error || error instanceof DOMException;
  if (known && error.name === "AbortError") throw error;
  return {
    ok: false,
    reasonKo: known ? error.message.slice(0, 400) : fallback,
  };
}
export async function waitForRuntimePoll(
  ms: number,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted();
  if (ms === 0) return;
  await new Promise<void>((resolve, reject) => {
    const aborted = (): void => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("취소", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", aborted);
      resolve();
    }, ms);
    signal?.addEventListener("abort", aborted, { once: true });
  });
}
