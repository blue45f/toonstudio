import { useEffect } from "react";

import {
  GLOBAL_NOTICE_PRIORITY,
  syncExternalGlobalNotices,
} from "./global-notice-budget";

const NON_BANNER_SERVICE_PLACEMENTS = new Set(["header", "modal-slot", "editor-summary"]);

function collectExternalGlobalNotices(): Array<{ readonly id: string; readonly priority: number }> {
  if (typeof document === "undefined") return [];
  const active: Array<{ readonly id: string; readonly priority: number }> = [];
  if (document.querySelector('.pwa-pulse[data-state="offline"]') !== null) {
    active.push({ id: "external:pwa-offline", priority: GLOBAL_NOTICE_PRIORITY.pwaOffline });
  }
  if (document.querySelector('.pwa-pulse[data-state="sync-error"]') !== null) {
    active.push({ id: "external:pwa-sync-error", priority: GLOBAL_NOTICE_PRIORITY.connectionError });
  }
  for (const node of document.querySelectorAll<HTMLElement>("[data-service-degraded-banner]")) {
    const placement = node.dataset.serviceStatusPlacement ?? "";
    if (NON_BANNER_SERVICE_PLACEMENTS.has(placement)) continue;
    const state = node.dataset.serviceDegradedBanner;
    if (state === "degraded") {
      active.push({ id: "external:service-degraded", priority: GLOBAL_NOTICE_PRIORITY.connectionError });
    } else if (state === "warming") {
      active.push({ id: "external:service-warming", priority: GLOBAL_NOTICE_PRIORITY.importantTask });
    }
  }
  if (document.querySelector('.pwa-pulse[data-state="syncing"]') !== null) {
    active.push({ id: "external:pwa-syncing", priority: GLOBAL_NOTICE_PRIORITY.importantTask });
  }
  if (
    document.querySelector("[data-studio-status-error-dismiss]") !== null
    || document.querySelector('aside.fixed:not(.workspace-activity) a[href="/studio/import"]') !== null
  ) {
    active.push({ id: "external:important-task", priority: GLOBAL_NOTICE_PRIORITY.importantTask });
  }
  return active;
}

/** 셸 외부 모듈(서비스 상태·오프라인 펄스·오류 알림·고정 파일 열기 안내)의 표시 상태를 단일 안내 상한에 동기화한다. */
export function GlobalNoticeBudgetBridge() {
  useEffect(() => {
    if (typeof document === "undefined" || !document.body) return undefined;
    const sync = () => syncExternalGlobalNotices(collectExternalGlobalNotices());
    sync();
    if (typeof MutationObserver === "undefined") {
      return () => syncExternalGlobalNotices([]);
    }
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "class",
        "data-state",
        "data-service-degraded-banner",
        "data-service-status-placement",
        "data-studio-status-error-dismiss",
      ],
    });
    return () => {
      observer.disconnect();
      syncExternalGlobalNotices([]);
    };
  }, []);
  return null;
}

export default GlobalNoticeBudgetBridge;
