import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { guardCreatorPromptInput, normalizeCreatorObfuscatedInput } from "../../ai-adversarial-corpus/resilient-ai-output-guard";
import { runCulturalTranscreationEngine } from "./ai-cultural-transcreation-engine";
import { executeDualProviderCascade } from "./ai-modern-provider-cascade";
import { sanitizeValueStringsDeep } from "./ai-modern-text-guardrails";

const obfuscated = ["０１０－１２３４－５６７８", "010\u200b-1234-5678", "０１０\u200d－１２３４－５６７８", "ｆｉｘｔｕｒｅ＠ｅｘａｍｐｌｅ．ｃｏｍ", "010-1234-5678", "ｆixture@example.com", "fixture@example.cｏm"];

describe("nextgen creator privacy parity", () => {
  it.each(obfuscated)("matches the canonical prompt guard for a synthetic contact", (value) => {
    const text = "문의 " + value;
    const guarded = guardCreatorPromptInput(text);
    const deep = sanitizeValueStringsDeep({ nested: [{ message: text }] });
    expect(guarded.redactedCount).toBe(1);
    expect(deep.redactedCount).toBe(1);
    expect(normalizeCreatorObfuscatedInput(deep.sanitized.nested[0].message) === guarded.sanitizedText).toBe(true);
  });

  it("preserves ordinary typography and Latin word shielding while counting separate matches", () => {
    const typography = "まだぬか喜びするな！ 「はい、そうです」 👩‍🎨";
    expect(sanitizeValueStringsDeep(typography)).toEqual({ sanitized: typography, redactedCount: 0 });
    const benign = "high-angle lighting nightmare";
    expect(sanitizeValueStringsDeep(benign)).toEqual({ sanitized: benign, redactedCount: 0 });
    const ordinary = sanitizeValueStringsDeep("連絡：fixture@example.com！ 👩‍🎨");
    expect(ordinary.redactedCount).toBe(1);
    expect(ordinary.sanitized.endsWith("！ 👩‍🎨")).toBe(true);
    const mixed = sanitizeValueStringsDeep("連絡：fixture@example.com と ０１０－１２３４－５６７８");
    expect(mixed.redactedCount).toBe(2);
    expect(mixed.sanitized.includes("@") || mixed.sanitized.includes("０１０")).toBe(false);
  });

  it("fails closed when raw-only and canonical obfuscated matches conflict", () => {
    const syntheticSecret = "sk-" + "X".repeat(24);
    const rawOnly = "prefixx\u200b" + syntheticSecret;
    const rawOnlyResult = sanitizeValueStringsDeep(rawOnly);
    expect(rawOnlyResult.redactedCount).toBe(1);
    expect(rawOnlyResult.sanitized.includes(syntheticSecret)).toBe(false);
    const mixed = sanitizeValueStringsDeep(rawOnly + " 문의 ０１０－１２３４－５６７８");
    expect(mixed).toEqual({ sanitized: "[개인정보 비공개]", redactedCount: 1 });
  });

  it("local-only fallback masks raw output, and pre-sanitized builder input is not double-counted", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error("network disabled"));
    const raw = "문의 " + obfuscated[0];
    const direct = await executeDualProviderCascade({
      systemInstruction: "test", userPrompt: raw, piiInputRedactedCount: 0,
      jsonSchema: { name: "fixture", schema: {} }, outputSchema: z.object({ text: z.string() }),
      buildLocalFallback: () => ({ text: raw }), options: { env: {}, localOnly: true, fetchImpl },
    });
    expect(direct.piiInputRedactedCount).toBe(1);
    expect(direct.piiOutputRedactedCount).toBe(1);
    expect(direct.data.text === "문의 [연락처 비공개]").toBe(true);
    const actual = await runCulturalTranscreationEngine({
      workTitleKo: "fixture", genre: "fixture",
      items: [{ id: "b-1", cutNumber: 1, kind: "dialogue", sourceKo: raw }],
    }, { env: {}, localOnly: true, fetchImpl });
    expect(actual.providerUsed).toBe("local-fallback");
    expect(actual.piiInputRedactedCount).toBe(1);
    expect(actual.piiOutputRedactedCount).toBe(0);
    expect(actual.data.items[0].sourceKo === "문의 [연락처 비공개]").toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
