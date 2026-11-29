/**
 * 개인 키로 이미지를 그리거나 고칠 경로가 있는지 판정한다.
 *
 * 스튜디오의 개인 키 설정(userAiLegacySettings)은 이미지 연결이 없으면 텍스트 연결로 대신 채워지고, 자동 사용에
 * 동의하지 않은 유료 키도 그대로 돌려준다. 그래서 baseUrl과 키만 보는 isStudioAiConfigured는 텍스트 키만 있거나
 * 동의하지 않은 유료 이미지 키만 있어도 참이다. 그러면 개인 키 이미지 요청은 쓸 경로가 없어 실패하거나(통합 전송은
 * 동의하지 않은 키를 거절한다) 동의하지 않은 키로 과금되고, 서버 무료 이미지 경로도 열리지 않는다. 그래서 개인 키
 * 이미지 요청이 실제로 쓰는 경로(자동으로 써도 되는 이미지 연결 — 무료 키 또는 동의한 유료 키 — 가운데 주소·키·
 * 이미지 모델이 있는 것)와 같은 기준으로 판정한다.
 */
import { useUserAi, userAiAutomaticExternalConnectionsForCapability } from "@/shared/ai/user-ai-store";
import type { UserAiConfiguration, UserAiResolvedConnection } from "@/shared/ai/user-ai-types";

/** 자동으로 써도 되는 개인 이미지 경로(주소·키·이미지 모델이 있는 것)를 쓰는 순서대로. */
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

/**
 * 컴포넌트에서 쓰는 반응형 판정. 보관함 잠금·설정 변경(다른 탭 포함)을 따라 다시 계산된다. 렌더 중에 인자 없이
 * hasStudioPersonalImageRoute()를 부르면 React Compiler가 그 값을 한 번만 계산해 두어 설정이 바뀌어도 낡은 값을 쓴다.
 */
export function useStudioPersonalImageRoute(): boolean {
  return hasStudioPersonalImageRoute(useUserAi().configuration);
}
