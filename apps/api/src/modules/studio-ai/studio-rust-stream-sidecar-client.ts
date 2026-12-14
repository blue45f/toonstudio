/**
 * NestJS(`apps/api`) ↔ 64-bit Rust 스트리밍 사이드카(`crates/studio-ai-stream-gateway`)
 * 제로오버헤드 SSE(`POST /v1/ai/stream`) · 16KiB 청크 TTS(`POST /v1/tts/stream`) 브리지 클라이언트.
 */

export const STUDIO_RUST_SIDECAR_RUNTIME = Symbol("STUDIO_RUST_SIDECAR_RUNTIME");

export type RustSidecarSseFrame =
  | {
      readonly event: "meta";
      readonly provider: string;
      readonly model: string;
      readonly failover_from?: string | null;
    }
  | { readonly event: "delta"; readonly text: string }
  | {
      readonly event: "usage";
      readonly usage: {
        readonly prompt_tokens: number;
        readonly completion_tokens: number;
        readonly total_tokens: number;
      };
    }
  | { readonly event: "done"; readonly stop_reason: string };

export interface StudioRustSidecarConfig {
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly gatewayToken: string;
}

export type EnvRecord = Partial<Record<string, string | undefined>>;

export interface StudioRustSidecarRuntime {
  readonly env: () => EnvRecord;
  readonly fetchImpl: typeof fetch;
}

export function createDefaultStudioRustSidecarRuntime(): StudioRustSidecarRuntime {
  return {
    env: () => process.env,
    fetchImpl: (input, init) => fetch(input, init),
  };
}

export class StudioRustSidecarError extends Error {
  constructor(
    message: string,
    readonly code:
      | "SIDECAR_NOT_CONFIGURED"
      | "SIDECAR_INVALID_URL"
      | "SIDECAR_CONNECT_FAILED"
      | "SIDECAR_BAD_INPUT"
      | "SIDECAR_REJECTED"
      | "SIDECAR_STREAM_INTERRUPTED"
      | "SIDECAR_ABORTED",
    readonly firstByteEmitted: boolean,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "StudioRustSidecarError";
  }

  /** 하위 호환 별칭: 첫 토큰/첫 오디오 바이트 송출 여부 */
  get firstTokenEmitted(): boolean {
    return this.firstByteEmitted;
  }

  /**
   * 첫 토큰 또는 첫 오디오 청크가 송출되기 전 사이드카 미구성·연결 거부 상태일 때만
   * 이중 과금이나 응답 스트림 깨짐 없이 기존 로컬 TS 경로로 안전하게 폴백할 수 있다.
   */
  get canFallbackBeforeFirstToken(): boolean {
    return (
      !this.firstByteEmitted
      && (this.code === "SIDECAR_NOT_CONFIGURED" || this.code === "SIDECAR_CONNECT_FAILED")
    );
  }
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** 정규화 SSE 프레임을 표준 `text/event-stream` 와이어 문자열로 직렬화한다. */
export function formatRustSseWireFrame(frame: RustSidecarSseFrame): string {
  const event = frame.event;
  if (event !== "meta" && event !== "delta" && event !== "usage" && event !== "done") {
    throw new TypeError("지원하지 않는 AI 스트리밍 이벤트입니다.");
  }
  // 원문은 JSON 파싱 후 그대로 복원하면서 모델명·생성 문장이 HTML로 해석될 여지를 없앤다.
  const data = JSON.stringify(frame)
    .replace(/</gu, "\\u003c")
    .replace(/>/gu, "\\u003e")
    .replace(/&/gu, "\\u0026");
  return `event: ${event}\ndata: ${data}\n\n`;
}

/**
 * 사이드카 URL 및 게이트웨이 인증 키 환경변수를 fail-closed로 검증한다.
 * 공개 `https:` 또는 로컬 루프백(`127.0.0.1`, `[::1]`)만 허용한다.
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
      "Rust AI 사이드카 인증 설정 또는 URL 형식이 유효하지 않습니다.",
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
    readonly idempotencyKey?: string;
    readonly userId?: string;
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
        ...(options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : {}),
        ...(options.userId ? { "x-user-id": options.userId } : {}),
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
    const isBadInput = response.status === 400 || response.status === 422;
    throw new StudioRustSidecarError(
      `사이드카 스트림 거절 (HTTP ${response.status})`,
      isBadInput ? "SIDECAR_BAD_INPUT" : "SIDECAR_REJECTED",
      false,
      response.status,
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

export interface OpenedRustTtsAudioStream {
  readonly mimeType: "audio/wav" | "audio/mpeg";
  readonly chunks: AsyncGenerator<Uint8Array, void, void>;
}

export const TTS_BINARY_CHUNK_SIZE = 16 * 1024;
const TTS_HARD_MAX_AUDIO_BYTES = 4 * 1024 * 1024;

/**
 * Rust 사이드카(`POST /v1/tts/stream`)에 연결해 첫 응답 헤더(`audio/wav` 또는 `audio/mpeg`)를 확인한 뒤
 * 고정 `16 KiB` 이하 바이너리 오디오 청크 스트림을 반환한다.
 */
export async function openStudioTtsStreamViaRustSidecar(
  config: StudioRustSidecarConfig,
  payload: Record<string, unknown>,
  options: {
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly idempotencyKey?: string;
    readonly userId?: string;
  } = {},
): Promise<OpenedRustTtsAudioStream> {
  if (!config.enabled) {
    throw new StudioRustSidecarError(
      "Rust TTS 사이드카가 비활성 상태입니다.",
      "SIDECAR_NOT_CONFIGURED",
      false,
    );
  }
  if (options.signal?.aborted) {
    throw new StudioRustSidecarError("음성 스트림 요청이 시작 전 취소되었습니다.", "SIDECAR_ABORTED", false);
  }

  const fetcher = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetcher(`${config.baseUrl}/v1/tts/stream`, {
      method: "POST",
      redirect: "error",
      signal: options.signal,
      headers: {
        Accept: "audio/wav, audio/mpeg",
        "Content-Type": "application/json",
        "x-toonstudio-gateway-token": config.gatewayToken,
        ...(options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : {}),
        ...(options.userId ? { "x-user-id": options.userId } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new StudioRustSidecarError("클라이언트가 음성 연결을 취소했습니다.", "SIDECAR_ABORTED", false);
    }
    throw new StudioRustSidecarError(
      error instanceof Error ? error.message : "Rust TTS 사이드카 연결 실패",
      "SIDECAR_CONNECT_FAILED",
      false,
    );
  }

  if (!response.ok || !response.body) {
    let upstreamMessage = `사이드카 음성 스트림 거절 (HTTP ${response.status})`;
    try {
      const errJson = (await response.json()) as { readonly message?: unknown };
      if (typeof errJson?.message === "string" && errJson.message.trim()) {
        upstreamMessage = errJson.message.trim();
      }
    } catch {
      await response.body?.cancel().catch(() => undefined);
    }
    const isBadInput = response.status === 400 || response.status === 422;
    throw new StudioRustSidecarError(
      upstreamMessage,
      isBadInput ? "SIDECAR_BAD_INPUT" : "SIDECAR_REJECTED",
      false,
      response.status,
    );
  }

  const rawType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const mimeType: "audio/wav" | "audio/mpeg" | null = rawType.includes("audio/wav")
    ? "audio/wav"
    : rawType.includes("audio/mpeg")
      ? "audio/mpeg"
      : null;
  if (!mimeType) {
    await response.body.cancel().catch(() => undefined);
    throw new StudioRustSidecarError(
      "지원하지 않는 사이드카 오디오 MIME 형식입니다.",
      "SIDECAR_REJECTED",
      false,
      502,
    );
  }

  const bodyStream = response.body;
  async function* readAudioChunks(): AsyncGenerator<Uint8Array, void, void> {
    const reader = bodyStream.getReader();
    let totalBytes = 0;
    let firstChunkEmitted = false;
    const onAbort = () => {
      void reader.cancel().catch(() => undefined);
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      for (;;) {
        let step: ReadableStreamReadResult<Uint8Array>;
        try {
          step = await reader.read();
        } catch {
          if (options.signal?.aborted) {
            throw new StudioRustSidecarError("음성 스트리밍 중 취소", "SIDECAR_ABORTED", firstChunkEmitted);
          }
          throw new StudioRustSidecarError(
            "음성 스트림 읽기 중단",
            "SIDECAR_STREAM_INTERRUPTED",
            firstChunkEmitted,
          );
        }
        if (options.signal?.aborted) {
          throw new StudioRustSidecarError("음성 스트리밍 중 취소", "SIDECAR_ABORTED", firstChunkEmitted);
        }
        if (step.done) break;
        if (step.value.byteLength === 0) continue;

        totalBytes += step.value.byteLength;
        if (totalBytes > TTS_HARD_MAX_AUDIO_BYTES) {
          throw new StudioRustSidecarError(
            "음성 스트림이 4MiB 상한을 초과했습니다.",
            "SIDECAR_REJECTED",
            firstChunkEmitted,
            413,
          );
        }

        for (let offset = 0; offset < step.value.byteLength; offset += TTS_BINARY_CHUNK_SIZE) {
          firstChunkEmitted = true;
          yield step.value.subarray(offset, Math.min(offset + TTS_BINARY_CHUNK_SIZE, step.value.byteLength));
        }
      }
      if (!firstChunkEmitted) {
        throw new StudioRustSidecarError(
          "사이드카가 빈 오디오 스트림을 반환했습니다.",
          "SIDECAR_STREAM_INTERRUPTED",
          false,
        );
      }
    } finally {
      options.signal?.removeEventListener("abort", onAbort);
      reader.releaseLock();
    }
  }

  return { mimeType, chunks: readAudioChunks() };
}
