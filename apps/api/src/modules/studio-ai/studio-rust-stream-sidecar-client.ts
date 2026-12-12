/**
 * NestJS(`apps/api/src/modules/studio-ai`) ↔ 64-bit Rust 스트리밍 사이드카(`crates/studio-ai-stream-gateway`)
 * 제로오버헤드 SSE·하이브리드 GraphRAG·Capability Gateway 브리지 클라이언트.
 */

export type RustSidecarSseFrame =
  | { readonly event: "meta"; readonly provider: string; readonly model: string; readonly failover_from?: string | null }
  | { readonly event: "delta"; readonly text: string }
  | { readonly event: "usage"; readonly usage: { readonly prompt_tokens: number; readonly completion_tokens: number; readonly total_tokens: number } }
  | { readonly event: "done"; readonly stop_reason: string };

export interface StudioRustSidecarConfig {
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly gatewayToken: string;
}

export class StudioRustSidecarError extends Error {
  constructor(
    message: string,
    readonly code:
      | "SIDECAR_NOT_CONFIGURED"
      | "SIDECAR_INVALID_URL"
      | "SIDECAR_CONNECT_FAILED"
      | "SIDECAR_REJECTED"
      | "SIDECAR_STREAM_INTERRUPTED"
      | "SIDECAR_ABORTED",
    readonly firstTokenEmitted: boolean,
  ) {
    super(message);
    this.name = "StudioRustSidecarError";
  }

  /** 첫 토큰이 송출되기 전 연결 거부·미구성 상태일 때만 중복 과금 위험 없이 기존 로컬 TS 경로로 폴백할 수 있다. */
  get canFallbackBeforeFirstToken(): boolean {
    return (
      !this.firstTokenEmitted
      && (this.code === "SIDECAR_NOT_CONFIGURED" || this.code === "SIDECAR_CONNECT_FAILED")
    );
  }
}

type EnvRecord = Partial<Record<string, string | undefined>>;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * `STUDIO_AI_RS_SIDECAR_URL`과 `STUDIO_AI_RS_GATEWAY_TOKEN`을 fail-closed로 검증한다.
 * 공개 `https:` 또는 로컬 루프백 사이드카(`http://127.0.0.1`, `http://[::1]`)만 허용한다.
 */
export function resolveStudioRustSidecarConfig(
  env: EnvRecord = process.env,
): StudioRustSidecarConfig {
  const rawUrl = env.STUDIO_AI_RS_SIDECAR_URL?.trim() ?? "";
  const rawToken = env.STUDIO_AI_RS_GATEWAY_TOKEN?.trim() ?? "";
  if (!rawUrl || !rawToken) {
    return { enabled: false, baseUrl: "", gatewayToken: "" };
  }
  if (rawToken.length < 16 || hasControlChars(rawToken) || hasControlChars(rawUrl)) {
    throw new StudioRustSidecarError(
      "Rust AI 사이드카 토큰 또는 URL 형식이 유효하지 않습니다.",
      "SIDECAR_INVALID_URL",
      false,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new StudioRustSidecarError(
      "Rust AI 사이드카 URL을 파싱할 수 없습니다.",
      "SIDECAR_INVALID_URL",
      false,
    );
  }
  if (
    parsed.username
    || parsed.password
    || rawUrl.includes("?")
    || rawUrl.includes("#")
  ) {
    throw new StudioRustSidecarError(
      "Rust AI 사이드카 URL에는 자격증명·쿼리·프래그먼트를 포함할 수 없습니다.",
      "SIDECAR_INVALID_URL",
      false,
    );
  }
  const isHttps = parsed.protocol === "https:";
  const isLoopbackHttp =
    parsed.protocol === "http:"
    && (parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]");
  if (!isHttps && !isLoopbackHttp) {
    throw new StudioRustSidecarError(
      "Rust AI 사이드카는 HTTPS 또는 127.0.0.1/[::1] 루프백만 허용합니다.",
      "SIDECAR_INVALID_URL",
      false,
    );
  }
  return {
    enabled: true,
    baseUrl: parsed.origin,
    gatewayToken: rawToken,
  };
}

/**
 * Rust 사이드카(`POST /v1/ai/stream`)로부터 정규화된 SSE 이벤트를 바이트 청크 단위로 지연 없이 스트리밍한다.
 */
export async function* streamStudioAiViaRustSidecar(
  config: StudioRustSidecarConfig,
  payload: Record<string, unknown>,
  options: {
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
  } = {},
): AsyncGenerator<RustSidecarSseFrame, void, void> {
  if (!config.enabled) {
    throw new StudioRustSidecarError(
      "Rust AI 사이드카가 비활성 상태입니다.",
      "SIDECAR_NOT_CONFIGURED",
      false,
    );
  }
  if (options.signal?.aborted) {
    throw new StudioRustSidecarError("요청이 시작 전 취소되었습니다.", "SIDECAR_ABORTED", false);
  }

  const fetcher = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetcher(`${config.baseUrl}/v1/ai/stream`, {
      method: "POST",
      redirect: "error",
      signal: options.signal,
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        "x-toonstudio-gateway-token": config.gatewayToken,
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new StudioRustSidecarError("클라이언트가 스트림 연결을 취소했습니다.", "SIDECAR_ABORTED", false);
    }
    throw new StudioRustSidecarError(
      error instanceof Error ? error.message : "사이드카 연결 실패",
      "SIDECAR_CONNECT_FAILED",
      false,
    );
  }

  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new StudioRustSidecarError(
      `사이드카 스트림 거절 (HTTP ${response.status})`,
      "SIDECAR_REJECTED",
      false,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let pendingText = "";
  let firstTokenEmitted = false;
  let sawDoneFrame = false;

  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    for (;;) {
      let chunkResult: ReadableStreamReadResult<Uint8Array>;
      try {
        chunkResult = await reader.read();
      } catch {
        if (options.signal?.aborted) {
          throw new StudioRustSidecarError("스트리밍 중 요청 취소", "SIDECAR_ABORTED", firstTokenEmitted);
        }
        throw new StudioRustSidecarError(
          "사이드카 SSE 스트림 읽기 중단",
          "SIDECAR_STREAM_INTERRUPTED",
          firstTokenEmitted,
        );
      }

      if (options.signal?.aborted) {
        throw new StudioRustSidecarError("스트리밍 중 요청 취소", "SIDECAR_ABORTED", firstTokenEmitted);
      }

      if (chunkResult.done) {
        pendingText += decoder.decode();
        break;
      }

      pendingText += decoder.decode(chunkResult.value, { stream: true });
      let newlineIdx = pendingText.indexOf("\n");
      while (newlineIdx !== -1) {
        const rawLine = pendingText.slice(0, newlineIdx).replace(/\r$/u, "");
        pendingText = pendingText.slice(newlineIdx + 1);
        newlineIdx = pendingText.indexOf("\n");

        if (!rawLine.startsWith("data:")) continue;
        const jsonPart = rawLine.slice(5).trim();
        if (!jsonPart) continue;

        const parsed = JSON.parse(jsonPart) as RustSidecarSseFrame;
        if (parsed.event === "delta") firstTokenEmitted = true;
        if (parsed.event === "done") sawDoneFrame = true;
        yield parsed;
      }
    }

    if (!sawDoneFrame) {
      throw new StudioRustSidecarError(
        "사이드카 스트림이 done 이벤트 없이 조기 종료되었습니다.",
        "SIDECAR_STREAM_INTERRUPTED",
        firstTokenEmitted,
      );
    }
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}
