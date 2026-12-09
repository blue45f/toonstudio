import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";

import {
  parseStudioAiIdempotencyKey,
  STUDIO_AI_IDEMPOTENCY_RECEIPT_RETENTION_MS,
  studioAiCanonicalMessagesRequestHash,
  studioAiCanonicalRequestHash,
  studioAiUserIdempotencyKeyHash,
} from "./studio-ai-idempotency";

import type { StudioAiMessagesRequest } from "./studio-ai-messages.dto";
import type { StudioAiChatDto } from "./studio-ai.dto";

const input = {
  task: "composition",
  promptVersion: 1,
  system: "구도를 제안하세요.",
  user: "교실 장면",
} as StudioAiChatDto;

describe("Studio AI durable idempotency identity", () => {
  it("keeps an ambiguity window well beyond the maximum provider timeout without blocking a day", () => {
    const maximumProviderTimeoutMs = 120_000;
    const leaseGraceMs = 15_000;
    expect(STUDIO_AI_IDEMPOTENCY_RECEIPT_RETENTION_MS).toBe(30 * 60 * 1_000);
    expect(STUDIO_AI_IDEMPOTENCY_RECEIPT_RETENTION_MS).toBeGreaterThan(
      (maximumProviderTimeoutMs + leaseGraceMs) * 10
    );
    expect(STUDIO_AI_IDEMPOTENCY_RECEIPT_RETENTION_MS).toBeLessThan(24 * 60 * 60 * 1_000);
  });

  it("accepts the exact bounded ASCII operation id and rejects ambiguous normalization", () => {
    const key = "composition-00000000-0000-4000-8000-000000000001";
    expect(parseStudioAiIdempotencyKey(key)).toBe(key);
    expect(() => parseStudioAiIdempotencyKey(` ${key}`)).toThrow(/Idempotency-Key/u);
    expect(() => parseStudioAiIdempotencyKey("short-key")).toThrow(/Idempotency-Key/u);
    expect(() => parseStudioAiIdempotencyKey(`composition-${"x".repeat(128)}`)).toThrow(
      /Idempotency-Key/u
    );
    expect(() => parseStudioAiIdempotencyKey("composition-key-with-한글-0001")).toThrow(
      /Idempotency-Key/u
    );
  });

  it("binds the opaque key to the authenticated user without storing either input", () => {
    const key = "composition-00000000-0000-4000-8000-000000000001";
    const first = studioAiUserIdempotencyKeyHash("user-a", key);
    const repeated = studioAiUserIdempotencyKeyHash("user-a", key);
    const otherUser = studioAiUserIdempotencyKeyHash("user-b", key);
    expect(first).toEqual(repeated);
    expect(first).toHaveLength(32);
    expect(otherUser).not.toEqual(first);
    expect(Buffer.from(first).toString("hex")).not.toContain("composition");
  });

  it("canonicalizes omitted provider to auto and changes on any paid request field", () => {
    const base = studioAiCanonicalRequestHash(input);
    expect(base).toEqual(studioAiCanonicalRequestHash({ ...input, provider: "auto" }));
    expect(base).not.toEqual(studioAiCanonicalRequestHash({ ...input, provider: "deepseek" }));
    expect(base).not.toEqual(studioAiCanonicalRequestHash({ ...input, user: "다른 장면" }));
    expect(base).toHaveLength(32);
  });

  it("상한 미지정의 기존 해시를 보존하고 상한·제공자 순서·동의를 요청 ID에 결합한다", () => {
    const legacy = createHash("sha256").update(JSON.stringify([
      "toonstudio-studio-ai-request-v1", input.task, "auto", input.promptVersion, input.system, input.user,
    ])).digest();
    expect(Buffer.from(studioAiCanonicalRequestHash(input))).toEqual(legacy);
    const capped = { ...input, maxCredits: 3 };
    const digest = studioAiCanonicalRequestHash(capped);
    expect(digest).not.toEqual(studioAiCanonicalRequestHash(input));
    expect(digest).not.toEqual(studioAiCanonicalRequestHash({ ...capped, maxCredits: 4 }));
    expect(digest).not.toEqual(studioAiCanonicalRequestHash({ ...capped, providerOrder: ["groq"] }));
    expect(digest).not.toEqual(studioAiCanonicalRequestHash({ ...capped, allowTrainingProviders: true }));
    expect(digest).toEqual(studioAiCanonicalRequestHash({ ...capped, provider: "auto" }));
  });

  it("treats a re-run of the same assist request with a new key as a new request, but keeps same-key replays identical", () => {
    const messages = {
      max_tokens: 800,
      messages: [{ role: "user", content: "이 컷의 구도를 점검해 줘" }],
    } as StudioAiMessagesRequest;
    const first = studioAiCanonicalMessagesRequestHash(messages, "assist-run-1");
    expect(studioAiCanonicalMessagesRequestHash(messages, "assist-run-1")).toEqual(first);
    expect(studioAiCanonicalMessagesRequestHash(messages, "assist-run-2")).not.toEqual(first);
    expect(studioAiCanonicalMessagesRequestHash({ ...messages, max_tokens: 900 }, "assist-run-1")).not.toEqual(first);
    expect(first).toHaveLength(32);
  });
});
