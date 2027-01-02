import { AlertCircle, CheckCircle2, Loader2, WifiOff } from "lucide-react";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useOverlayClearance } from "@/shared/lib/overlay-clearance";

import {
  dispatchPwaOutboxSyncEvent,
  getBrowserPwaOfflineOutbox,
  PWA_OUTBOX_SYNC_EVENT,
  type PwaOutboxSyncReport,
} from "./pwa-offline-outbox";
import { getRegisteredPwaSyncHandler } from "./pwa-sync-handler";
import { setPwaOfflinePulseActive } from "./pwa-offline-pulse-state";

import "./pwa-connection-pulse.css";

const ConflictPanel = lazyRetry(() =>
  import("./PwaOutboxConflictPanel").then((module) => ({
    default: module.PwaOutboxConflictPanel,
  })),
  "PwaOutboxConflictPanel",
);

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("pwa-connection-pulse", ko, en);

type PulseState =
  | { kind: "online-hidden" }
  | { kind: "offline" }
  | { kind: "syncing"; done: number; total: number }
  | { kind: "synced-toast"; report: PwaOutboxSyncReport; unsent: number }
  | { kind: "sync-error" };

const SYNCED_TOAST_MS = 4_500;

/**
 * 이 기기에 남아 다시 보내야 하는 건. 결과 보고의 failed와 remaining은 같은 건을 겹쳐 세므로 보관함을 직접 센다.
 * 충돌한 건은 확인 창이 따로 맡는다.
 */
function countOutboxUnsent(): number {
  return getBrowserPwaOfflineOutbox()
    .list()
    .filter((item) => item.status !== "synced" && item.status !== "conflicted").length;
}

function countOutboxConflicts(): number {
  return getBrowserPwaOfflineOutbox()
    .list()
    .filter((item) => item.status === "conflicted").length;
}

/**
 * 연결 상태 pill. 알림 열(왼쪽 아래) 맨 아래 칸을 쓰며, 점유 높이를 게시해
 * 그 위의 OST 알약·베타 안내가 이 알림을 가리지 않게 한다(pwa-connection-pulse.css).
 */
function PulseBadge({
  state,
  children,
}: {
  readonly state: "offline" | "syncing" | "synced" | "sync-error";
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useOverlayClearance(ref, true);
  return (
    <div ref={ref} className="pwa-pulse" data-state={state} role="status" aria-live="polite">
      {children}
    </div>
  );
}

/**
 * 화면 왼쪽 아래(알림 열)의 연결 상태 펄스.
 * - 오프라인: 계속 보이는 상태 pill
 * - 온라인 복귀: 쌓인 아웃박스를 자동 동기화하고 결과를 토스트로 알림
 * - 동기화 중: 진행률 표시
 */
export function PwaConnectionPulse() {
  useBilingualI18nRevision();
  const [state, setState] = useState<PulseState>({ kind: "online-hidden" });
  const [conflictOpen, setConflictOpen] = useState(false);
  const [unresolvedConflicts, setUnresolvedConflicts] = useState(0);
  const conflictActiveRef = useRef(false);
  conflictActiveRef.current = unresolvedConflicts > 0 || conflictOpen;
  const toastTimer = useRef<number | undefined>(undefined);

  const clearToastTimer = useCallback(() => {
    if (toastTimer.current !== undefined) {
      window.clearTimeout(toastTimer.current);
      toastTimer.current = undefined;
    }
  }, []);

  const runSync = useCallback(async () => {
    const outbox = getBrowserPwaOfflineOutbox();
    if (outbox.pending().length === 0) return;
    clearToastTimer();
    dispatchPwaOutboxSyncEvent("started");
    try {
      const report = await outbox.syncAll(getRegisteredPwaSyncHandler(), (done, total) => {
        setState({ kind: "syncing", done, total });
        dispatchPwaOutboxSyncEvent("progress", { done, total });
      });
      dispatchPwaOutboxSyncEvent("finished", { report });
      const liveConflicts = countOutboxConflicts();
      setUnresolvedConflicts(liveConflicts > 0 ? liveConflicts : report.conflicted);
      setState({ kind: "synced-toast", report, unsent: countOutboxUnsent() });
    } catch {
      dispatchPwaOutboxSyncEvent("finished");
      setState({ kind: "sync-error" });
    }
  }, [clearToastTimer]);

  useEffect(() => {
    const outbox = getBrowserPwaOfflineOutbox();
    const unsubscribeOutbox = outbox.subscribe(() => {
      const nextConflicts = countOutboxConflicts();
      setUnresolvedConflicts(nextConflicts);
    });
    const onOnline = () => {
      clearToastTimer();
      void runSync();
      setState((previous) => {
        if (previous.kind === "syncing") return previous;
        if (previous.kind === "synced-toast" && conflictActiveRef.current) {
          return previous;
        }
        return { kind: "online-hidden" };
      });
    };
    const onOffline = () => {
      clearToastTimer();
      setState({ kind: "offline" });
    };
    const onSyncEvent = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        | { phase?: string }
        | undefined;
      if (detail?.phase === "started") {
        setState({ kind: "syncing", done: 0, total: 0 });
      }
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setState({ kind: "offline" });
    }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(PWA_OUTBOX_SYNC_EVENT, onSyncEvent);
    return () => {
      unsubscribeOutbox();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(PWA_OUTBOX_SYNC_EVENT, onSyncEvent);
      clearToastTimer();
    };
  }, [clearToastTimer, runSync]);

  // 미해결 충돌이 남아 있거나 충돌 해결 창이 열린 동안에는 4.5초 자동 닫힘을 시작하지 않는다.
  useEffect(() => {
    clearToastTimer();
    if (state.kind !== "synced-toast") return;
    if (unresolvedConflicts > 0 || conflictOpen) return;
    if (state.unsent > 0) return;
    toastTimer.current = window.setTimeout(() => {
      setState({ kind: "online-hidden" });
      toastTimer.current = undefined;
    }, SYNCED_TOAST_MS);
    return clearToastTimer;
  }, [clearToastTimer, conflictOpen, state, unresolvedConflicts]);

  useIsomorphicLayoutEffect(() => {
    if (state.kind !== "offline") {
      setPwaOfflinePulseActive(false);
      return undefined;
    }
    setPwaOfflinePulseActive(true);
    return () => setPwaOfflinePulseActive(false);
  }, [state.kind]);

  if (state.kind === "online-hidden") return null;

  if (state.kind === "offline") {
    return (
      <PulseBadge state="offline">
        <WifiOff size={16} aria-hidden="true" />
        <span>{bi("오프라인", "Offline")}</span>
      </PulseBadge>
    );
  }

  if (state.kind === "syncing") {
    return (
      <PulseBadge state="syncing">
        <Loader2 size={16} aria-hidden="true" className="pwa-pulse__spin" />
        <span>
          {state.total > 0
            ? bi(`동기화 중… ${state.done}/${state.total}`, `Syncing… ${state.done}/${state.total}`)
            : bi("동기화 중…", "Syncing…")}
        </span>
      </PulseBadge>
    );
  }

  if (state.kind === "sync-error") {
    return (
      <PulseBadge state="sync-error">
        <AlertCircle size={16} aria-hidden="true" />
        <span>{bi("오프라인 작업을 동기화하지 못했어요", "Could not sync offline changes")}</span>
        <button
          type="button"
          className="pwa-pulse__conflict-button"
          onClick={() => void runSync()}
        >
          {bi("다시 시도", "Retry")}
        </button>
      </PulseBadge>
    );
  }

  const { report, unsent } = state;
  const hasConflicts = unresolvedConflicts > 0 || conflictOpen;
  const hasFailures = unsent > 0;
    return (
    <>
      <PulseBadge state="synced">
        <CheckCircle2 size={16} aria-hidden="true" />
        <span>
          {hasConflicts
            ? bi(
                `연결됐어요 · ${report.synced}건 동기화, ${unresolvedConflicts}건 확인 필요`,
                `Back online · ${report.synced} synced, ${unresolvedConflicts} need review`,
              )
            : hasFailures
              ? bi(
                  `연결됐어요 · ${report.synced}건 동기화, ${unsent}건 남았어요`,
                  `Back online · ${report.synced} synced, ${unsent} left`,
                )
              : bi(`연결됐어요 · ${report.synced}건 동기화됨`, `Back online · ${report.synced} synced`)}
        </span>
        {hasFailures && !hasConflicts && (
          <button
            type="button"
            className="pwa-pulse__conflict-button"
            onClick={() => void runSync()}
          >
            {bi("다시 시도", "Retry")}
          </button>
        )}
        {hasConflicts && (
          <button
            type="button"
            className="pwa-pulse__conflict-button"
            onClick={() => setConflictOpen(true)}
          >
            {bi("확인하기", "Review")}
          </button>
        )}
      </PulseBadge>
      {hasConflicts && (
        <Suspense fallback={null}>
          <ConflictPanel
            open={conflictOpen}
            onClose={() => {
              setConflictOpen(false);
              setUnresolvedConflicts(countOutboxConflicts());
            }}
          />
        </Suspense>
      )}
    </>
  );
}
