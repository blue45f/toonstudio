import { describe, expect, it, vi } from "vitest";
import { runCulturalTranscreationEngine } from "./ai-cultural-transcreation-engine";

async function mockTranslation(sourceKo: string, enText: string) {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [{ id: "b", enText }] }) } }] }), { status: 200 }));
  const result = await runCulturalTranscreationEngine({
    workTitleKo: "fixture", genre: "fixture",
    items: [{ id: "b", cutNumber: 1, kind: "dialogue", sourceKo, maxLines: 6, maxCharsPerLine: 48 }],
  }, { env: { OPENAI_API_KEY: "fixture-not-a-key" }, preferredOrder: ["openai"], fetchImpl });
  expect(fetchImpl).toHaveBeenCalledOnce();
  return result;
}

describe("grammatical calque repair", () => {
  it.each([
    ["김칫국부터 마시지 마!", "Don't drink kimchi soup yet. We haven't won!", "Don't get ahead of yourself yet. We haven't won!"],
    ["김칫국부터 마시지 마!", "DO NOT DRINK KIMCHI SOUP YET!", "DO NOT GET AHEAD OF YOURSELF YET!"],
    ["김칫국부터 마시지 마!", "Stop drinking kimchi soup. Wait here.", "Stop counting chickens before they hatch. Wait here."],
    ["식은 죽 먹기!", "It's eating cold porridge. We can do this!", "It's a piece of cake. We can do this!"],
    ["발이 넓네.", "She has wide feet. She knows the mayor.", "She is well-connected. She knows the mayor."],
  ])("preserves full surrounding sentences, negation, case and budgets", async (source, text, expected) => {
    const result = await mockTranslation(source, text);
    expect(result.providerUsed).toBe("openai");
    const translation = result.data.items[0].translations.en;
    expect(translation.text.replace(/\n/g, " ")).toBe(expected);
    expect(translation.budgetCompliant).toBe(true);
    expect(translation.lineCount).toBeLessThanOrEqual(6);
    expect(translation.maxLineChars).toBeLessThanOrEqual(48);
  });
  it.each([
    ["김칫국부터 마시지 마!", "We drink kimchi soup every day."],
    ["발이 넓네", "She does not have wide feet."],
    ["안녕하세요", "Don't drink kimchi soup yet."],
    ["식은 죽 먹기", "I can eat cold porridge."],
  ])("fails over when source or grammar does not establish safe idiom substitution", async (source, text) => {
    const result = await mockTranslation(source, text);
    expect(result.providerUsed).toBe("local-fallback");
    expect(result.attempts[0]).toMatchObject({ outcome: "failed-over", reason: "schema_validation_failed" });
  });
});
