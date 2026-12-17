import { useEffect, useEffectEvent, useState } from "react";

import { subscribeStudioCommandSearchFromAppShell } from "@/shared/lib/studio-command-search-bridge";

import {
  hasDeferredStudioCommandSearchAction,
  hasStudioCommandSearchHost,
  subscribeStudioCommandSearchDeferredActions,
  subscribeStudioCommandSearchRequests,
  type StudioCommandSearchRequest,
} from "../studio-help-center-channel";

/**
 * 모바일 인스펙터 시트의 검색 호스트가 지연 로드되는 동안 명시적 요청 하나를 맡아 둔다.
 * 이미 붙은 검색 호스트(태블릿 간단 화면의 대기 호스트 등)가 있으면 그 호스트가 같은 요청을 직접 열므로
 * 맡지 않는다 — 맡으면 시트 쪽 검색창이 하나 더 뜬다. 대기 호스트가 맡긴 인스펙터·팔레트 이동은
 * 시트를 열어, 시트 안 인스펙터 호스트가 마운트되며 꺼내 가게 한다.
 */
export function useStudioDeferredCommandSearch(
  isMobile: boolean,
  inspectorOpen: boolean,
  openInspector: () => void,
) {
  const [request, setRequest] = useState<StudioCommandSearchRequest | null>(null);
  const [hostReady, setHostReady] = useState(false);

  useEffect(() => {
    // Opening the sheet can still suspend; transfer requests only once its host subscribes.
    if (!isMobile || hostReady) return;
    const open = (next: StudioCommandSearchRequest) => {
      // 붙어 있는 호스트가 이 요청을 직접 연다. 앞서 맡아 둔 요청은 이 요청에 밀려 낡았으니 버린다.
      if (hasStudioCommandSearchHost()) {
        setRequest(null);
        return;
      }
      setRequest(next);
      openInspector();
    };
    const unsubscribe = subscribeStudioCommandSearchRequests(open);
    // ⌘K / Ctrl+K(앱 셸 브리지)도 같은 시트로 받아 사이트 전역 검색으로 새지 않게 한다.
    const unsubscribeAppShell = subscribeStudioCommandSearchFromAppShell(open);
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      // 붙어 있는 호스트가 F1 을 직접 받으므로 기본 동작을 막기 전에 물러난다.
      if (event.key !== "F1" || event.defaultPrevented || hasStudioCommandSearchHost()) return;
      if (target instanceof HTMLElement && (
        target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      )) return;
      event.preventDefault();
      open({ scope: "all" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      unsubscribe();
      unsubscribeAppShell();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobile, hostReady, openInspector]);

  // 대기 호스트가 맡긴 이동은 시트를 열어야 이어 받을 호스트가 생긴다. 렌더마다 새로 만들어지는
  // openInspector 로 다시 구독하면 사용자가 닫은 시트를 남은 맡김이 다시 열 수 있어 이벤트 함수로 고정한다.
  const openInspectorForHandOff = useEffectEvent(() => openInspector());
  useEffect(() => {
    if (!isMobile || hostReady) return;
    if (hasDeferredStudioCommandSearchAction()) openInspectorForHandOff();
    return subscribeStudioCommandSearchDeferredActions(openInspectorForHandOff);
  }, [isMobile, hostReady]);

  useEffect(() => {
    // Closing the sheet during its lazy load cancels the intent; reopening must not replay it.
    if (!isMobile || !inspectorOpen) setRequest(null);
  }, [isMobile, inspectorOpen]);

  return { request, handled: () => setRequest(null), onHostReadyChange: setHostReady };
}
