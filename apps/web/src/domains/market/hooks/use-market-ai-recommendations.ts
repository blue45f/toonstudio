import { useCallback, useEffect, useRef, useState } from "react";

import type {
  CreatorMarketplaceAiRecommendationRequest,
  CreatorMarketplaceAiRecommendationResponse,
} from "@toonstudio/contracts/creator-marketplace-ai-recommendation";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";

import { requestMarketAiRecommendations } from "../remotes/market-ai-recommendation-client";

interface RecommendationState {
  readonly scope: string;
  readonly status: "loading" | "success" | "error" | "cancelled";
  readonly result?: CreatorMarketplaceAiRecommendationResponse;
}

export function useMarketAiRecommendations(
  input: CreatorMarketplaceAiRecommendationRequest | null,
  sessionRevision: number,
) {
  const scope = JSON.stringify({ input, sessionRevision });
  const [snapshot, setSnapshot] = useState<RecommendationState | null>(null);
  const active = useRef<AbortController | null>(null);
  const state = snapshot?.scope === scope ? snapshot : null;
  // 동의를 철회한 뒤 같은 조건으로 다시 동의해도 취소된 요청이나 결과를 표시하지 않는다.
  if (snapshot !== null && snapshot.scope !== scope) setSnapshot(null);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, [scope]);

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setSnapshot({ scope, status: "cancelled" });
  }, [scope]);

  const request = useCallback(async () => {
    if (!input || active.current || !getAuthUserId() || getAuthSessionRevision() !== sessionRevision) return;
    const controller = new AbortController();
    active.current = controller;
    setSnapshot({ scope, status: "loading" });
    try {
      const result = await requestMarketAiRecommendations(input, crypto.randomUUID(), controller.signal);
      if (active.current === controller && !controller.signal.aborted
        && getAuthSessionRevision() === sessionRevision) {
        setSnapshot({ scope, status: "success", result });
      }
    } catch {
      if (active.current === controller && !controller.signal.aborted
        && getAuthSessionRevision() === sessionRevision) {
        setSnapshot({ scope, status: "error" });
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [input, scope, sessionRevision]);

  return { state, request, cancel };
}
