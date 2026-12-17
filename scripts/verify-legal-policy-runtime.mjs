import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";

// Exercise emitted JavaScript, not a TS-aware source alias, in required API builds.
const require = createRequire(import.meta.url);
const {
  getStaticPolicyDocument,
  isPolicySlug,
  parsePolicyDocument,
} = require("../apps/api/dist/packages/contracts/src/legal-policy.js");
const {
  createPolicyResolver,
} = require("../apps/api/dist/apps/api/src/modules/legal/legal-policy-resolver.js");
const {
  LegalController,
} = require("../apps/api/dist/apps/api/src/modules/legal/legal.controller.js");

// 기존 시행일 2026-12-02, AI 전송 안내 보완일 2026-12-09, 베타·사업 결정 반영일 2026-12-17을 구분한다.
// OpenRouter의 2027-01-10 시행 예정 조건을 고지해도 ToonStudio 약관 시행일을 바꾸지 않는다.
// 검토한 본문·식별자를 고정하며, 런타임/빌드 수리로 안내를 암묵적으로 바꾸지 않는다.
for (const [policy, digest, versionLabel, contentHash] of [
  [
    "terms-of-service",
    "0d1b227b24a48d9e1c13c9c57cbe87ccb97f81ea823efb2cd9c420d3a9624bd0",
    "내장본 v2026.12.17 · 베타·사업 결정 반영",
    "static-terms-20261217-beta-business-decisions",
  ],
  [
    "privacy-policy",
    "c9105171a44c526baee27a7af97759a50ab1a5ca8fad7b41d5d13bd913d20630",
    "내장본 v2026.12.09 · AI 전송 안내 보완",
    "static-privacy-20261209-ai-transmission-notice",
  ],
]) {
  test(`${policy}: reviewed legal body is unchanged and its identity is stable`, () => {
    const document = getStaticPolicyDocument(policy);
    assert.equal(createHash("sha256").update(document.body).digest("hex"), digest);
    assert.equal(document.source, "static");
    assert.equal(document.effectiveAt, "2026-12-02T00:00:00.000+09:00");
    assert.equal(document.versionLabel, versionLabel);
    assert.equal(document.contentHash, contentHash);
    assert.equal(document, getStaticPolicyDocument(policy));
    assert.equal(Object.isFrozen(document), true);
    assert.throws(() => { document.body = "changed"; }, TypeError);
  });
}

test("invalid policy paths remain 404", async () => {
  const controller = new LegalController();
  for (const value of ["unknown", "__proto__", "../privacy-policy", "Privacy-Policy"]) {
    assert.equal(isPolicySlug(value), false);
    await assert.rejects(controller.getPolicy(value), (error) => error.getStatus() === 404);
  }
});

test("the resolver returns only the bundled first-party authority and performs no external fetch", async () => {
  let externalCalls = 0;
  const read = createPolicyResolver(async () => {
    externalCalls += 1;
    throw new Error("external fetch must not run");
  });

  for (const slug of ["privacy-policy", "terms-of-service"]) {
    assert.deepEqual(await read(slug), getStaticPolicyDocument(slug));
  }
  assert.equal(externalCalls, 0);
});

test("callers receive isolated copies and cannot mutate the canonical policy", async () => {
  const read = createPolicyResolver();
  const first = await read("privacy-policy");
  first.body = "caller mutation";
  const second = await read("privacy-policy");
  assert.equal(second.body, getStaticPolicyDocument("privacy-policy").body);
  assert.notEqual(first, second);
});

test("same-origin decoding accepts only the exact bundled document", () => {
  const slug = "privacy-policy";
  const policy = getStaticPolicyDocument(slug);
  assert.equal(parsePolicyDocument(policy, slug, true), policy);
  assert.throws(() => parsePolicyDocument(policy, slug), /policy_payload_malformed/);
  for (const change of [
    { body: "changed" },
    { contentHash: "changed" },
    { versionLabel: "changed" },
    { policySlug: "terms-of-service" },
    { effectiveAt: "changed" },
    { source: "termsdesk" },
  ]) {
    assert.throws(
      () => parsePolicyDocument({ ...policy, ...change }, slug, true),
      /policy_payload_malformed/,
    );
  }
});

test("direct resolver callers cannot inject paths, URLs or prototype keys", async () => {
  const read = createPolicyResolver();
  for (const value of [
    "unknown",
    "__proto__",
    "constructor",
    "../privacy-policy",
    "Privacy-Policy",
    "https://example.invalid/",
    "//example.invalid/",
    "privacy-policy?next=elsewhere",
    "privacy-policy%2f..",
    "privacy-policy#fragment",
    "privacy-policy\u0000",
    null,
    undefined,
    0,
    {},
    new String("privacy-policy"),
  ]) {
    await assert.rejects(read(value), /policy_not_found/);
  }
});
