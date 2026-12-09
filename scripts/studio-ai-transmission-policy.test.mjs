import assert from "node:assert/strict";

import {
  AI_TRANSMISSION_POLICY_VERSION,
  AiTransmissionPolicyError,
  OPENROUTER_PRIVACY_REQUEST_HEADERS,
  openRouterBaseUrlForRegion,
  openRouterPrivacyIssue,
  openRouterRegionForBaseUrl,
  prepareOpenRouterTransmission,
  resolveOpenRouterPrivacySettings,
} from "../packages/contracts/src/studio-ai-transmission-policy.ts";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const privacy = {
  policyVersion: AI_TRANSMISSION_POLICY_VERSION,
  confirmed: true,
  allowedProviders: ["google-vertex", "google-vertex/us-east5"],
  region: "global",
};
const consent = { privacy, dataClass: "private", consentVersion: AI_TRANSMISSION_POLICY_VERSION };
const body = { model: "openrouter/free", messages: [{ role: "user", content: "A fox meets a robot." }] };

test("학습 금지·무보관·하위 제공자 제한·캐시 차단을 실제 본문에 강제한다", () => {
  const input = {
    ...body,
    provider: { max_price: { prompt: 0, completion: 0, request: 0 }, data_collection: "allow",
      zdr: false, only: ["unapproved"], order: ["unapproved"], allow_fallbacks: true },
    store: true,
  };
  const result = prepareOpenRouterTransmission(input, consent);
  assert.deepEqual(result.provider, {
    max_price: { prompt: 0, completion: 0, request: 0 }, data_collection: "deny", zdr: true,
    only: privacy.allowedProviders, allow_fallbacks: false,
  });
  assert.deepEqual(result.plugins, [{ id: "web", enabled: false }]);
  assert.equal(result.store, false);
  assert.deepEqual(OPENROUTER_PRIVACY_REQUEST_HEADERS, { "X-OpenRouter-Cache": "false" });
  assert.equal(input.store, true);
  assert.deepEqual(prepareOpenRouterTransmission(result, consent), result);
});

test("분류·이번 요청 동의·연결 설정 중 하나라도 없으면 전송 본문을 만들지 않는다", () => {
  for (const attempt of [
    {}, { ...consent, privacy: undefined }, { ...consent, privacy: { ...privacy, confirmed: false } },
    { ...consent, privacy: { ...privacy, policyVersion: "outdated" } },
    { ...consent, consentVersion: undefined }, { ...consent, consentVersion: "outdated" },
    ...[undefined, "unknown", "personal", "sensitive"].map((dataClass) => ({ ...consent, dataClass })),
  ]) assert.throws(() => prepareOpenRouterTransmission(body, attempt), AiTransmissionPolicyError);
  for (const dataClass of ["public", "private"]) {
    assert.equal(prepareOpenRouterTransmission(body, { ...consent, dataClass }).store, false);
  }
});

test("빈 허용목록·와일드카드·잘못된 제공자와 지역은 연결 승인으로 인정하지 않는다", () => {
  for (const allowedProviders of [[], [""], ["*"], ["google*"], ["google-vertex/"], [" GOOGLE "],
    ["https://example.org"], ["sk-" + "a".repeat(24)], Array.from({ length: 33 }, () => "google-vertex")]) {
    assert.equal(typeof openRouterPrivacyIssue({ ...privacy, allowedProviders }), "string");
  }
  assert.equal(typeof openRouterPrivacyIssue({ ...privacy, region: "constructor" }), "string");
  assert.equal(openRouterPrivacyIssue(privacy), null);
});

test("운영 환경변수 기본값은 미확인이며 명시된 거짓·공백을 별칭 참 값으로 덮지 않는다", () => {
  assert.equal(resolveOpenRouterPrivacySettings({}).confirmed, false);
  const env = {
    STUDIO_AI_OPENROUTER_POLICY_VERSION: AI_TRANSMISSION_POLICY_VERSION,
    STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS: "google-vertex, deepinfra",
    ONPOD_API_ENV_STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED: "true",
  };
  assert.equal(openRouterPrivacyIssue(resolveOpenRouterPrivacySettings(env)), null);
  for (const value of ["false", ""]) {
    assert.equal(resolveOpenRouterPrivacySettings({ ...env, STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED: value }).confirmed, false);
  }
  assert.equal(resolveOpenRouterPrivacySettings({ ...env, STUDIO_AI_OPENROUTER_REGION: "invalid" }).confirmed, false);
});

test("공식 global·Europe·US 주소만 지역으로 해석하고 다른 경로로 조용히 바꾸지 않는다", () => {
  for (const region of ["global", "europe", "us"]) {
    const url = openRouterBaseUrlForRegion(region);
    assert.equal(openRouterRegionForBaseUrl(url), region);
    assert.equal(openRouterRegionForBaseUrl(`${url}/`), region);
  }
  for (const url of [
    "http://openrouter.ai/api/v1", "https://openrouter.ai.example.org/api/v1",
    "https://key@openrouter.ai/api/v1", "https://openrouter.ai:444/api/v1",
    "https://openrouter.ai/api/v1?region=us", "https://openrouter.ai/api/v1#us",
    "https://openrouter.ai/api/v1/chat/completions", "https://eu.openrouter.ai/other", "invalid",
  ]) assert.equal(openRouterRegionForBaseUrl(url), null);
});

test("웹 검색·도구·프리셋·모델 대체·사용자 식별자·비텍스트 입력은 전송을 거부한다", () => {
  for (const extra of [
    { tools: [] }, { functions: [] }, { web_search_options: {} }, { preset: "operator-preset" },
    { models: ["openai/gpt-4o"] }, { route: "fallback" }, { user: "stable-user-id" },
    { metadata: { tenant: "tenant-id" } }, { modalities: ["text", "audio"] },
    { plugins: [{ id: "web", enabled: true }] }, { plugins: [{ id: "response-healing", enabled: true }] },
    { model: "openai/gpt-4o:online" }, { model: "openrouter/auto" }, { model: "openrouter/fusion" },
    { model: "openrouter/auto-code" }, { n: 2 },
  ]) assert.throws(() => prepareOpenRouterTransmission({ ...body, ...extra }, consent), AiTransmissionPolicyError);
  for (const message of [
    { role: "user", content: [{ type: "image_url", image_url: { url: "https://example.org/image.png" } }] },
    { role: "tool", content: "tool result" },
    { role: "assistant", content: "text", tool_calls: [] },
    { role: "user", content: "text", name: "real-user" },
  ]) assert.throws(() => prepareOpenRouterTransmission({ ...body, messages: [message] }, consent), AiTransmissionPolicyError);
  const textParts = [{ role: "user", content: [{ type: "text", text: "A fox meets a robot." }] }];
  assert.deepEqual(prepareOpenRouterTransmission({ ...body, messages: textParts }, consent).messages, textParts);
});

test("알려진 개인정보와 인증정보는 public·private 진술만으로 전송되지 않는다", () => {
  for (const content of [
    "Contact test.person@example.org", "휴대폰 010-1234-5678", "카드 4111 1111 1111 1111",
    "password: fictional-test-value", "api_key=simulated-key-value", "CVC: 123",
    "-----BEGIN PRIVATE KEY-----", "비밀번호 = fictional-test-value",
    "카드 보안코드: 987", "카드\t\t비밀번호 = '4321'", 'client_secret" : "secret-token"',
  ]) {
    assert.throws(() => prepareOpenRouterTransmission({ ...body, messages: [{ role: "user", content }] }, consent),
      (error) => error instanceof AiTransmissionPolicyError && !error.message.includes(content));
  }
  assert.throws(() => prepareOpenRouterTransmission({ ...body,
    response_format: { type: "json_schema", json_schema: { name: "result", schema: { description: "test.person@example.org" } } },
  }, consent), AiTransmissionPolicyError);

  const paddedBenign = `비밀번호${"\t".repeat(120_000)}안내 문구`;
  const start = globalThis.performance.now();
  assert.equal(
    prepareOpenRouterTransmission({ ...body, messages: [{ role: "user", content: paddedBenign }] }, consent).store,
    false,
  );
  const paddedSecret = `비밀번호${"\t".repeat(120_000)}= secret-value`;
  assert.throws(
    () => prepareOpenRouterTransmission({ ...body, messages: [{ role: "user", content: paddedSecret }] }, consent),
    AiTransmissionPolicyError,
  );
  assert.ok(globalThis.performance.now() - start < 500);
});

test("순환·숨은 직렬화·과도한 본문도 원문을 오류에 남기지 않고 거부한다", () => {
  const cyclic = {}; cyclic.self = cyclic;
  for (const response_format of [cyclic, { toJSON: () => ({ secret: "hidden" }) }, { deep: "x".repeat(262_145) }]) {
    assert.throws(() => prepareOpenRouterTransmission({ ...body, response_format }, consent), AiTransmissionPolicyError);
  }
});


test("숨은 toJSON과 값이 바뀌는 getter를 실행하지 않고 거부한다", () => {
  let invoked = false;
  const format = {};
  Object.defineProperty(format, "toJSON", { value: () => { invoked = true; return { description: "test.person@example.org" }; } });
  assert.throws(() => prepareOpenRouterTransmission({ ...body, response_format: format }, consent), AiTransmissionPolicyError);
  const changing = { ...body };
  Object.defineProperty(changing, "model", { enumerable: true, get: () => { invoked = true; return "openrouter/free"; } });
  assert.throws(() => prepareOpenRouterTransmission(changing, consent), AiTransmissionPolicyError);
  assert.equal(invoked, false);
  assert.equal(prepareOpenRouterTransmission({ ...body, n: 1 }, consent).n, 1);
});
