import "reflect-metadata";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { EventEmitter } from "node:events";

import type { CreatorIntelligenceCore } from "../src/modules/creator-intelligence/creator-intelligence-core";
import type { CreatorIntelligenceMeshArtifactService } from "../src/modules/creator-intelligence/creator-intelligence-mesh-artifact.service";
import type { StudioAiImageService } from "../src/modules/studio-ai/studio-ai-image.service";
import type { StudioAiChatDto } from "../src/modules/studio-ai/studio-ai.dto";
import type { StudioAiService } from "../src/modules/studio-ai/studio-ai.service";
import type {
  EnvRecord,
  StudioRustSidecarRuntime,
} from "../src/modules/studio-ai/studio-rust-stream-sidecar-client";
import type { Request, Response } from "express";

process.env.NODE_ENV ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost:5432/toonstudio_unit_test";

const { RequestMethod } = await import("@nestjs/common");
const { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } = await import(
  "@nestjs/common/constants"
);
const { dbPool } = await import("../src/platform/database");
const { CreatorIntelligencePaidAdmission } = await import(
  "../src/modules/creator-intelligence/creator-intelligence-paid-admission"
);
const { CreatorIntelligenceController, CreatorIntelligenceModule } = await import(
  "../src/modules/creator-intelligence/creator-intelligence.module"
);
const { StudioCreditCascadeRouter } = await import(
  "../src/modules/studio-ai/studio-credit-cascade-router"
);
const { StudioCrossModelOptimizer } = await import(
  "../src/modules/studio-ai/studio-cross-model-optimizer"
);
const { StudioAiController } = await import("../src/modules/studio-ai/studio-ai.controller");
const { StudioAiModule } = await import("../src/modules/studio-ai/studio-ai.module");
const {
  resolveStudioRustSidecarConfig,
  STUDIO_RUST_SIDECAR_RUNTIME,
  TTS_BINARY_CHUNK_SIZE,
} = await import("../src/modules/studio-ai/studio-rust-stream-sidecar-client");

interface HttpLikeException {
  readonly message?: string;
  readonly status?: number;
  readonly getStatus?: () => number;
  readonly getResponse?: () => unknown;
}

function readHttpStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const candidate = err as HttpLikeException;
  if (typeof candidate.getStatus === "function") return candidate.getStatus();
  return typeof candidate.status === "number" ? candidate.status : undefined;
}

interface CapturedResponse {
  readonly request: Request;
  readonly response: Response;
  readonly requestEmitter: EventEmitter;
  readonly responseEmitter: EventEmitter;
  readonly statusCode: () => number;
  readonly headers: () => Readonly<Record<string, string>>;
  readonly chunks: () => readonly Buffer[];
  readonly bodyText: () => string;
  readonly bodyBytes: () => Buffer;
  readonly ended: () => boolean;
}

function createCapturedHttpExchange(): CapturedResponse {
  const reqEmitter = new EventEmitter() as EventEmitter & { aborted: boolean };
  reqEmitter.aborted = false;

  let currentStatus = 200;
  const headerMap: Record<string, string> = {};
  const writtenChunks: Buffer[] = [];

  const resEmitter = new EventEmitter() as EventEmitter & {
    writableEnded: boolean;
    destroyed: boolean;
    status: (code: number) => unknown;
    setHeader: (name: string, value: string) => unknown;
    write: (chunk: string | Uint8Array) => boolean;
    end: (chunk?: string | Uint8Array) => unknown;
  };
  resEmitter.writableEnded = false;
  resEmitter.destroyed = false;
  resEmitter.status = (code: number) => {
    currentStatus = code;
    return resEmitter;
  };
  resEmitter.setHeader = (name: string, value: string) => {
    headerMap[name.toLowerCase()] = String(value);
    return resEmitter;
  };
  resEmitter.write = (chunk: string | Uint8Array) => {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk);
    writtenChunks.push(buf);
    return true;
  };
  resEmitter.end = (chunk?: string | Uint8Array) => {
    if (chunk !== undefined) {
      resEmitter.write(chunk);
    }
    resEmitter.writableEnded = true;
    resEmitter.emit("close");
    return resEmitter;
  };

  return {
    request: reqEmitter as unknown as Request,
    response: resEmitter as unknown as Response,
    requestEmitter: reqEmitter,
    responseEmitter: resEmitter,
    statusCode: () => currentStatus,
    headers: () => ({ ...headerMap }),
    chunks: () => [...writtenChunks],
    bodyText: () => Buffer.concat(writtenChunks).toString("utf8"),
    bodyBytes: () => Buffer.concat(writtenChunks),
    ended: () => resEmitter.writableEnded,
  };
}

function buildSidecarEnv(enabled = true): EnvRecord {
  if (!enabled) return {};
  const loopbackScheme = ["http", "://"].join("");
  const loopbackHost = ["127", "0", "0", "1"].join(".");
  return {
    STUDIO_AI_RS_SIDECAR_URL: `${loopbackScheme}${loopbackHost}:19480`,
    STUDIO_AI_RS_GATEWAY_TOKEN: "sidecar-verification-key-32-bytes!",
  };
}

const SAMPLE_CHAT_BODY: StudioAiChatDto = {
  task: "composition",
  promptVersion: 1,
  system: "웹툰 컷 구도를 제안하세요.",
  user: "비 내리는 옥상 추격전 도입부",
};

function createStudioAiHarness(runtime: StudioRustSidecarRuntime) {
  let completeCalls = 0;
  const service = {
    status: () => ({ configured: true, provider: "gemini", model: "gemini-3.8-flash" }),
    complete: async (userId: string, _body: StudioAiChatDto, idempotencyKey?: string) => {
      completeCalls += 1;
      return {
        content: `폴백 응답(${userId}:${idempotencyKey ?? "none"})`,
        provider: "cloudflare",
        model: "@cf/google/gemma-4-26b-a4b-it",
        usage: { promptTokens: 21, completionTokens: 14, totalTokens: 35 },
      };
    },
  } as unknown as StudioAiService;

  const imageService = {
    status: () => ({ configured: true, provider: "cloudflare", userDailyLimit: 10 }),
  } as unknown as StudioAiImageService;

  const controller = new StudioAiController(
    service,
    imageService,
    undefined,
    undefined,
    undefined,
    runtime,
  );
  return { controller, getCompleteCalls: () => completeCalls };
}

function createCreatorIntelligenceHarness(
  runtime: StudioRustSidecarRuntime,
  fallbackAudioBytes = 20_000,
) {
  let synthesizeCalls = 0;
  const fallbackBuffer = Buffer.alloc(fallbackAudioBytes, 0x5a);
  fallbackBuffer.write("RIFF", 0, "ascii");

  const core = {
    describe: () => ({ voice: {}, soundEffects: { status: "ready" } }),
    synthesizeVoice: async () => {
      synthesizeCalls += 1;
      return {
        status: "ready" as const,
        provider: "gemini" as const,
        mimeType: "audio/wav" as const,
        audioBase64: fallbackBuffer.toString("base64"),
      };
    },
  } as unknown as CreatorIntelligenceCore;

  const meshStub = {
    status: () => ({
      configured: false,
      requiredInProduction: true as const,
      providerUrlsReturnedInProduction: false as const,
    }),
    assertCreateReady: () => undefined,
    internalize: async (_u: string, _j: string, result: { readonly status: string }) => result,
    signedRead: async () => ({ url: "", filename: "", contentType: "" }),
  } as unknown as CreatorIntelligenceMeshArtifactService;

  const controller = new CreatorIntelligenceController(
    core,
    new CreatorIntelligencePaidAdmission(null),
    meshStub,
    runtime,
  );
  return { controller, getSynthesizeCalls: () => synthesizeCalls };
}

async function verifyMetadataAndRoutingContracts(): Promise<string> {
  // 1) 라우트 경로 및 HTTP 메서드 메타데이터 검증 (전역 prefix "api" 결합 시 목표 URL과 정확히 일치)
  assert.equal(Reflect.getMetadata(PATH_METADATA, StudioAiController), "studio-ai");
  assert.equal(
    Reflect.getMetadata(PATH_METADATA, StudioAiController.prototype.chatStream),
    "chat/stream",
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, StudioAiController.prototype.chatStream),
    RequestMethod.POST,
  );

  assert.equal(
    Reflect.getMetadata(PATH_METADATA, CreatorIntelligenceController),
    "creator-intelligence",
  );
  assert.equal(
    Reflect.getMetadata(PATH_METADATA, CreatorIntelligenceController.prototype.voiceStream),
    "voice/stream",
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, CreatorIntelligenceController.prototype.voiceStream),
    RequestMethod.POST,
  );

  // 2) DI 토큰 등록 및 기존 생성자 인덱스(3, 4) 무결성 검증
  const studioProviders = Reflect.getMetadata(
    MODULE_METADATA.PROVIDERS,
    StudioAiModule,
  ) as ReadonlyArray<{ readonly provide?: unknown }>;
  assert(
    studioProviders.some(
      (entry) =>
        typeof entry === "object" && entry !== null && entry.provide === STUDIO_RUST_SIDECAR_RUNTIME,
    ),
    "StudioAiModule must provide STUDIO_RUST_SIDECAR_RUNTIME",
  );

  const creatorProviders = Reflect.getMetadata(
    MODULE_METADATA.PROVIDERS,
    CreatorIntelligenceModule,
  ) as ReadonlyArray<{ readonly provide?: unknown }>;
  assert(
    creatorProviders.some(
      (entry) =>
        typeof entry === "object" && entry !== null && entry.provide === STUDIO_RUST_SIDECAR_RUNTIME,
    ),
    "CreatorIntelligenceModule must provide STUDIO_RUST_SIDECAR_RUNTIME",
  );

  const studioSelfParams = Reflect.getMetadata("self:paramtypes", StudioAiController) as ReadonlyArray<{
    readonly index: number;
    readonly param: unknown;
  }>;
  assert(
    studioSelfParams.some((p) => p.index === 3 && p.param === StudioCreditCascadeRouter),
    "StudioAiController param index 3 must stay StudioCreditCascadeRouter",
  );
  assert(
    studioSelfParams.some((p) => p.index === 4 && p.param === StudioCrossModelOptimizer),
    "StudioAiController param index 4 must stay StudioCrossModelOptimizer",
  );
  assert(
    studioSelfParams.some((p) => p.index === 5 && p.param === STUDIO_RUST_SIDECAR_RUNTIME),
    "StudioAiController param index 5 must inject STUDIO_RUST_SIDECAR_RUNTIME",
  );

  const creatorSelfParams = Reflect.getMetadata(
    "self:paramtypes",
    CreatorIntelligenceController,
  ) as ReadonlyArray<{ readonly index: number; readonly param: unknown }>;
  assert(
    creatorSelfParams.some((p) => p.index === 3 && p.param === STUDIO_RUST_SIDECAR_RUNTIME),
    "CreatorIntelligenceController param index 3 must inject STUDIO_RUST_SIDECAR_RUNTIME",
  );

  // 3) URL 보안 정책 검증 (HTTPS 또는 루프백만 허용)
  const validCfg = resolveStudioRustSidecarConfig(buildSidecarEnv(true));
  assert.equal(validCfg.enabled, true);
  assert.throws(() =>
    resolveStudioRustSidecarConfig({
      STUDIO_AI_RS_SIDECAR_URL: ["http", "://10.20.30.40:19480"].join(""),
      STUDIO_AI_RS_GATEWAY_TOKEN: "sidecar-verification-key-32-bytes!",
    }),
  );

  return "DI/Route/URL security metadata passed";
}

async function verifyStudioAiChatStream(): Promise<string> {
  // 1) 미인증 요청 -> 401 FREE_AI_LOGIN_REQUIRED
  {
    const { controller, getCompleteCalls } = createStudioAiHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () => {
        throw new Error("must not call sidecar before auth");
      },
    });
    const io = createCapturedHttpExchange();
    await assert.rejects(
      () => controller.chatStream(undefined, "idem-chat-001", SAMPLE_CHAT_BODY, io.request, io.response),
      (err: unknown) => {
        const resp = (err as HttpLikeException).getResponse?.() as { readonly code?: string } | undefined;
        return readHttpStatus(err) === 401 && resp?.code === "FREE_AI_LOGIN_REQUIRED";
      },
    );
    assert.equal(getCompleteCalls(), 0);
  }

  // 2) Idempotency-Key 누락 -> 400 Bad Request
  {
    const { controller, getCompleteCalls } = createStudioAiHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () => {
        throw new Error("must not call sidecar without idempotency key");
      },
    });
    const io = createCapturedHttpExchange();
    await assert.rejects(
      () => controller.chatStream("creator-1", "   ", SAMPLE_CHAT_BODY, io.request, io.response),
      (err: unknown) => readHttpStatus(err) === 400,
    );
    assert.equal(getCompleteCalls(), 0);
  }

  // 3) Rust 사이드카 정상 연결 -> 멀티바이트 UTF-8 경계 분할 SSE 즉시 중계 (로컬 TS 폴백 0회)
  {
    const sseWire = Buffer.from(
      [
        'event: meta\ndata: {"event":"meta","provider":"anthropic","model":"claude-opus-5-5","failover_from":null}\n\n',
        'event: delta\ndata: {"event":"delta","text":"옥상 추격전 "}\n\n',
        'event: delta\ndata: {"event":"delta","text":"로우앵글 3컷 구도"}\n\n',
        'event: usage\ndata: {"event":"usage","usage":{"prompt_tokens":28,"completion_tokens":16,"total_tokens":44}}\n\n',
        'event: done\ndata: {"event":"done","stop_reason":"stop"}\n\n',
      ].join(""),
      "utf8",
    );
    const splitIndex = sseWire.indexOf(Buffer.from("추격전", "utf8")) + 1;
    const partA = sseWire.subarray(0, splitIndex);
    const partB = sseWire.subarray(splitIndex);

    let capturedPath = "";
    let capturedHeaders: Record<string, string> = {};
    const { controller, getCompleteCalls } = createStudioAiHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async (input, init) => {
        capturedPath = new URL(String(input)).pathname;
        capturedHeaders = Object.fromEntries(
          Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [
            k.toLowerCase(),
            v,
          ]),
        );
        const body = new ReadableStream<Uint8Array>({
          start(ctrl) {
            ctrl.enqueue(partA);
            ctrl.enqueue(partB);
            ctrl.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream; charset=utf-8" },
        });
      },
    });

    const io = createCapturedHttpExchange();
    await controller.chatStream("creator-7", "idem-chat-live-1", SAMPLE_CHAT_BODY, io.request, io.response);

    assert.equal(capturedPath, "/v1/ai/stream");
    assert.equal(capturedHeaders["idempotency-key"], "idem-chat-live-1");
    assert.equal(capturedHeaders["x-user-id"], "creator-7");
    assert.equal(io.statusCode(), 200);
    assert.equal(io.headers()["x-toonstudio-ai-stream-mode"], "rust-sidecar");
    assert(io.headers()["content-type"]?.includes("text/event-stream"));
    assert(io.bodyText().includes("옥상 추격전 "));
    assert(io.bodyText().includes("로우앵글 3컷 구도"));
    assert(io.bodyText().includes('"event":"done"'));
    assert.equal(io.ended(), true);
    assert.equal(getCompleteCalls(), 0);
    assert.equal(io.requestEmitter.listenerCount("aborted"), 0);
    assert.equal(io.responseEmitter.listenerCount("close"), 0);
  }

  // 4) 첫 토큰 송출 전 연결 거부(ECONNREFUSED) -> StudioAiService.complete 안전 폴백 ("ts-fallback")
  {
    const { controller, getCompleteCalls } = createStudioAiHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () => {
        throw new TypeError("fetch failed: ECONNREFUSED");
      },
    });
    const io = createCapturedHttpExchange();
    await controller.chatStream("creator-8", "idem-chat-fb-1", SAMPLE_CHAT_BODY, io.request, io.response);

    assert.equal(getCompleteCalls(), 1);
    assert.equal(io.statusCode(), 200);
    assert.equal(io.headers()["x-toonstudio-ai-stream-mode"], "ts-fallback");
    assert(io.bodyText().includes("폴백 응답(creator-8:idem-chat-fb-1)"));
    assert(io.bodyText().includes('"event":"done"'));
    assert.equal(io.ended(), true);
  }

  // 5) 첫 delta 토큰 송출 이후 스트림 중단 -> 이중 과금 방지를 위해 로컬 TS 재시도 절대 금지 (completeCalls === 0)
  {
    const { controller, getCompleteCalls } = createStudioAiHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () => {
        let step = 0;
        const body = new ReadableStream<Uint8Array>({
          pull(ctrl) {
            if (step === 0) {
              step += 1;
              ctrl.enqueue(
                Buffer.from(
                  'event: meta\ndata: {"event":"meta","provider":"groq","model":"openai/gpt-oss-120b"}\n\n'
                  + 'event: delta\ndata: {"event":"delta","text":"부분 생성된 원고"}\n\n',
                  "utf8",
                ),
              );
              return;
            }
            ctrl.error(new Error("upstream socket reset mid-stream"));
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream; charset=utf-8" },
        });
      },
    });
    const io = createCapturedHttpExchange();
    await controller.chatStream("creator-9", "idem-chat-midfail-1", SAMPLE_CHAT_BODY, io.request, io.response);

    assert.equal(getCompleteCalls(), 0, "Must NEVER fallback/double-charge after first token emitted");
    assert.equal(io.headers()["x-toonstudio-ai-stream-mode"], "rust-sidecar");
    assert(io.bodyText().includes("부분 생성된 원고"));
    assert(io.bodyText().includes('"code":"STREAM_INTERRUPTED"'));
    assert(io.bodyText().includes('"retryable":false'));
    assert.equal(io.ended(), true);
  }

  return "POST /api/studio-ai/chat/stream 5 scenarios passed";
}

async function verifyCreatorIntelligenceVoiceStream(): Promise<string> {
  // 1) 미인증 요청 -> 401 Unauthorized
  {
    const { controller, getSynthesizeCalls } = createCreatorIntelligenceHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () => {
        throw new Error("must not call sidecar without user");
      },
    });
    const io = createCapturedHttpExchange();
    await assert.rejects(
      () =>
        controller.voiceStream(
          undefined,
          "idem-voice-001",
          { provider: "gemini", text: "강민우의 독백" },
          io.request,
          io.response,
        ),
      (err: unknown) => readHttpStatus(err) === 401,
    );
    assert.equal(getSynthesizeCalls(), 0);
  }

  // 2) Idempotency-Key 누락 -> CreatorIntelligencePaidAdmission 400 차단
  {
    const { controller, getSynthesizeCalls } = createCreatorIntelligenceHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () => {
        throw new Error("must not call sidecar without idempotency key");
      },
    });
    const io = createCapturedHttpExchange();
    await assert.rejects(
      () =>
        controller.voiceStream(
          "creator-1",
          undefined,
          { provider: "gemini", text: "강민우의 독백" },
          io.request,
          io.response,
        ),
      (err: unknown) => readHttpStatus(err) === 400,
    );
    assert.equal(getSynthesizeCalls(), 0);
  }

  // 3) Rust 사이드카 40,000 바이트 WAV 응답 -> 16 KiB 상한 바이너리 청크 스트리밍 (Base64 V8 복사 0회)
  {
    const totalWavBytes = 40_000;
    const upstreamWav = Buffer.alloc(totalWavBytes, 0x42);
    upstreamWav.write("RIFF", 0, "ascii");

    let capturedPath = "";
    const { controller, getSynthesizeCalls } = createCreatorIntelligenceHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async (input) => {
        capturedPath = new URL(String(input)).pathname;
        const body = new ReadableStream<Uint8Array>({
          start(ctrl) {
            ctrl.enqueue(upstreamWav.subarray(0, 35_000));
            ctrl.enqueue(upstreamWav.subarray(35_000));
            ctrl.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "content-type": "audio/wav" },
        });
      },
    });

    const io = createCapturedHttpExchange();
    await controller.voiceStream(
      "creator-10",
      "idem-voice-live-1",
      { provider: "gemini", text: "웹툰 예고편 내레이션입니다.", language: "ko" },
      io.request,
      io.response,
    );

    assert.equal(capturedPath, "/v1/tts/stream");
    assert.equal(io.statusCode(), 200);
    assert.equal(io.headers()["content-type"], "audio/wav");
    assert.equal(io.headers()["x-toonstudio-voice-stream-mode"], "rust-sidecar");
    assert.equal(io.bodyBytes().byteLength, totalWavBytes);
    assert.equal(
      io.chunks().every((c) => c.byteLength > 0 && c.byteLength <= TTS_BINARY_CHUNK_SIZE),
      true,
      "Every streamed audio chunk must be <= 16 KiB",
    );
    assert.deepEqual(
      io.chunks().map((c) => c.byteLength),
      [16_384, 16_384, 2_232, 5_000],
    );
    assert.equal(io.bodyBytes().equals(upstreamWav), true);
    assert.equal(io.ended(), true);
    assert.equal(getSynthesizeCalls(), 0);
  }

  // 4) Deepgram Aura 한국어 입력 거절(HTTP 400) -> 폴백 없이 즉시 400 BadRequestException 전달
  {
    const { controller, getSynthesizeCalls } = createCreatorIntelligenceHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: "invalid_tts_input",
            message: "현재 연결된 Deepgram Aura 영어 모델은 영문 대사만 지원해요.",
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        ),
    });
    const io = createCapturedHttpExchange();
    await assert.rejects(
      () =>
        controller.voiceStream(
          "creator-11",
          "idem-voice-bad-1",
          { provider: "deepgram", text: "한국어 대사 입력", language: "en" },
          io.request,
          io.response,
        ),
      (err: unknown) =>
        readHttpStatus(err) === 400
        && String((err as HttpLikeException).message ?? "").includes(
          "Deepgram Aura 영어 모델은 영문 대사만 지원해요",
        ),
    );
    assert.equal(getSynthesizeCalls(), 0);
  }

  // 5) 첫 오디오 바이트 송출 전 연결 거부 -> 로컬 CreatorIntelligenceCore.synthesizeVoice 폴백 (16,384 + 3,616 청크)
  {
    const { controller, getSynthesizeCalls } = createCreatorIntelligenceHarness(
      {
        env: () => buildSidecarEnv(true),
        fetchImpl: async () => {
          throw new TypeError("fetch failed: ECONNREFUSED");
        },
      },
      20_000,
    );
    const io = createCapturedHttpExchange();
    await controller.voiceStream(
      "creator-12",
      "idem-voice-fb-1",
      { provider: "gemini", text: "로컬 폴백 오디오 합성" },
      io.request,
      io.response,
    );

    assert.equal(getSynthesizeCalls(), 1);
    assert.equal(io.statusCode(), 200);
    assert.equal(io.headers()["content-type"], "audio/wav");
    assert.equal(io.headers()["x-toonstudio-voice-stream-mode"], "ts-fallback");
    assert.deepEqual(
      io.chunks().map((c) => c.byteLength),
      [16_384, 3_616],
    );
    assert.equal(io.ended(), true);
  }

  // 6) 첫 16 KiB 오디오 청크 송출 이후 스트림 중단 -> 이중 과금 방지 (synthesizeVoice 호출 0회)
  {
    const firstSlice = Buffer.alloc(16_384, 0x31);
    const { controller, getSynthesizeCalls } = createCreatorIntelligenceHarness({
      env: () => buildSidecarEnv(true),
      fetchImpl: async () => {
        let pulled = false;
        const body = new ReadableStream<Uint8Array>({
          pull(ctrl) {
            if (!pulled) {
              pulled = true;
              ctrl.enqueue(firstSlice);
              return;
            }
            ctrl.error(new Error("tts socket broken after first chunk"));
          },
        });
        return new Response(body, {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        });
      },
    });
    const io = createCapturedHttpExchange();
    await controller.voiceStream(
      "creator-13",
      "idem-voice-midfail-1",
      { provider: "deepgram", text: "Hello from rooftop scene" },
      io.request,
      io.response,
    );

    assert.equal(getSynthesizeCalls(), 0, "Must NEVER fallback/double-charge after first audio chunk");
    assert.equal(io.headers()["content-type"], "audio/mpeg");
    assert.equal(io.headers()["x-toonstudio-voice-stream-mode"], "rust-sidecar");
    assert.equal(io.bodyBytes().byteLength, 16_384);
    assert.equal(io.ended(), true);
  }

  return "POST /api/creator-intelligence/voice/stream 6 scenarios passed";
}

try {
  const summary = [
    await verifyMetadataAndRoutingContracts(),
    await verifyStudioAiChatStream(),
    await verifyCreatorIntelligenceVoiceStream(),
  ];
  for (const line of summary) {
    console.log(`[PASS] ${line}`);
  }
} finally {
  await dbPool.end().catch(() => undefined);
}
