import { describe, expect, it } from "vitest";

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

  it("같은 작업 키의 데이터 분류·정책 동의 변경을 다른 요청으로 판정한다", () => {
    const consent = { dataClass: "private" as const, openRouterPolicyVersion: "2027-01-10" };
    const base = studioAiCanonicalRequestHash({ ...input, ...consent });
    expect(base).not.toEqual(studioAiCanonicalRequestHash(input));
    expect(base).not.toEqual(studioAiCanonicalRequestHash({ ...input, ...consent, dataClass: "public" }));
    expect(base).not.toEqual(studioAiCanonicalRequestHash({ ...input, ...consent, openRouterPolicyVersion: "expired" }));
    const messages: StudioAiMessagesRequest = { ...consent, max_tokens: 100, messages: [{ role: "user", content: "허구의 장면" }] };
    expect(studioAiCanonicalMessagesRequestHash(messages, "same-operation"))
      .not.toEqual(studioAiCanonicalMessagesRequestHash({ ...messages, dataClass: "sensitive" }, "same-operation"));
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
