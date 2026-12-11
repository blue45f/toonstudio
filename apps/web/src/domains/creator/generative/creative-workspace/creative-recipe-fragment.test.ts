import { describe, expect, it } from "vitest";
import { extractCreativeRecipeFragment, insertCreativeRecipeFragment, readCreativeRecipeFragment } from "./creative-recipe-fragment";
import { createCreativeRecipe, parseCreativeRecipeJson, type CreativeRecipe, type CreativeRecipeNode } from "./creative-recipes";

const source = { kind: "input", id: "source" } as const;
const flip = { kind: "transform", id: "flip", input: "source", operation: { kind: "flip", axis: "vertical" } } as const;
const turn = { kind: "transform", id: "part-1", input: "flip", operation: { kind: "rotate", direction: "clockwise" } } as const;
const ai = { kind: "ai-image", id: "ai", input: "flip", routeId: "route:1", prompt: "비공개 프롬프트" } as const;
const out = { kind: "output", id: "out", input: "part-1" } as const;
const sibling = { kind: "output", id: "sibling", input: "ai" } as const;
const recipe: CreativeRecipe = { version: 1, name: "중간부터 재사용", nodes: [out, turn, sibling, source, ai, flip] };
const template = (...nodes: CreativeRecipeNode[]) => JSON.stringify({ version: 1, name: "부분", nodes });

describe("부분 그래프를 기존 작업에 연결", () => {
  it("표시 순서와 무관하게 선택한 단계와 그 입력만 일반 템플릿으로 내보낸다", () => {
    const text = extractCreativeRecipeFragment(recipe, turn.id);
    expect(parseCreativeRecipeJson(text).nodes).toEqual([source, flip, turn, out]);
    expect(text).not.toContain(ai.prompt);
    expect(text).not.toContain(ai.routeId);
    expect(readCreativeRecipeFragment(extractCreativeRecipeFragment(recipe, ai.id))).toEqual([flip, ai]);
    expect(readCreativeRecipeFragment(extractCreativeRecipeFragment(recipe, flip.id))).toEqual([flip]);
  });
  it("이미 쓰는 ID를 건너뛰고 지정한 단계의 입력을 통해서만 연결한다", () => {
    const original = structuredClone(recipe);
    const text = template(out, flip, turn, source);
    const merged = insertCreativeRecipeFragment(recipe, turn.id, text);
    expect(merged.nodes).toEqual([out, { ...flip, id: "part-2", input: "flip" },
      { ...turn, id: "part-3", input: "part-2" }, { ...turn, input: "part-3" }, sibling, source, ai, flip]);
    expect(insertCreativeRecipeFragment(merged, out.id, text).nodes[0]).toEqual({ ...flip, id: "part-4", input: turn.id });
    expect(recipe).toEqual(original);
    expect(merged.name).toBe(recipe.name);
  });
  it("이름과 현재 편집 중인 지시문의 공백도 바꾸지 않는다", () => {
    const draft = { ...recipe, name: "  편집 중 ", nodes: recipe.nodes.map((node) => node.kind === "ai-image" ? { ...node, prompt: "  남길 내용 " } : node) };
    const merged = insertCreativeRecipeFragment(draft, out.id, template(source, flip, turn, out));
    expect(merged.name).toBe(draft.name);
    expect(merged.nodes.find((node) => node.id === ai.id)).toMatchObject({ prompt: "  남길 내용 " });
  });
  it.each([
    [template(source, flip, turn, out, ai, sibling), "branch"],
    [template(source, flip, turn, out, ai), "branch"],
    [template(source, { ...out, input: source.id }), "branch"],
    [template(source, flip, { ...turn, input: "part-1" }, out), "cycle"],
    [template(source, flip, flip, turn, out), "duplicate-node"],
    [template(source, turn, out), "missing-input"],
    [template(source, flip, turn, { ...out, input: "out" }), "output-as-input"],
    [template(source, { ...flip, operation: { kind: "resize", width: 4096, height: 4096 } }, turn, out), "invalid-operation"],
    [template(source, flip, { ...ai, prompt: "" }, sibling), "invalid-ai-node"],
    [template(source, flip, ai, sibling).replace('"routeId"', '"token":"secret","routeId"'), "invalid-ai-node"],
    [" ".repeat(65_537), "invalid-template"],
  ])("잘못된 부분 그래프를 거부한다 (%#)", (text, code) => {
    expect(() => insertCreativeRecipeFragment(recipe, out.id, text)).toThrow(code);
  });
  it("원본과 없는 ID, 결과로 이어지지 않는 단계를 삽입 대상으로 삼지 않는다", () => {
    const text = template(source, flip, turn, out);
    const unused = { ...recipe, nodes: [source, flip, turn, out, ai] };
    for (const target of ["source", "missing", "ai"]) expect(() => insertCreativeRecipeFragment(unused, target, text)).toThrow("target");
    for (const end of ["source", "missing", "out"]) expect(() => extractCreativeRecipeFragment(recipe, end)).toThrow("target");
  });
  it("원본을 고르기 전에도 가장 작은 이미지 한 장을 처리할 수 없는 경로는 삽입하지 않는다", () => {
    const chain = Array.from({ length: 4 }, (_, i) => ({
      id: "s" + i, kind: "transform", input: i ? "s" + (i - 1) : "source",
      operation: { kind: "resize", width: 2048, height: 2048 },
    } as const));
    const insert = (count: number) => insertCreativeRecipeFragment(createCreativeRecipe(), "output",
      template(source, ...chain.slice(0, count), { ...out, input: "s" + (count - 1) }));
    expect(insert(3).nodes).toHaveLength(5);
    expect(() => insert(4)).toThrow("budget");
  });
  it("기존 단계를 합쳐 32개까지 허용하고 33개부터 거부한다", () => {
    const chain = Array.from({ length: 30 }, (_, i) => ({ ...flip, id: "f" + i, input: i ? "f" + (i - 1) : source.id }));
    const full = insertCreativeRecipeFragment(createCreativeRecipe(), "output", template(source, ...chain, { ...out, input: "f29" }));
    expect(full.nodes).toHaveLength(32);
    expect(() => insertCreativeRecipeFragment(full, "output", template(source, flip, { ...out, input: flip.id }))).toThrow("limit");
  });
  it("이미지를 선택하지 않은 상태에서도 1장당 8회를 넘는 그래프 생성을 거절한다", () => {
    const chain = Array.from({ length: 8 }, (_, i) => ({ ...ai, id: "a" + i, input: i ? "a" + (i - 1) : source.id }));
    expect(() => insertCreativeRecipeFragment(recipe, out.id, template(source, ...chain, { ...out, input: "a7" }))).toThrow("ai-request-limit");
  });
});
