import {
  CREATIVE_RECIPE_LIMITS, CreativeRecipeError, creativeRecipeRequestCount, executableCreativeRecipeNodes,
  parseCreativeRecipe, parseCreativeRecipeJson, plannedCreativePixels, serializeCreativeRecipe, type CreativeRecipe, type CreativeRecipeNode,
} from "./creative-recipes";

type OperationStep = Extract<CreativeRecipeNode, { kind: "transform" | "ai-image" }>;

export class CreativeRecipeFragmentError extends Error {
  constructor(readonly reason: "branch" | "target" | "limit") { super(reason); this.name = "CreativeRecipeFragmentError"; }
}

/** 부분 그래프는 일반 작업 템플릿에서도 열 수 있는 원본 하나와 결과 하나의 연결이다. */
export function extractCreativeRecipeFragment(recipe: CreativeRecipe, lastStep: string): string {
  const validated = parseCreativeRecipe(recipe);
  const output = validated.nodes.find((node) => node.kind === "output");
  if (!output || !validated.nodes.some((node) => node.id === lastStep && node.kind !== "input" && node.kind !== "output")) {
    throw new CreativeRecipeFragmentError("target");
  }
  // 지정한 단계에 도달하는 경로만 추린다. 다른 분기의 지시문이나 모델 선택을 내보내지 않는다.
  const single = { ...validated, nodes: [
    ...validated.nodes.filter((node) => node.kind !== "output"), { ...output, input: lastStep },
  ] };
  return serializeCreativeRecipe({ ...single, nodes: executableCreativeRecipeNodes(single) });
}

export function readCreativeRecipeFragment(text: string): readonly OperationStep[] {
  const fragment = parseCreativeRecipeJson(text);
  const ordered = executableCreativeRecipeNodes(fragment);
  if (ordered.length < 3 || ordered.length !== fragment.nodes.length || ordered.filter((node) => node.kind === "output").length !== 1) {
    throw new CreativeRecipeFragmentError("branch");
  }
  return ordered.filter((node): node is OperationStep => node.kind === "ai-image" || node.kind === "transform");
}

/** 지정한 단계의 입력 한 곳에만 삽입한다. 새 ID는 현재 작업의 표시 순서와 관계없이 충돌하지 않는다. */
export function insertCreativeRecipeFragment(recipe: CreativeRecipe, before: string, text: string): CreativeRecipe {
  const validated = parseCreativeRecipe(recipe);
  const target = executableCreativeRecipeNodes(validated).find((node) => node.id === before);
  if (!target || target.kind === "input") throw new CreativeRecipeFragmentError("target");
  const steps = readCreativeRecipeFragment(text);
  if (validated.nodes.length + steps.length > CREATIVE_RECIPE_LIMITS.nodes) throw new CreativeRecipeFragmentError("limit");
  const used = new Set(validated.nodes.map((node) => node.id));
  let sequence = 0;
  let input = target.input;
  const added = steps.map((step) => {
    let id: string;
    do { sequence += 1; id = "part-" + sequence; } while (used.has(id));
    const copy = { ...step, id, input };
    input = id;
    return copy;
  });
  const nodes = recipe.nodes.flatMap((node) => node.id === before ? [...added, { ...node, input }] : [node]);
  const merged = { ...recipe, nodes };
  // 원본을 고르기 전에도 한 장조차 실행할 수 없는 작업과 다시 내보낼 수 없는 작업은 거부한다.
  if (creativeRecipeRequestCount(merged, 1) > CREATIVE_RECIPE_LIMITS.aiRequests) throw new CreativeRecipeError("ai-request-limit");
  const minimumPixels = 1 + plannedCreativePixels(executableCreativeRecipeNodes(merged), 1, 1);
  if (minimumPixels > CREATIVE_RECIPE_LIMITS.retainedPixels) throw new CreativeRecipeError("budget");
  serializeCreativeRecipe(merged);
  return merged;
}
