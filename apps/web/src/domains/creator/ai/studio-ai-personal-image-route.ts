/**
 * 개인 키로 이미지를 그리거나 고칠 경로가 있는지 판정한다.
 *
 * 스튜디오의 개인 키 설정(userAiLegacySettings)은 이미지 연결이 없으면 텍스트 연결로 대신 채워지므로, baseUrl과
 * 키만 보는 isStudioAiConfigured는 텍스트 키만 있어도 참이다. 그러면 개인 키 이미지 요청은 쓸 경로가 없어 실패하고,
 * 서버 무료 이미지 경로도 열리지 않는다. 그래서 개인 키 이미지 요청이 실제로 쓰는 경로(통합 AI 설정의 이미지 경로
 * 가운데 이미지 모델이 있는 연결)와 같은 기준으로 판정한다.
 */
import { userAiAutomaticExternalConnectionsForCapability } from "@/shared/ai/user-ai-store";
import type { UserAiConfiguration } from "@/shared/ai/user-ai-types";

export function hasStudioPersonalImageRoute(configuration?: UserAiConfiguration): boolean {
  const routes = configuration
    ? userAiAutomaticExternalConnectionsForCapability("image", configuration)
    : userAiAutomaticExternalConnectionsForCapability("image");
  return routes.some((route) => route.imageModel.trim().length > 0);
}
