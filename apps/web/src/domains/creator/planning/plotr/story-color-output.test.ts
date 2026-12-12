import { describe, expect, it } from "vitest";
import { assertStoryColorResultSource, validateStoryColorInput } from "./story-color-model";
import { storyColorResultSchema, storyColorSnapshotSchema } from "./story-color-worker-protocol";
import { hasStoryColorLayerContract, normalizeStoryColorLayerViews, storyColorAiOutput, storyColorAiReferenceCount, storyColorLayerViews, storyColorResultBytes, storyColorRenderedLayers } from "./story-color-output";
import { colorTestInput, colorTestPng, colorTestResult, colorTestSnapshot } from "./story-color-test-fixtures";

describe("AI 채색 출력·편집층의 공통 계약", () => {
  it("무마킹 AI는 실제 글 지시가 필요하고 로컬은 여전히 마킹을 요구한다", async () => {
    const input = await colorTestInput("ai"), text = { ...input, marks: [], settings: { ...input.settings, instruction: "하늘색 셔츠와 갈색 머리" } };
    expect(() => validateStoryColorInput(text)).not.toThrow();
    expect(storyColorSnapshotSchema.safeParse(colorTestSnapshot(text)).success).toBe(true);
    expect(() => validateStoryColorInput({ ...text, settings: { ...text.settings, instruction: "  " } })).toThrow(/instruction/u);
    expect(() => validateStoryColorInput({ ...text, settings: { ...text.settings, mode: "local" } })).toThrow();
    expect(storyColorSnapshotSchema.safeParse(colorTestSnapshot({ ...text, settings: { ...text.settings, mode: "local" } })).success).toBe(false);
    expect(storyColorAiReferenceCount(text)).toBe(2);
    expect(storyColorAiReferenceCount(input)).toBe(3);
    expect(storyColorAiReferenceCount({ ...text, firstAiJobId: "first" })).toBe(3);
    expect(storyColorAiReferenceCount({ ...input, firstAiJobId: "first" })).toBe(4);
  });
  it.each([
    ["composite", ["disclosure", "lineart", "ai-color"]],
    ["base", ["disclosure", "lineart", "base"]],
    ["base-shadow", ["disclosure", "lineart", "shadow", "base"]],
    ["base-shadow-highlight", ["disclosure", "lineart", "highlight", "shadow", "base"]],
  ] as const)("%s는 실제 역할·혼합·클리핑·처리 영수증을 함께 검증한다", async (aiOutput, roles) => {
    const input = await colorTestInput("ai"), snapshot = colorTestSnapshot({ ...input, settings: { ...input.settings, aiOutput } }), result = colorTestResult(snapshot);
    expect(storyColorResultSchema.safeParse(result).success).toBe(true);
    expect(result.layers.map(layer => layer.role)).toEqual(roles);
    expect(() => assertStoryColorResultSource(result, snapshot, snapshot.source.sha256)).not.toThrow();
    expect(hasStoryColorLayerContract({ ...result, layers: [...result.layers].reverse() })).toBe(false);
    expect(hasStoryColorLayerContract({ ...result, layers: result.layers.map(layer => layer.role === "lineart" ? { ...layer, locked: false } : layer) })).toBe(false);
    const depth = result.depth;
    if (depth) {
      expect(storyColorResultSchema.safeParse({ ...result, depth: undefined }).success).toBe(false);
      expect(() => assertStoryColorResultSource({ ...result, depth: { ...depth, artifactSha256: "f".repeat(64) } }, snapshot, snapshot.source.sha256)).toThrow(/receiptMismatch/u);
    }
  });
  it("필드 없는 과거 완료 AI는 composite로만 읽으며 분리 기본색으로 바꾸지 않는다", async () => {
    const input = await colorTestInput("ai"), { aiOutput: _omitted, ...legacy } = input.settings;
    const snapshot = colorTestSnapshot({ ...input, settings: legacy }), result = colorTestResult(snapshot);
    expect(storyColorAiOutput(snapshot.settings)).toBe("composite"); expect(result.aiOutput).toBeUndefined();
    expect(storyColorResultSchema.safeParse(result).success).toBe(true);
    expect(storyColorResultSchema.safeParse({ ...result, aiOutput: "base" }).success).toBe(false);
  });
  it("표시 조절은 원래 PNG를 그대로 두고 PSD의 8비트 opacity와 같은 값을 사용한다", async () => {
    const input = await colorTestInput("ai"), snapshot = colorTestSnapshot({ ...input, settings: { ...input.settings, aiOutput: "base-shadow-highlight" } }), original = colorTestResult(snapshot);
    const layers = normalizeStoryColorLayerViews(storyColorLayerViews(original).map(layer => ({ ...layer, opacity: .5, visible: layer.role !== "highlight" })));
    const composite = colorTestPng(), changed = { ...original, view: { layers, composite } };
    const result = { ...changed, bytes: storyColorResultBytes(changed) };
    expect(storyColorResultSchema.safeParse(result).success).toBe(true);
    expect(result.composite).toBe(original.composite); expect(result.layers).toBe(original.layers);
    expect(layers.every(layer => layer.opacity === 128 / 255)).toBe(true);
    expect(storyColorRenderedLayers(result).find(layer => layer.role === "highlight")?.visible).toBe(false);
    expect(storyColorRenderedLayers(result).find(layer => layer.role === "lineart")).toMatchObject({ visible: true, opacity: 1, locked: true });
    expect(storyColorResultSchema.safeParse({ ...result, view: { layers: [...layers].reverse(), composite } }).success).toBe(false);
    expect(storyColorResultSchema.safeParse({ ...result, bytes: original.bytes }).success).toBe(false);
  });
});
