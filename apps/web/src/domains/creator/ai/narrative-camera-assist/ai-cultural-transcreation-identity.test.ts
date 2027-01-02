import { describe, expect, it, vi } from "vitest";

import { buildLocalCulturalTranscreation, runCulturalTranscreationEngine } from "./ai-cultural-transcreation-engine";

const input = {
  workTitleKo: "fixture", genre: "fixture",
  items: [
    { id: "b-1", cutNumber: 1, kind: "dialogue" as const, sourceKo: "김칫국부터 마시지 마!", maxLines: 6, maxCharsPerLine: 48 },
    { id: "b-2", cutNumber: 2, kind: "dialogue" as const, sourceKo: "식은 죽 먹기!", maxLines: 6, maxCharsPerLine: 48 },
  ],
};
const first = { id: "b-1", enText: "FIRST distinct!" };
const second = { id: "b-2", enText: "SECOND distinct!" };

function mockProvider(items: unknown[]) {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items }) } }] }), { status: 200 }));
  return { fetchImpl, env: { OPENAI_API_KEY: "fixture-not-a-key" }, preferredOrder: ["openai"] as const };
}

describe("provider balloon identity", () => {
  it.each([
    { items: [second] }, { items: [first, first] }, { items: [first, { ...second, id: "unknown" }] },
    { items: [first, { enText: "Missing id" }] }, { items: [first, second, { id: "extra", enText: "Extra" }] }, { items: [] },
  ])("fails over instead of assigning malformed or incomplete response IDs", async ({ items }) => {
    const options = mockProvider(items);
    const result = await runCulturalTranscreationEngine(input, options);
    const local = buildLocalCulturalTranscreation(input);
    expect(result.providerUsed).toBe("local-fallback");
    expect(result.attempts[0]).toMatchObject({ outcome: "failed-over", reason: "schema_validation_failed" });
    expect(result.data.items.map(item => [item.id, item.translations.en.text])).toEqual(local.items.map(item => [item.id, item.translations.en.text]));
    expect(result.data.items[0].translations.en.text).not.toBe(result.data.items[1].translations.en.text);
    expect(options.fetchImpl).toHaveBeenCalledOnce();
  });

  it("accepts valid reordered responses and maps by the exact ID", async () => {
    const options = mockProvider([second, first]);
    const result = await runCulturalTranscreationEngine(input, options);
    expect(result.providerUsed).toBe("openai");
    expect(result.data.items.map(item => [item.id, item.translations.en.text])).toEqual([["b-1", "FIRST distinct!"], ["b-2", "SECOND distinct!"]]);
    expect(options.fetchImpl).toHaveBeenCalledOnce();
  });
});
