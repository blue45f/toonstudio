import { createPromoCloudVoiceCache, type PromoCloudVoiceOriginal } from "./promo-cloud-voice-cache";

export interface PromoCloudVoiceRecoverySnapshot {
  readonly originals: readonly PromoCloudVoiceOriginal[];
  readonly running: boolean;
}

/** 탭 메모리에만 보관한다. 프로젝트 교체나 페이지 재마운트로 받은 원본을 버리지 않는다. */
export function createPromoCloudVoiceRecoverySession() {
  const cache = createPromoCloudVoiceCache();
  const listeners = new Set<() => void>();
  let active: AbortController | null = null;
  let snapshot: PromoCloudVoiceRecoverySnapshot = { originals: [], running: false };
  let guardedWindow: Window | null = null;
  const guardUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = "";
  };
  const syncUnloadGuard = () => {
    // 원본은 화면보다 오래 남으므로 다른 화면으로 이동해도 탭 종료 안내를 유지한다.
    if (cache.size > 0 && !guardedWindow && typeof window !== "undefined") {
      guardedWindow = window;
      guardedWindow.addEventListener("beforeunload", guardUnload);
    } else if (cache.size === 0 && guardedWindow) {
      guardedWindow.removeEventListener("beforeunload", guardUnload);
      guardedWindow = null;
    }
  };
  const refresh = () => {
    syncUnloadGuard();
    snapshot = { originals: [...cache.values()], running: active !== null };
    for (const listener of listeners) listener();
  };
  return {
    cache,
    refresh,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    begin(controller: AbortController) {
      if (active) return false;
      active = controller;
      refresh();
      return true;
    },
    finish(controller: AbortController) {
      if (active !== controller) return;
      active = null;
      refresh();
    },
    clear() {
      if (active) return false;
      cache.clear();
      refresh();
      return true;
    },
  };
}

export type PromoCloudVoiceRecoverySession = ReturnType<typeof createPromoCloudVoiceRecoverySession>;
export const promoCloudVoiceRecoverySession = createPromoCloudVoiceRecoverySession();
