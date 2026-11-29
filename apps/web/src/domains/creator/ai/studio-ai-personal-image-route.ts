/**
 * 개인 키 이미지 경로 판정. isStudioAiConfigured는 텍스트 키나 동의하지 않은 유료 키만 있어도 참이라,
 * 개인 키 이미지 요청이 실제로 쓰는 경로(무료 키·동의한 유료 키 중 주소·키·이미지 모델이 있는 것)로 본다.
 */
import { useUserAi, userAiAutomaticExternalConnectionsForCapability } from "@/shared/ai/user-ai-store";
import type { UserAiConfiguration, UserAiResolvedConnection } from "@/shared/ai/user-ai-types";

/** 자동으로 써도 되는 개인 이미지 경로(쓰는 순서). */
export function studioPersonalImageRoutes(configuration?: UserAiConfiguration): UserAiResolvedConnection[] {
  const routes = configuration
    ? userAiAutomaticExternalConnectionsForCapability("image", configuration)
    : userAiAutomaticExternalConnectionsForCapability("image");
  return routes.filter((route) =>
    route.baseUrl.trim().length > 0 && route.apiKey.trim().length > 0 && route.imageModel.trim().length > 0);
}

export function hasStudioPersonalImageRoute(configuration?: UserAiConfiguration): boolean {
  return studioPersonalImageRoutes(configuration).length > 0;
}

/** 렌더용 반응형 판정(인자 없는 호출은 React Compiler가 한 번만 계산해 낡는다). */
export function useStudioPersonalImageRoute(): boolean {
  return hasStudioPersonalImageRoute(useUserAi().configuration);
}
