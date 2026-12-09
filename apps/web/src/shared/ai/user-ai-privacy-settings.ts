import { isOpenRouterConnection } from "./ai-data-transfer-policy";
import { userAiConnectionApiKeys, type UserAiConfiguration } from "./user-ai-types";

export interface UserAiConfigurationUpdateOptions {
  /** 개인정보 설정 화면에서 이번 저장 중 직접 재확인한 키만 전달한다. */
  readonly confirmedOpenRouterKeys?: readonly { readonly connectionId: string; readonly apiKeyId: string }[];
}

/** 키 회전·주소 변경·허용 목록 수정으로 예전 확인 기록을 재사용하지 못하게 한다. */
export function revokeChangedOpenRouterPrivacy(
  previous: UserAiConfiguration,
  next: UserAiConfiguration,
  options: UserAiConfigurationUpdateOptions,
): UserAiConfiguration {
  const explicit = new Set(options.confirmedOpenRouterKeys?.map((key) => `${key.connectionId}|${key.apiKeyId}`));
  return {
    ...next,
    connections: next.connections.map((connection) => {
      if (!isOpenRouterConnection(connection.baseUrl)) return connection;
      const before = previous.connections.find((item) => item.id === connection.id);
      const apiKeys = connection.apiKeys?.map((key) => {
        if (!key.openRouterPrivacy || explicit.has(`${connection.id}|${key.id}`)) return key;
        const previousKey = before?.apiKeys?.find((item) => item.id === key.id);
        const changed = !before || before.baseUrl !== connection.baseUrl || previousKey?.apiKey !== key.apiKey
          || JSON.stringify(previousKey?.openRouterPrivacy) !== JSON.stringify(key.openRouterPrivacy);
        return changed ? { ...key, openRouterPrivacy: undefined } : key;
      });
      const firstKey = userAiConnectionApiKeys({ ...connection, apiKeys })[0];
      return { ...connection, apiKeys, openRouterPrivacy: firstKey?.openRouterPrivacy };
    }),
  };
}
