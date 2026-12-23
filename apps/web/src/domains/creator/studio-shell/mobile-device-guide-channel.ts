import { parseStudioWorkspaceRoute } from "../project/workspace-route";

import { STUDIO_TOUCH_NARROW_QUERY, STUDIO_TOUCH_TABLET_QUERY } from "./studio-touch-viewport-queries";

const OPEN_MOBILE_DEVICE_GUIDE = "studio:open-mobile-device-guide";

/** 현재 표면의 안내를 열며 복귀할 실제 더보기 트리거를 전달한다. 저장 상태는 소유하지 않는다. */
export function requestStudioMobileDeviceGuide(surfaceId: string, trigger: HTMLElement): void {
  trigger.dispatchEvent(new CustomEvent(OPEN_MOBILE_DEVICE_GUIDE, { bubbles: true, detail: { surfaceId, trigger } }));
}

export function subscribeStudioMobileDeviceGuide(surfaceId: string, open: (trigger: HTMLElement) => void): () => void {
  const listener = (event: Event) => {
    const detail: unknown = (event as CustomEvent<unknown>).detail;
    if (!detail || typeof detail !== "object" || !("surfaceId" in detail) || !("trigger" in detail)) return;
    if (detail.surfaceId !== surfaceId || !(detail.trigger instanceof HTMLElement) || !detail.trigger.isConnected || event.target !== detail.trigger) return;
    event.stopPropagation();
    open(detail.trigger);
  };
  document.addEventListener(OPEN_MOBILE_DEVICE_GUIDE, listener);
  return () => document.removeEventListener(OPEN_MOBILE_DEVICE_GUIDE, listener);
}

/** 기기 안내는 폰·태블릿(편집기 라우트가 안내를 그리는 폭)에서만 열린다. */
export function isStudioMobileDeviceGuideViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(STUDIO_TOUCH_NARROW_QUERY).matches || window.matchMedia(STUDIO_TOUCH_TABLET_QUERY).matches;
}

/** 메뉴·F1에서 지금 편집기 표면의 기기 안내를 연다. 초점이 있던 단추를 복귀 대상으로 넘긴다. */
export function openStudioMobileDeviceGuideFromCommand(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const route = parseStudioWorkspaceRoute(window.location);
  if (!route.valid) return;
  // 메뉴 항목은 메뉴가 닫히면 사라지고 접힌 안내는 태블릿에서 숨는다. 그래서 메뉴를 연 ⋯ 단추를 복귀 대상으로 넘긴다.
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
  const fromMenu = active === document.body || active.closest('[role="menu"], [role="menuitem"], [data-studio-clarity-menu-popover]') !== null;
  const menuTrigger = fromMenu ? document.querySelector<HTMLElement>('button[data-studio-clarity-menu-trigger="true"]') : null;
  const trigger = menuTrigger ?? active;
  requestStudioMobileDeviceGuide(`studio-editor-${route.surface}`, trigger);
}
