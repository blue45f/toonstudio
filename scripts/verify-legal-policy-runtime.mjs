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
} = require("../apps/api/dist/packages/core/src/legal-policy.js");
const {
  createPolicyResolver,
} = require("../apps/api/dist/apps/api/src/modules/legal/legal-policy-resolver.js");
const {
  LegalController,
} = require("../apps/api/dist/apps/api/src/modules/legal/legal.controller.js");

// Privacy & Terms revision 2026-12-02: PIPA Art. 22-2/26/28-8/29/30, AI Basic Act Art. 31, E-Commerce Art. 17.
// Pin those reviewed versions; a runtime/build repair must never rewrite the policy body.
for (const [policy, digest] of [
  ["terms-of-service", "995482dc26c4d00e687904bc22a2247ddb7503d472f14138b285f8aa174b0589"],
  ["privacy-policy", "5d91dc248320d6a023896a82364ed8f7c5202d140017dfc91dcdaa660d38873f"],
]) {
  test(`${policy}: reviewed legal body is unchanged and its identity is stable`, () => {
    const document = getStaticPolicyDocument(policy);
    assert.equal(createHash("sha256").update(document.body).digest("hex"), digest);
    assert.equal(document.source, "static");
    if (policy === "privacy-policy") {
      assert.equal(document.versionLabel, "내장본 v2026.12.02");
      assert.equal(document.contentHash, "static-privacy-20261202-toonstudio-pipa-compliance");
    }
    if (policy === "terms-of-service") {
      assert.equal(document.versionLabel, "내장본 v2026.12.02");
      assert.equal(document.contentHash, "static-terms-20261202-toonstudio-ai-ecommerce");
    }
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
