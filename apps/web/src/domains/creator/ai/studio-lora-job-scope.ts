import { getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";

import { loadStudioFalApiKey, STUDIO_FAL_KEY_CHANGED_EVENT } from "./studio-lora-fal";

/** 키 원문은 영속 레코드에 넣지 않는다. 계정/키 변경 시 이전 작업을 자동 조회하지 않는다. */
export function studioLoraAccountScope(apiKey: string, userId: string | null = getAuthUserId() ?? null): string | null {
  const key = apiKey.trim();
  if (!key) return null;
  return `fal:${sha256HexPortable(new TextEncoder().encode(JSON.stringify([userId ?? "local", key])))}`;
}

export function currentStudioLoraAccountScope(): string | null {
  return studioLoraAccountScope(loadStudioFalApiKey());
}

export function subscribeStudioLoraConnection(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined") {
    window.addEventListener(STUDIO_FAL_KEY_CHANGED_EVENT, listener);
    window.addEventListener("storage", listener);
    window.addEventListener("focus", listener);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener(STUDIO_FAL_KEY_CHANGED_EVENT, listener);
      window.removeEventListener("storage", listener);
      window.removeEventListener("focus", listener);
    }
  };
}
