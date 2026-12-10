import { protectUserAiTransmission } from "@/shared/ai/ai-data-transfer-policy";
import { assertFreeAiConnection } from "@/shared/ai/free-ai-policy";
import { getUserAiSnapshot, subscribeUserAi } from "@/shared/ai/user-ai-store";
import { validateUserAiBaseUrl, validateUserAiPath, type UserAiConfiguration } from "@/shared/ai/user-ai-types";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import { creativeGenerationRoutes, creativeImageCapabilities, generateCreativeCandidates } from "./creative-generation";
import { CREATIVE_GENERATION_METADATA_LIMITS } from "./creative-workspace-model";
import {
  CreativeRecipeError, executableCreativeRecipeNodes, parseCreativeRecipe, preflightCreativeRecipe, runCreativeRecipe,
  type CreativeRecipe, type CreativeRecipeAsset, type CreativeRecipeExecutor, type CreativeRecipeNode, type CreativeRecipeReport,
} from "./creative-recipes";

/** 현재 검증된 입력 참조 + 1024px 정사각형 요청만 그래프에 제공한다. */
export function creativeRecipeImageRoutes(configuration?: UserAiConfiguration) {
  return creativeGenerationRoutes(configuration).filter((route) => {
    const capabilities = creativeImageCapabilities(route.imageModel);
    return capabilities.referenceLimit > 0 && capabilities.sizes.square === "1024x1024";
  });
}

/** 출력에 연결된 모든 모델의 설정을 첫 유료 요청 전에 검사한다. 본문은 생성 경로에서 다시 보호한다. */
export function preflightCreativeRecipeModels(nodes: readonly CreativeRecipeNode[], configuration: UserAiConfiguration): void {
  const routes = creativeRecipeImageRoutes(configuration);
  for (const node of nodes) {
    if (node.kind !== "ai-image") continue;
    const route = routes.find((item) => item.routeId === node.routeId);
    if (!route || !route.imageModel.trim() || route.imageModel.length > CREATIVE_GENERATION_METADATA_LIMITS.model) throw new CreativeRecipeError("ai-unavailable");
    const provider = new URL(validateUserAiBaseUrl(route.baseUrl)).hostname;
    if (provider.length > CREATIVE_GENERATION_METADATA_LIMITS.provider) throw new CreativeRecipeError("ai-unavailable");
    const path = validateUserAiPath(route.imageEditPath);
    assertFreeAiConnection(route, "image");
    protectUserAiTransmission(route, path, "POST", {}, {});
  }
}

/** 새 공급자를 만들지 않는다. 그래프 전체에서 계정·설정을 고정하고 기존 생성 요청을 한 번씩만 쓴다. */
export async function runCreativeRecipeWithGeneration(
  recipe: CreativeRecipe,
  assets: readonly CreativeRecipeAsset[],
  executor: Omit<CreativeRecipeExecutor, "generate" | "assertCurrent">,
): Promise<CreativeRecipeReport> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  executor.signal?.addEventListener("abort", abort, { once: true });
  if (executor.signal?.aborted) abort();
  const owner = captureStudioComicAuthScope();
  const snapshot = getUserAiSnapshot();
  const revision = snapshot.revision;
  const configuration = structuredClone(snapshot.configuration);
  const unwatchOwner = abortOnStudioComicAuthScopeChange(owner, controller);
  const unwatchSettings = subscribeUserAi(() => { if (getUserAiSnapshot().revision !== revision) abort(); });
  const current = () => {
    if (!studioComicAuthScopeIsCurrent(owner) || getUserAiSnapshot().revision !== revision) abort();
    controller.signal.throwIfAborted();
  };
  try {
    const frozen = parseCreativeRecipe(recipe);
    const sources = assets.map((asset) => ({ ...asset }));
    const nodes = preflightCreativeRecipe(frozen, sources, executor.retainedCharacters);
    if (controller.signal.aborted) return await runCreativeRecipe(frozen, sources, { ...executor, signal: controller.signal, assertCurrent: current });
    current();
    preflightCreativeRecipeModels(nodes, configuration);
    const routes = creativeRecipeImageRoutes(configuration);
    current();
    return await runCreativeRecipe(frozen, sources, {
      ...executor, signal: controller.signal, assertCurrent: current,
      generate: async (image, node, retain) => {
        current();
        const route = routes.find((item) => item.routeId === node.routeId);
        if (!route) throw new CreativeRecipeError("ai-unavailable");
        const provenance = { routeId: route.routeId, routeLabel: route.label, requestedModel: route.imageModel };
        const outcome = await generateCreativeCandidates({
          routeId: route.routeId, prompt: node.prompt, count: 1, aspect: "square",
          references: [{ referenceId: node.id + "-input", role: "method", dataUrl: image.dataUrl, label: image.name.slice(0, 160) }],
        }, {
          signal: controller.signal,
          // 결과는 실행기가 취소·후속 용량 검사를 하기 전에 보존한다. 계정 변경 후 노출은 UI에서 막는다.
          onCandidate: (candidate) => retain({ ...candidate, comparison: provenance }),
        });
        const candidates = outcome.candidates.map((candidate) => ({ ...candidate, comparison: provenance }));
        for (const candidate of candidates) retain(candidate);
        // 실행기가 원본을 받은 뒤 동일 scope를 재검사하고 취소 상태로 보고할 수 있게 반환한다.
        return { ...outcome, candidates };
      },
    });
  } finally {
    executor.signal?.removeEventListener("abort", abort);
    unwatchOwner(); unwatchSettings();
  }
}

/** 렌더 시에는 연결 검증만 수행한다. 이 함수는 생성·디코드·네트워크를 시작하지 않는다. */
export function validateCreativeRecipeModels(recipe: CreativeRecipe, configuration: UserAiConfiguration): void {
  preflightCreativeRecipeModels(executableCreativeRecipeNodes(parseCreativeRecipe(recipe)), configuration);
}
