import { useEffect, useState, type MouseEvent } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

export interface SiteMenuReturn {
  readonly group: string | null;
  readonly query: string;
  readonly expanded: boolean;
  readonly itemId: string;
  readonly top: number;
}

const SLOT = "toonstudioMenuReturn";

/** 이 탭의 출발 이력에만 붙인다. URL이나 원고에 검색어를 남기지 않는다. */
export function rememberMenuItem(
  event: MouseEvent<HTMLAnchorElement>,
  selection: Omit<SiteMenuReturn, "top">,
) {
  const link = event.currentTarget;
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.altKey || link.target || link.origin !== window.location.origin || link.href === window.location.href) return;
  const panel = link.closest<HTMLElement>("[data-site-menu-panel]");
  if (!panel || selection.query.length > 100) return;
  try {
    const state: unknown = window.history.state;
    if (state != null && typeof state !== "object") return;
    window.history.replaceState({ ...state, [SLOT]: { ...selection, top: panel.scrollTop } }, "");
  } catch {
    // 브라우저가 이력 변경을 제한해도 링크 이동은 허용한다.
    return;
  }
}

export function takeMenuReturn(): SiteMenuReturn | null {
  const state: unknown = window.history.state;
  if (!state || typeof state !== "object" || !(SLOT in state)) return null;
  const { [SLOT]: item, ...rest } = state;
  try {
    window.history.replaceState(rest, "");
  } catch {
    return null;
  }
  if (!item || typeof item !== "object" || !("itemId" in item) || typeof item.itemId !== "string" ||
      !("group" in item) || !("expanded" in item) || !("query" in item) || !("top" in item) ||
      !(item.group === null || typeof item.group === "string") || typeof item.expanded !== "boolean" ||
      typeof item.query !== "string" || item.query.length > 100 ||
      typeof item.top !== "number" || !Number.isFinite(item.top) || item.top < 0) return null;
  return { itemId: item.itemId, group: item.group, expanded: item.expanded, query: item.query, top: item.top };
}

/** 앱 안의 뒤로 가기와 작업실에서 문서 전체를 다시 불러오는 경우를 함께 처리한다. */
export function useSiteMenuReturn(open: boolean, show: () => void, enabled = true) {
  const { key } = useLocation();
  const action = useNavigationType();
  const [selection, setSelection] = useState<SiteMenuReturn | null>(null);
  useEffect(() => {
    if (!open) setSelection(null);
  }, [open]);
  useEffect(() => {
    if (!enabled) return;
    const restore = () => {
      const item = takeMenuReturn();
      if (!item) return;
      setSelection(item);
      show();
    };
    // 처음 열리는 헤더가 경로에 맞춰 메뉴를 닫은 뒤에 복귀한다. 다시 마운트될 효과가 이력을 먼저 소비하지 않게 한다.
    let active = true;
    if (action === "POP") queueMicrotask(() => { if (active) restore(); });
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) restore();
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onShow);
    };
  }, [key, action, enabled, show]);
  return selection;
}
