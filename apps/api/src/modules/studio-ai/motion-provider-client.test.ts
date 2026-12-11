import "reflect-metadata";
import assert from "node:assert/strict";
import { HttpException } from "@nestjs/common";
import { test, vi } from "vitest";
import { MotionProviderClient, MotionProviderError, safeMotionOutputUrl } from "./motion-provider-client";
import { MotionValidationError } from "./motion-provider-contract";
import { MotionProductionController } from "./motion-production.controller";

const KEY = "test-user-owned-key";
const PAYLOAD = { model: "v6", prompt: "A paper bird takes flight.", duration: 5, quality: "720p", aspect_ratio: "16:9" };
function reply(resp: unknown, code = 0): Response {
  return new Response(JSON.stringify({ ErrCode: code, ErrMsg: "provider text " + KEY, Resp: resp }), { status: 200 });
}
function mockFetch(responses: Array<Response | Error>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    assert.ok(next, "Unexpected extra provider request.");
    return next;
  };
  return { calls, client: new MotionProviderClient(fetchImpl) };
}
async function rejectsCode(action: () => Promise<unknown>, code: string, unknownDelivery?: boolean): Promise<void> {
  await assert.rejects(action, (error: unknown) => {
    assert.ok(error instanceof MotionProviderError);
    assert.equal(error.code, code);
    if (unknownDelivery !== undefined) assert.equal(error.deliveryUnknown, unknownDelivery);
    assert.ok(!error.message.includes(KEY), "Provider errors must not echo the user key.");
    return true;
  });
}

test("requests use a fixed HTTPS origin and a distinct UUID trace for each call", async () => {
  const { calls, client } = mockFetch([reply({ video_id: 123, credits: 10 }), reply({ id: 123, status: 5 })]);
  const created = await client.submit(KEY, "text-to-video", PAYLOAD);
  assert.equal(created.taskId, "123");
  assert.equal(created.status, "accepted");
  assert.equal(created.outputVerified, false);
  const polled = await client.status(KEY, "video", "123");
  assert.equal(polled.status, "processing");
  assert.equal(calls[0].url, "https://app-api.pixverse.ai/openapi/v2/video/text/generate");
  assert.equal(calls[1].url, "https://app-api.pixverse.ai/openapi/v2/video/result/123");
  const first = new Headers(calls[0].init?.headers);
  const second = new Headers(calls[1].init?.headers);
  assert.equal(first.get("API-KEY"), KEY);
  assert.match(first.get("Ai-trace-id")!, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first.get("Ai-trace-id"), second.get("Ai-trace-id"));
  assert.equal(calls[0].init?.redirect, "manual");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), PAYLOAD);
  assert.ok(!String(calls[0].init?.body).includes(KEY));
});

test("HTTP 200 with nonzero ErrCode is rejected without retrying", async () => {
  const { calls, client } = mockFetch([reply(null, 500044)]);
  await rejectsCode(() => client.submit(KEY, "text-to-video", PAYLOAD), "PROVIDER_REJECTED", false);
  assert.equal(calls.length, 1);
});

test.each([500, 99999, 499001, 500010, 500100, 500313, 701007, 987654])(
  "접수 여부가 불명확한 공급자 코드 %i는 새 유료 작업을 허용하는 거절로 처리하지 않는다", async (code) => {
    const { calls, client } = mockFetch([reply(null, code)]);
    await assert.rejects(() => client.submit(KEY, "text-to-video", PAYLOAD), (error: unknown) => {
      assert.ok(error instanceof MotionProviderError);
      assert.equal(error.httpStatus, 502);
      assert.equal(error.deliveryUnknown, true);
      assert.equal(error.providerCode, code);
      assert.ok(!error.message.includes(KEY));
      return true;
    });
    assert.equal(calls.length, 1);
  },
);

test.each([400017, 500020, 500063, 500090, 500044, 500069, 712008])(
  "확인된 입력·권한·검열·잔액·요청 제한 코드 %i는 확정 거절로 구분한다", async (code) => {
    const { calls, client } = mockFetch([reply(null, code)]);
    await assert.rejects(() => client.submit(KEY, "text-to-video", PAYLOAD), (error: unknown) => {
      assert.ok(error instanceof MotionProviderError);
      assert.equal(error.httpStatus, [500044, 500069, 712008].includes(code) ? 429 : 422);
      assert.equal(error.deliveryUnknown, false);
      return true;
    });
    assert.equal(calls.length, 1);
  },
);

test("조회 중 공급자 내부 오류는 유료 요청의 접수 불명 상태로 표시하지 않는다", async () => {
  const { client } = mockFetch([reply(null, 500100)]);
  await rejectsCode(() => client.status(KEY, "video", "123"), "PROVIDER_REJECTED", false);
});

test("lost POST responses report uncertain delivery and never recreate a paid task", async () => {
  const { calls, client } = mockFetch([new Error("socket closed after server acceptance " + KEY)]);
  await rejectsCode(() => client.submit(KEY, "text-to-video", PAYLOAD), "TRANSPORT_ERROR", true);
  assert.equal(calls.length, 1);
  const malformed = mockFetch([reply({ credits: 10 })]);
  await rejectsCode(() => malformed.client.submit(KEY, "text-to-video", PAYLOAD), "INVALID_RESPONSE", true);
  assert.equal(malformed.calls.length, 1);
});

test("HTTP failures and redirects are not followed or automatically retried", async () => {
  const redirected = mockFetch([new Response(null, { status: 302, headers: { Location: "https://attacker.example/" } })]);
  await rejectsCode(() => redirected.client.submit(KEY, "text-to-video", PAYLOAD), "HTTP_ERROR", true);
  assert.equal(redirected.calls.length, 1);
  const failed = mockFetch([new Response(null, { status: 503 })]);
  await rejectsCode(() => failed.client.submit(KEY, "text-to-video", PAYLOAD), "HTTP_ERROR", true);
});

test.each([400, 401, 403, 429])(
  "실제 공급자 HTTP %i는 클라이언트에서 보존하고 컨트롤러에서 확정 거절 400으로 변환한다", async (status) => {
    const direct = mockFetch([new Response(null, { status })]);
    await assert.rejects(() => direct.client.submit(KEY, "text-to-video", PAYLOAD), (error: unknown) => {
      assert.ok(error instanceof MotionProviderError);
      assert.equal(error.code, "HTTP_ERROR");
      assert.equal(error.httpStatus, status);
      assert.equal(error.deliveryUnknown, false);
      return true;
    });
    const integrated = mockFetch([new Response(null, { status })]);
    const controller = new MotionProductionController(integrated.client);
    await assert.rejects(() => controller.submit("test-actor", KEY, {
      operation: "text-to-video", payload: PAYLOAD, costConfirmed: true,
    }), (error: unknown) => {
      assert.ok(error instanceof HttpException);
      assert.equal(error.getStatus(), 400);
      const body = error.getResponse();
      assert.ok(body && typeof body === "object");
      assert.equal("code" in body && body.code, "MOTION_PROVIDER_REQUEST_FAILED");
      assert.equal("deliveryUnknown" in body && body.deliveryUnknown, false);
      assert.equal("retryable" in body && body.retryable, false);
      return true;
    });
    assert.equal(direct.calls.length, 1);
    assert.equal(integrated.calls.length, 1);
  },
);

test.each([302, 408, 503])(
  "실제 공급자 HTTP %i는 클라이언트·컨트롤러 경계에서도 접수 불명 502를 유지한다", async (status) => {
    const { client, calls } = mockFetch([new Response(null, { status })]);
    const controller = new MotionProductionController(client);
    await assert.rejects(() => controller.submit("test-actor", KEY, {
      operation: "text-to-video", payload: PAYLOAD, costConfirmed: true,
    }), (error: unknown) => {
      assert.ok(error instanceof HttpException);
      assert.equal(error.getStatus(), 502);
      const body = error.getResponse();
      assert.ok(body && typeof body === "object");
      assert.equal("code" in body && body.code, "MOTION_SUBMISSION_UNKNOWN");
      assert.equal("deliveryUnknown" in body && body.deliveryUnknown, true);
      assert.equal("retryable" in body && body.retryable, false);
      return true;
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.redirect, "manual");
  },
);

test("상태 조회 HTTP 408은 유료 작업 접수 불명으로 취급하지 않는다", async () => {
  const { client, calls } = mockFetch([new Response(null, { status: 408 })]);
  await rejectsCode(() => client.status(KEY, "video", "123"), "HTTP_ERROR", false);
  assert.equal(calls.length, 1);
});

test("key control characters, path injection, and invalid operations never call the provider", async () => {
  const { calls, client } = mockFetch([]);
  await assert.rejects(() => client.submit(KEY + "\r\nX-Other: bad", "text-to-video", PAYLOAD), MotionValidationError);
  await assert.rejects(() => client.status(KEY, "video", "../account/balance"), MotionValidationError);
  await assert.rejects(() => client.submit(KEY, "modify", {}), MotionValidationError);
  assert.equal(calls.length, 0);
});

test("API 키의 C0·공백·DEL·비 ASCII 문자와 길이 위반은 공급자 호출 전에 거부한다", async () => {
  const { calls, client } = mockFetch([]);
  const invalidCharacters = [
    ...Array.from({ length: 33 }, (_, code) => String.fromCharCode(code)),
    String.fromCharCode(127), "\u0080", "\u00a0", "한", "😀",
  ];
  for (const key of [...invalidCharacters.map((character) => KEY + character + "suffix"), "a".repeat(7), "a".repeat(513)]) {
    await assert.rejects(() => client.catalog(key, "balance"), (error: unknown) => {
      assert.ok(error instanceof MotionValidationError);
      assert.equal(error.field, "apiKey");
      return true;
    });
  }
  assert.equal(calls.length, 0);
});

test("API 키는 출력 가능한 ASCII 경계 문자와 8·512자 길이를 그대로 전송한다", async () => {
  const keys = ["!~".repeat(4), "!~".repeat(256)];
  const { calls, client } = mockFetch(keys.map(() => reply({ credit_monthly: 0, credit_package: 1 })));
  for (const key of keys) await client.catalog(key, "balance");
  assert.equal(calls.length, keys.length);
  for (const [index, key] of keys.entries()) {
    assert.equal(new Headers(calls[index].init?.headers).get("API-KEY"), key);
    assert.equal(calls[index].url, "https://app-api.pixverse.ai/openapi/v2/account/balance");
  }
});

test("작업 ID의 제어 문자·DEL·비 ASCII와 경로 구문은 조회 URL에 삽입하지 않는다", async () => {
  const { calls, client } = mockFetch([]);
  const invalidIds = [
    ...Array.from({ length: 33 }, (_, code) => "123" + String.fromCharCode(code)),
    "123" + String.fromCharCode(127), "한글", "１２３", "123😀", "../account/balance", "123\\account", "123?next=balance", "123#fragment",
  ];
  for (const id of invalidIds) await assert.rejects(() => client.status(KEY, "video", id), MotionValidationError);
  assert.equal(calls.length, 0);
});

test("검증된 요청 경로에도 C0·공백·역슬래시·상위 경로·외부 출처를 다시 차단한다", async () => {
  const contract = await import("./motion-provider-contract");
  const request = contract.validateMotionRequest("text-to-video", PAYLOAD);
  const validate = vi.spyOn(contract, "validateMotionRequest");
  const { calls, client } = mockFetch([]);
  const invalidPaths = [
    ...Array.from({ length: 33 }, (_, code) => "/openapi/v2/video/" + String.fromCharCode(code) + "generate"),
    "/openapi/v2/video\\generate", "/openapi/v2/../account/balance", "/openapi/v1/video/generate",
    "//attacker.example/openapi/v2/video/generate", "https://attacker.example/openapi/v2/video/generate",
  ];
  try {
    for (const path of invalidPaths) {
      validate.mockReturnValue({ ...request, path });
      await assert.rejects(() => client.submit(KEY, "text-to-video", PAYLOAD), (error: unknown) => {
        assert.ok(error instanceof MotionValidationError);
        assert.equal(error.field, "path");
        return true;
      });
    }
    assert.equal(calls.length, 0);
  } finally { validate.mockRestore(); }
});

test("task result identity is checked before exposing output", async () => {
  const { client } = mockFetch([reply({ id: 124, status: 1, url: "https://media.pixverse.ai/result.mp4" })]);
  await rejectsCode(() => client.status(KEY, "video", "123"), "INVALID_RESPONSE", false);
});

test("작업 식별자가 빠진 응답과 숫자 정밀도를 잃은 작업 ID는 결과로 노출하지 않는다", async () => {
  const missing = mockFetch([reply({ status: 1, url: "https://media.pixverse.ai/result.mp4" })]);
  await rejectsCode(() => missing.client.status(KEY, "video", "123"), "INVALID_RESPONSE", false);
  const rounded = mockFetch([reply({ video_id: Number.MAX_SAFE_INTEGER + 1 })]);
  await rejectsCode(() => rounded.client.submit(KEY, "text-to-video", PAYLOAD), "INVALID_RESPONSE", true);
});

test("이미지 생성 결과는 image_id로 조회하고 원본 식별자를 보존한다", async () => {
  const { calls, client } = mockFetch([
    reply({ image_id: "9007199254740993", credits: 15 }),
    reply({ image_id: "9007199254740993", status: 1, url: "https://media.pixverse.ai/result.png" }),
  ]);
  const created = await client.submit(KEY, "image-template", { template_id: 1, img_ids: ["2"] });
  assert.equal(created.kind, "image");
  assert.equal(created.taskId, "9007199254740993");
  const result = await client.status(KEY, "image", created.taskId!);
  assert.equal(calls[1].url, "https://app-api.pixverse.ai/openapi/v2/image/result/9007199254740993");
  assert.equal(result.status, "completed");
  assert.equal(result.outputVerified, false);
});

test("provider states stay distinct and unsafe or missing outputs are unavailable", async () => {
  const cases = [
    { provider: 1, url: "https://media.pixverse.ai/result.mp4", expected: "completed" },
    { provider: 1, url: "https://attacker.example/result.mp4", expected: "output-unavailable" },
    { provider: 1, url: undefined, expected: "output-unavailable" },
    { provider: 5, url: undefined, expected: "processing" },
    { provider: 7, url: undefined, expected: "moderated" },
    { provider: 8, url: undefined, expected: "failed" },
    { provider: 9, url: undefined, expected: "unknown" },
  ];
  for (const value of cases) {
    const { client } = mockFetch([reply({ id: 123, status: value.provider, url: value.url })]);
    const result = await client.status(KEY, "video", "123");
    assert.equal(result.status, value.expected);
    assert.equal(result.providerStatus, value.provider);
    assert.equal(result.outputVerified, false);
  }
  const credentialUrl = new URL("https://media.pixverse.ai/a.mp4");
  credentialUrl.username = "fixture-user";
  credentialUrl.password = "fixture-password";
  for (const unsafe of ["http://media.pixverse.ai/a.mp4", "https://media.pixverse.ai.evil.test/a.mp4",
    credentialUrl.href, "https://media.pixverse.ai:8443/a.mp4", "https://127.0.0.1/a.mp4"]) {
    assert.equal(safeMotionOutputUrl(unsafe), undefined);
  }
});

test("산출물 URL은 C0·공백·DEL을 거부하고 허용된 호스트의 유니코드 경로는 보존한다", () => {
  for (const code of [...Array.from({ length: 33 }, (_, value) => value), 127]) {
    assert.equal(safeMotionOutputUrl("https://media.pixverse.ai/result" + String.fromCharCode(code) + ".mp4"), undefined);
  }
  assert.equal(safeMotionOutputUrl("https://media.pixverse.ai/한글😀.mp4"),
    "https://media.pixverse.ai/%ED%95%9C%EA%B8%80%F0%9F%98%80.mp4");
});

test("response limits apply to streamed bytes even without content-length", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); controller.close(); },
  });
  const { client, calls } = mockFetch([new Response(stream)]);
  await rejectsCode(() => client.submit(KEY, "text-to-video", PAYLOAD), "RESPONSE_TOO_LARGE", true);
  assert.equal(calls.length, 1);
});

test("선언된 응답 크기와 잘못된 UTF-8·JSON·응답 구조를 거부한다", async () => {
  const oversized = mockFetch([new Response("{}", { headers: { "content-length": String(2 * 1024 * 1024 + 1) } })]);
  await rejectsCode(() => oversized.client.submit(KEY, "text-to-video", PAYLOAD), "RESPONSE_TOO_LARGE", true);
  for (const response of [new Response("{"), new Response(new Uint8Array([0xff])),
    new Response("[]"), new Response("{}"), new Response(JSON.stringify({ ErrCode: 0, Resp: null }))]) {
    const { client } = mockFetch([response]);
    await rejectsCode(() => client.submit(KEY, "text-to-video", PAYLOAD), "INVALID_RESPONSE", true);
  }
});

test("요청 시간 초과는 전송을 중단하고 재시도 없이 접수 불명을 반환한다", async () => {
  vi.useFakeTimers();
  try {
    let calls = 0;
    const fetchImpl: typeof fetch = async (_input, init) => {
      calls += 1;
      return new Promise<Response>((_resolve, reject) => {
        assert.ok(init?.signal);
        init.signal.addEventListener("abort", () => reject(new Error("aborted " + KEY)), { once: true });
      });
    };
    const pending = rejectsCode(() => new MotionProviderClient(fetchImpl).submit(KEY, "text-to-video", PAYLOAD), "TRANSPORT_ERROR", true);
    await vi.advanceTimersByTimeAsync(30000);
    await pending;
    assert.equal(calls, 1);
  } finally { vi.useRealTimers(); }
});

test("uploads use multipart Blob fields and return resource IDs for subsequent operations", async () => {
  const { calls, client } = mockFetch([reply({ img_id: 55 })]);
  const result = await client.upload(KEY, "image", {
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), mimeType: "image/png", filename: "../../source frame.png",
  });
  assert.equal(result.taskId, "55");
  assert.equal(result.data?.img_id, "55");
  assert.equal(result.data?.mediaKind, "image");
  assert.equal(calls[0].url, "https://app-api.pixverse.ai/openapi/v2/image/upload");
  assert.ok(calls[0].init?.body instanceof FormData);
  const form = calls[0].init?.body as FormData;
  assert.ok(form.get("image") instanceof Blob);
  assert.equal(form.has("file"), false);
  assert.equal(new Headers(calls[0].init?.headers).has("Content-Type"), false);
});

test("audio verification and empty mask selections return utility data without invented task IDs", async () => {
  const { client } = mockFetch([reply({}), reply({ keyframe_id: 1, mask_info: [] })]);
  const verified = await client.submit(KEY, "verify-audio", { audio_media_id: 5 });
  assert.equal(verified.kind, "verification");
  assert.equal(verified.taskId, undefined);
  assert.equal(verified.data?.verified, true);
  const masked = await client.submit(KEY, "select-mask", { video_media_id: 6, keyframe_id: 0 });
  assert.equal(masked.kind, "mask");
  assert.equal(masked.taskId, undefined);
  assert.deepEqual(masked.data?.mask_info, []);
});

test("음악 영상은 로그인과 과금 확인, 올바른 입력이 모두 있어야 오디오 검증을 시작한다", async () => {
  const { calls, client } = mockFetch([]);
  const controller = new MotionProductionController(client);
  const input = { operation: "vibe-mv", payload: { audio_media_id: 42 }, costConfirmed: true };
  assert.ok(controller.capabilities().operations["vibe-mv"]);
  await assert.rejects(() => controller.submit(undefined, KEY, input), (e: unknown) => e instanceof HttpException && e.getStatus() === 401);
  await assert.rejects(() => controller.submit("owner", undefined, input), HttpException);
  await assert.rejects(() => controller.submit("owner", KEY, { ...input, costConfirmed: false }), HttpException);
  await assert.rejects(() => controller.submit("owner", KEY, { ...input, payload: { ...input.payload, mv_style: "Custom" } }), HttpException);
  assert.equal(calls.length, 0);
});

test("같은 계정과 음원으로 사전 검증한 뒤 고유 요청 ID로 음악 영상을 한 번만 제출한다", async () => {
  const { calls, client } = mockFetch([reply({}), reply({ video_id: 510, credits: 170 })]);
  const payload = { audio_media_id: 42, lyric_text: "같이 걸어요", mv_style: "Holiday" };
  const result = await client.submit(KEY, "vibe-mv", payload);
  assert.deepEqual(calls.map((call) => call.url), [
    "https://app-api.pixverse.ai/openapi/v2/audio/verification", "https://app-api.pixverse.ai/openapi/v2/video/music_mv_agent/generate",
  ]);
  for (const { init } of calls) {
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "manual");
    assert.equal(new Headers(init?.headers).get("API-KEY"), KEY);
  }
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { audio_media_id: 42 });
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { ...payload, mv_agent_type: "vibe_mv_v3_custom" });
  assert.notEqual(result.traceId, new Headers(calls[0].init?.headers).get("Ai-trace-id"));
  assert.equal(result.traceId, new Headers(calls[1].init?.headers).get("Ai-trace-id"));
  assert.equal(result.kind, "video");
  assert.equal(result.taskId, "510");
  assert.equal(result.status, "accepted");
  assert.equal(result.credits, 170);
});

test("다른 계정·검열 거절·모호한 검증 응답과 전송 오류는 생성 전에 중단하고 접수 불명으로 잠그지 않는다", async () => {
  for (const failure of [reply(null, 500047), reply(null, 500063), reply(null, 987654), reply(null),
    reply({ verified: false }), new Response("{}", { status: 503 }), new Error(KEY)]) {
    const { calls, client } = mockFetch([failure]);
    const controller = new MotionProductionController(client);
    const input = { operation: "vibe-mv", payload: { audio_media_id: 42 }, costConfirmed: true };
    await assert.rejects(() => controller.submit("owner", KEY, input), (error: unknown) => {
      assert.ok(error instanceof HttpException);
      assert.equal(error.getStatus(), 400);
      const body = error.getResponse() as Record<string, unknown>;
      assert.equal(body.code, "MOTION_AUDIO_VERIFICATION_FAILED");
      assert.equal(body.deliveryUnknown, false);
      assert.equal(body.retryable, false);
      assert.ok(!JSON.stringify(body).includes(KEY));
      return true;
    });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith("/audio/verification"));
  }
});

test("오디오 사전 검증 지연은 생성 없이 중단하며 검증 후 유료 호출의 타임아웃만 접수 불명이다", async () => {
  vi.useFakeTimers();
  try {
    for (const verified of [false, true]) {
      let calls = 0;
      const client = new MotionProviderClient(async (_input, init) => {
        calls += 1;
        if (verified && calls === 1) return reply({});
        return new Promise<Response>((_resolve, reject) => {
          assert.ok(init?.signal);
          init.signal.addEventListener("abort", () => reject(new Error(KEY)), { once: true });
        });
      });
      const pending = rejectsCode(() => client.submit(KEY, "vibe-mv", { audio_media_id: 42 }),
        verified ? "TRANSPORT_ERROR" : "AUDIO_VERIFICATION_FAILED", verified);
      await vi.advanceTimersByTimeAsync(verified ? 30000 : 15000);
      await pending;
      assert.equal(calls, verified ? 2 : 1);
    }
  } finally { vi.useRealTimers(); }
});

test("검증 후 생성 요청이 명시적으로 거절되거나 작업 번호가 누락되어도 다시 제출하지 않는다", async () => {
  for (const invalidResponse of [false, true]) {
    const { calls, client } = mockFetch([reply({}), invalidResponse ? reply({}) : reply(null, 701020)]);
    await rejectsCode(() => client.submit(KEY, "vibe-mv", { audio_media_id: 42 }),
      invalidResponse ? "INVALID_RESPONSE" : "PROVIDER_REJECTED", invalidResponse);
    assert.equal(calls.length, 2);
  }
});

test("매물 투어는 비용 동의 후 수동 입력만 전송하고 반환된 영상 번호를 보존한다", async () => {
  const { calls, client } = mockFetch([reply({ video_id: 611, credits: 160 })]);
  const controller = new MotionProductionController(client);
  const payload = { prompt: "A garden with a pond.", img_references: [1, 2, 3, 4, 5].map((img_id) => ({ img_id })),
    lip_sync_tts_speaker_id: "api-user-tts-12" };
  const body = { operation: "real-estate-agent", payload };
  await assert.rejects(() => controller.submit("owner", KEY, body), HttpException);
  await assert.rejects(() => controller.submit("owner", KEY, { ...body, costConfirmed: true,
    payload: { ...payload, audio_media_id: 123 } }), HttpException);
  assert.equal(calls.length, 0);
  const result = await controller.submit("owner", KEY, { ...body, costConfirmed: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://app-api.pixverse.ai/openapi/v2/video/agent/generate");
  const outgoing = JSON.parse(String(calls[0].init?.body)) as Record<string, unknown>;
  assert.equal(outgoing.mode, "property_tour");
  assert.equal(outgoing.language_code, "en-US");
  assert.deepEqual(outgoing.img_references, payload.img_references);
  assert.equal(result.kind, "video");
  assert.ok("id" in result);
  assert.equal(result.id, "611");
});

test.each(["1.5", "9007199254740991.1", "9007199254740992", 1.5, Number.MAX_SAFE_INTEGER + 1, -1])(
  "마스크 keyframe_id %s의 소수점과 정밀도 손실을 숨기지 않는다", async (keyframe) => {
    const { client } = mockFetch([reply({ keyframe_id: keyframe, mask_info: [] })]);
    await rejectsCode(() => client.submit(KEY, "select-mask", { video_media_id: 1 }), "INVALID_RESPONSE", true);
  },
);

test("정수 메타데이터의 소수 값은 반올림하지 않고 제외한다", async () => {
  const { client } = mockFetch([reply({ id: 1, status: 5, outputWidth: "9007199254740991.1", outputHeight: 720.5 })]);
  const result = await client.status(KEY, "video", "1");
  assert.equal(result.data?.width, undefined);
  assert.equal(result.data?.height, undefined);
});

test("catalog results expose bounded metadata instead of untrusted envelope fields", async () => {
  const { client } = mockFetch([reply({ effect_items: [{
    template_id: 1, display_name: "Example", display_prompt: "A short scene", arbitrary: KEY,
    thumbnail_video_url: "https://attacker.example/demo.mp4", credit_consume: [{ consume_desc_key: "720p", credit: "15" }],
  }] })]);
  const result = await client.catalog(KEY, "templates", { page: 1, pageSize: 10 });
  const items = result.data?.items as Array<Record<string, unknown>>;
  assert.equal(items[0].template_id, "1");
  assert.equal(items[0].arbitrary, undefined);
  assert.equal(items[0].thumbnail_video_url, undefined);
  assert.deepEqual(items[0].credit_consume, [{ consume_desc_key: "720p", credit: 15 }]);
  assert.ok(!JSON.stringify(result).includes(KEY));
});

test("카탈로그 문구의 C0·DEL만 공백으로 바꾸고 유니코드 코드 포인트 단위로 제한한다", async () => {
  const controls = Array.from({ length: 32 }, (_, code) => String.fromCharCode(code)).join("") + String.fromCharCode(127);
  const { client } = mockFetch([reply({ effect_items: [
    { template_id: 1, display_name: "한😀" + controls + " \u0085\u00a0끝" },
    { template_id: 2, display_name: "😀".repeat(201) },
  ] })]);
  const result = await client.catalog(KEY, "templates");
  const items = result.data?.items;
  assert.ok(Array.isArray(items));
  assert.equal(items.length, 2);
  assert.equal(items[0].display_name, "한😀" + " ".repeat(33) + " \u0085\u00a0끝");
  assert.equal(items[1].display_name, "😀".repeat(200));
});

test("카탈로그의 마지막 페이지는 total이 꽉 차더라도 다음 페이지를 만들지 않는다", async () => {
  const data = Array.from({ length: 10 }, (_, i) => ({ speaker_id: String(i + 1), name: "Voice " + (i + 1) }));
  const { calls, client } = mockFetch([reply({ total: 10, data })]);
  const result = await client.catalog(KEY, "speakers", { page: 1, pageSize: 10 });
  assert.equal(result.data?.nextPage, undefined);
  assert.equal(calls[0].url, "https://app-api.pixverse.ai/openapi/v2/video/tts_speaker?page_num=1&page_size=10&speaker_type=all");
});

test("MIME·크기·카탈로그 페이지·BYOK 검증은 공급자 호출 전에 끝난다", async () => {
  const { calls, client } = mockFetch([]);
  await assert.rejects(() => client.upload(KEY, "image", { bytes: new Uint8Array(), filename: "empty.png", mimeType: "image/png" }), MotionValidationError);
  await assert.rejects(() => client.upload(KEY, "image", { bytes: new Uint8Array([1]), filename: "unsupported.svg", mimeType: "image/svg+xml" }), MotionValidationError);
  await assert.rejects(() => client.catalog(KEY, "templates", { page: 0 }), MotionValidationError);
  await assert.rejects(() => client.catalog("", "balance"), MotionValidationError);
  assert.equal(calls.length, 0);
});
