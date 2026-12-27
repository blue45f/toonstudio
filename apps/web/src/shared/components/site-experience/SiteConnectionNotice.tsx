import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { WifiOff, X } from "lucide-react";
import { useEffect, useState } from "react";

import {
  clearGlobalNoticeDismissal,
  GLOBAL_NOTICE_PRIORITY,
  useGlobalNoticeBudget,
} from "./global-notice-budget";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SiteConnectionNotice", ko, en);

const PWA_OFFLINE_PULSE_SELECTOR = '.pwa-pulse[data-state="offline"]';
const OFFLINE_NOTICE_ID = "site-connection-offline";

function hasActivePwaOfflinePulse(): boolean {
  return typeof document !== "undefined" && document.querySelector(PWA_OFFLINE_PULSE_SELECTOR) !== null;
}

/** Browser connectivity is not a server-health claim; never reload an unsaved form. */
export function SiteConnectionNotice() {
  useBilingualI18nRevision();
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  const [handledByPulse, setHandledByPulse] = useState(() => hasActivePwaOfflinePulse());
  const budget = useGlobalNoticeBudget({
    id: OFFLINE_NOTICE_ID,
    priority: GLOBAL_NOTICE_PRIORITY.offline,
    active: offline && !handledByPulse,
    storageKey: OFFLINE_NOTICE_ID,
    storageScope: "session",
  });

  useEffect(() => {
    const sync = () => {
      const nextOffline = !navigator.onLine;
      setOffline(nextOffline);
      setHandledByPulse(hasActivePwaOfflinePulse());
      if (!nextOffline) {
        clearGlobalNoticeDismissal(OFFLINE_NOTICE_ID, { scope: "session" });
      }
    };
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  useEffect(() => {
    if (!offline || typeof document === "undefined" || !document.body) {
      setHandledByPulse(false);
      return;
    }
    const check = () => setHandledByPulse(hasActivePwaOfflinePulse());
    check();
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state", "class"] });
    return () => observer.disconnect();
  }, [offline]);

  return (
    <div role="status" aria-live="polite" className="site-connection-status">
      {budget.isWinner ? (
        <p className="flex-wrap items-center justify-between gap-2 [word-break:keep-all]">
          <span className="flex min-w-0 flex-1 items-start gap-2.5">
            <WifiOff size={17} aria-hidden="true" />
            <span>{bi("인터넷 연결이 끊겼어요. 작성 중인 내용은 그대로 두고, 연결이 돌아오면 실패한 요청을 다시 시도해 주세요.", "You are offline. Keep this page open to preserve your input, then retry failed requests when your connection returns.")}</span>
          </span>
          <span className="flex shrink-0 flex-wrap items-center gap-2">
            <a
              href="/offline-draw/"
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line-strong bg-card px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised motion-reduce:transition-none"
            >
              {bi("오프라인 그리기 열기", "Open offline draw")}
            </a>
            <button
              type="button"
              data-site-connection-dismiss="true"
              aria-label={bi("연결 안내 닫기", "Dismiss connection notice")}
              onClick={budget.dismiss}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-line-strong bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none"
            >
              <X size={14} aria-hidden="true" />
              <span>{bi("닫기", "Dismiss")}</span>
            </button>
          </span>
        </p>
      ) : null}
    </div>
  );
}
