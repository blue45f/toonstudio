import { useApiResource } from "@/platform/use-api-resource";
import { useCommunityRefreshRevision, useCommunityVisibilityKey } from "./use-community-visibility";

export { fetchApiResource } from "@/platform/use-api-resource";

/** 계정·차단 변경 전 결과를 감추고 현재 계정으로 다시 조회한다. 식별값은 URL에 보내지 않는다. */
export function useCommunityResource<T>(url: string | null, errorMessage: string) {
  const identity = useCommunityVisibilityKey();
  const refreshRevision = useCommunityRefreshRevision();
  return useApiResource<T>(url, errorMessage, identity, refreshRevision);
}
