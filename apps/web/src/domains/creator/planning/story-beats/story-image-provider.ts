import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { studioPersonalImageRoutes } from "../../ai/studio-ai-personal-image-route";
import type { StudioAiSettings } from "../../ai/studio-ai-settings";
import type { StudioServerFreeImageReference } from "../../workspace/server-ai-client";
import { assertStoryImageNotAborted, decodeStoryImage } from "./story-image-raster";
import { storyImageFingerprint, type StoryImageGenerator, type StoryImageRequest } from "./story-image-generation";
import { storyImageText as t } from "./story-image-copy";
import type { StoryCutImage } from "./story-beat-types";

export function storyImageConfigurationKey(): string {
  return storyImageFingerprint({ account: getAuthUserId(), configuration: getUserAiSnapshot().configuration });
}

function configuredSettings(): StudioAiSettings | null {
  const route = studioPersonalImageRoutes()[0];
  if (!route) return null;
  // 선택된 경로를 이 요청 동안 고정한다. 요청 중 설정 변경으로 다른 계정에 이어 보내지 않는다.
  return { baseUrl: route.baseUrl, apiKey: route.apiKey, imageModel: route.imageModel, textModel: route.textModel,
    imageGenerationPath: route.imageGenerationPath, imageEditPath: route.imageEditPath, chatCompletionsPath: route.chatCompletionsPath };
}

export function createStoryImageGenerator(): StoryImageGenerator {
  return { configurationKey: storyImageConfigurationKey, generate: generateStoryImage };
}

/** 실제 클라이언트와 서버 경로만 호출한다. 참조 오류를 무참조 생성으로 바꾸지 않는다. */
export async function generateStoryImage(request: StoryImageRequest, signal: AbortSignal): Promise<StoryCutImage> {
  const configurationKey = storyImageConfigurationKey();
  const settings = configuredSettings();
  const ensureCurrent = () => {
    assertStoryImageNotAborted(signal);
    if (configurationKey !== storyImageConfigurationKey()) throw new Error(t("AI 계정·모델 설정이 바뀌어 결과를 적용하지 않았어요.", "AI account or model settings changed. The result was not applied."));
  };
  ensureCurrent();
  const { prepareStudioAiRoleReferences } = await import("../../ai/studio-ai-reference-images");
  if (request.references.length) {
    const prepared = prepareStudioAiRoleReferences(request.references);
    if (!prepared.ok) throw new Error(prepared.error);
    // 기존 전송기의 정규화가 참조를 제거하는 경우에도 요청을 보내기 전에 중단한다.
    if (prepared.data.length !== request.references.length) throw new Error(t("참조 이미지가 중복되거나 서로 충돌해요. 역할별 참조를 확인해 주세요.", "References are duplicated or conflicting. Check their roles."));
  }
  if (!request.prompt.trim() || request.prompt.length > 24_000) throw new Error(t("이미지 지시문이 비었거나 너무 길어요.", "The image prompt is empty or too long."));
  for (const reference of request.references) { await decodeStoryImage(reference.dataUrl, signal); ensureCurrent(); }
  let dataUrl: string; let model: string; let provider: string; let prompt = request.prompt;
  if (settings) {
    const maxReferences = /dall-e-2/iu.test(settings.imageModel) ? 1 : 16;
    if (request.references.length > maxReferences || (request.references.length && /dall-e-3/iu.test(settings.imageModel))) {
      throw new Error(t(`현재 모델은 이 참조 ${request.references.length}장을 함께 받을 수 없어요. 이미지 모델이나 참조 수를 바꿔 주세요.`, `The current model cannot accept these ${request.references.length} references. Change the image model or reference count.`));
    }
    const client = await import("../../ai/studio-ai-client"); ensureCurrent();
    if (request.references.length) {
      const result = await client.generateImageWithRoleReferences(settings, request.references, prompt, { signal });
      if (!result.ok) throw new Error(result.error);
      dataUrl = result.data.dataUrl; model = settings.imageModel;
    } else {
      const result = await client.generateBackgroundImage(settings, prompt, { signal });
      if (!result.ok) throw new Error(result.error);
      dataUrl = result.data.dataUrl; model = result.data.model;
    }
    provider = new URL(settings.baseUrl).hostname;
  } else {
    const server = await import("../../workspace/server-ai-client");
    const status = await server.getStudioServerAiStatusQuiet(signal); ensureCurrent();
    if (!status.images?.configured) throw new Error(t("사용 가능한 이미지 AI가 없어요. 통합 AI 설정에서 이미지 모델을 연결해 주세요.", "No image AI is available. Connect an image model in unified AI settings."));
    if (!getAuthUserId()) throw new Error(t("ToonStudio 이미지 AI를 사용하려면 로그인해 주세요.", "Sign in to use ToonStudio image AI."));
    const quota = server.readStudioServerFreeImageQuota();
    if (quota?.userRemaining === 0) throw new Error(t("오늘 사용할 수 있는 이미지 생성량을 모두 사용했어요.", "Your image generation allowance for today is exhausted."));
    const references: StudioServerFreeImageReference[] = [];
    if (request.references.length) {
      const capability = status.images.references;
      if (!capability?.configured || request.references.length > Math.min(4, capability.maxReferences)) {
        throw new Error(t(`현재 서버 모델의 참조 한도는 ${capability?.configured ? Math.min(4, capability.maxReferences) : 0}장이에요. 참조를 줄이거나 다른 이미지 모델을 선택해 주세요.`, `The server model accepts at most ${capability?.configured ? Math.min(4, capability.maxReferences) : 0} references. Reduce references or choose another image model.`));
      }
      const { prepareStudioFreeImageReference } = await import("../../ai/studio-ai-free-image-reference");
      for (const reference of request.references) {
        const prepared = await prepareStudioFreeImageReference(reference.dataUrl, capability.maxEdge); ensureCurrent();
        if (!prepared) throw new Error(t("참조 이미지 준비에 실패했어요. 참조 없이 다시 생성하지 않았어요.", "A reference could not be prepared. No generation without references was submitted."));
        references.push(prepared);
      }
      const legend = request.references.map((reference, index) => `Image ${index}: ${reference.role}; ${reference.label ?? ""}; ${reference.guidance ?? ""}`).join("\n");
      prompt = `${legend}\nUse character references only for identity; location for spatial identity; props for object identity; method for composition and requested source content; style for rendering only.\n${prompt}`;
    }
    if (prompt.length > server.STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH) throw new Error(t("현재 서버 모델에 보낼 지시문이 너무 길어요. 소재 설명이나 컷 지시를 줄여 주세요.", "The prompt exceeds the server model limit. Shorten asset descriptions or panel instructions."));
    ensureCurrent();
    const result = await server.generateStudioServerFreeImage({ prompt, ...(references.length ? { references } : {}) }, signal);
    if (!result.ok) throw new Error(result.error);
    dataUrl = result.data.dataUrl; model = result.data.model; provider = result.data.provider;
  }
  ensureCurrent();
  const dimensions = await decodeStoryImage(dataUrl, signal); ensureCurrent();
  return { dataUrl, ...dimensions, model, provider, prompt, inputFingerprint: request.inputFingerprint, createdAtIso: new Date().toISOString() };
}
