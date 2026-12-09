import assert from "node:assert/strict";
import test from "node:test";
import { MotionProviderClient, MotionProviderError, safeMotionOutputUrl } from "./motion-provider-client";
import { MotionValidationError } from "./motion-provider-contract";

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
  await rejectsCode(() => redirected.client.submit(KEY, "text-to-video", PAYLOAD), "HTTP_ERROR", false);
  assert.equal(redirected.calls.length, 1);
  const failed = mockFetch([new Response(null, { status: 503 })]);
  await rejectsCode(() => failed.client.submit(KEY, "text-to-video", PAYLOAD), "HTTP_ERROR", true);
});

test("key control characters, path injection, and invalid operations never call the provider", async () => {
  const { calls, client } = mockFetch([]);
  await assert.rejects(() => client.submit(KEY + "\r\nX-Other: bad", "text-to-video", PAYLOAD), MotionValidationError);
  await assert.rejects(() => client.status(KEY, "video", "../account/balance"), MotionValidationError);
  await assert.rejects(() => client.submit(KEY, "modify", {}), MotionValidationError);
  assert.equal(calls.length, 0);
});

test("task result identity is checked before exposing output", async () => {
  const { client } = mockFetch([reply({ id: 124, status: 1, url: "https://media.pixverse.ai/result.mp4" })]);
  await rejectsCode(() => client.status(KEY, "video", "123"), "INVALID_RESPONSE", false);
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
  for (const unsafe of ["http://media.pixverse.ai/a.mp4", "https://media.pixverse.ai.evil.test/a.mp4",
    "https://user:pass@media.pixverse.ai/a.mp4", "https://media.pixverse.ai:8443/a.mp4", "https://127.0.0.1/a.mp4"]) {
    assert.equal(safeMotionOutputUrl(unsafe), undefined);
  }
});

test("response limits apply to streamed bytes even without content-length", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); controller.close(); },
  });
  const { client, calls } = mockFetch([new Response(stream)]);
  await rejectsCode(() => client.submit(KEY, "text-to-video", PAYLOAD), "RESPONSE_TOO_LARGE", true);
  assert.equal(calls.length, 1);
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
