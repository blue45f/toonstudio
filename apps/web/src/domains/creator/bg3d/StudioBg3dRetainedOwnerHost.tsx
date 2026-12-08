import { ArrowLeft, Boxes } from "lucide-react";
import {
  cloneElement,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useInRouterContext, useLocation, useNavigate } from "react-router-dom";

import {
  setStudioBg3dRoutedStartupYielded,
  studioBg3dRoutedStartupGateSource,
} from "../studio-cuttoon-editor/runtime/useStudioBg3dRoutedEntry";
import {
  releaseStudioBg3dRetainedOwnerLease,
  reportStudioBg3dRetainedOwnerCleanup,
  type StudioBg3dRetainedElement,
  studioBg3dRetainedOwnerSource,
} from "./studio-bg3d-retained-owner";

import { useT } from "@/shared/lib/i18n";
import "../studio-bg3d-panel-status-i18n";

export const BG3D_RETAINED_OWNER_STALE_RELEASE_MS = 250;

function isBg3dRoutedPathname(pathname: string): boolean {
  return pathname === "/studio/bg3d" || /^\/studio\/p\/[^/]+\/bg3d$/u.test(pathname);
}

function resolveBg3dCanvasFallbackHref(pathname: string, search: string): string {
  const targetPath = /^\/studio\/p\/[^/]+\/bg3d$/u.test(pathname)
    ? pathname.replace(/\/bg3d$/u, "/canvas")
    : "/studio/canvas";
  return `${targetPath}${search}`;
}

function Bg3DRetainedLoadingOverlay({
  onReturnTo2d,
  onContinueNonBlocking,
}: {
  readonly onReturnTo2d?: () => void;
  readonly onContinueNonBlocking?: () => void;
}) {
  const t = useT();
  const [stage, setStage] = useState(0);
  const [nonBlockingBanner, setNonBlockingBanner] = useState(false);
  useEffect(() => {
    const engineTimer = window.setTimeout(() => setStage(1), 700);
    const assetsTimer = window.setTimeout(() => setStage(2), 1_600);
    const unblockTimer = window.setTimeout(() => setNonBlockingBanner(true), 2_200);
    return () => {
      window.clearTimeout(engineTimer);
      window.clearTimeout(assetsTimer);
      window.clearTimeout(unblockTimer);
    };
  }, []);
  const stages = ["작업공간 준비", "3D 엔진 연결", "소재 목록 준비"] as const;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="studio-bg3d-startup-gate"
      data-startup-mode={nonBlockingBanner ? "non-blocking" : "modal"}
      className={nonBlockingBanner
        ? "pointer-events-none fixed inset-x-0 bottom-3 z-[75] flex justify-center px-3 text-fg sm:bottom-5"
        : "fixed inset-0 z-[75] grid place-items-center max-lg:overflow-x-hidden max-lg:overflow-y-auto max-lg:overscroll-contain lg:overflow-hidden bg-canvas/95 p-3 text-fg sm:p-5"}
    >
      {!nonBlockingBanner ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-4 grid grid-cols-[minmax(10rem,0.26fr)_minmax(0,1fr)_minmax(12rem,0.3fr)] gap-2 opacity-35 sm:inset-8 sm:gap-3">
          <div className="rounded-2xl border border-line bg-panel/70 p-3"><div className="h-7 rounded-lg bg-raised" /><div className="mt-3 h-12 rounded-xl bg-card" /><div className="mt-2 h-12 rounded-xl bg-card" /><div className="mt-2 h-12 rounded-xl bg-card" /></div>
          <div className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-b from-panel to-raised"><div className="absolute inset-x-0 bottom-0 h-2/3 bg-[linear-gradient(color-mix(in_oklch,var(--color-line)_45%,transparent)_1px,transparent_1px),linear-gradient(90deg,color-mix(in_oklch,var(--color-line)_45%,transparent)_1px,transparent_1px)] bg-[size:42px_42px] [transform:perspective(480px)_rotateX(62deg)_scale(1.45)]" /></div>
          <div className="rounded-2xl border border-line bg-panel/70 p-3"><div className="h-8 rounded-lg bg-raised" /><div className="mt-3 h-24 rounded-xl bg-card" /><div className="mt-2 h-24 rounded-xl bg-card" /></div>
        </div>
      ) : null}
      <section className={nonBlockingBanner
        ? "pointer-events-auto relative w-[min(32rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-accent/35 bg-panel/95 p-4 shadow-xl"
        : "relative w-[min(31rem,calc(100vw-1.5rem))] overflow-hidden rounded-3xl border border-accent/30 bg-panel p-5 shadow-xl sm:p-6"}
      >
        <span aria-hidden="true" className="absolute -right-16 -top-20 size-56 rounded-full border border-accent/20" />
        <div className="relative flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-accent/25 bg-accent-soft text-accent"><Boxes size={19} aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-fg [word-break:keep-all] sm:text-lg">{t("studio.bg3dPanelStatus.retainedOwnerHost.openingHelper", "장면 도우미를 여는 중")}</h2>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">빈 장면과 기본 카메라를 먼저 준비하고, 무거운 엔진과 소재는 단계적으로 연결해요.</p>
          </div>
        </div>
        {!nonBlockingBanner ? (
          <ol className="relative mt-5 grid gap-2 sm:grid-cols-3">
            {stages.map((label, index) => (
              <li key={label} className={`rounded-xl border px-3 py-2.5 text-xs font-semibold [word-break:keep-all] ${index <= stage ? "border-accent/35 bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}>
                <span className="mr-1.5 font-bold tabular-nums">{index + 1}</span>{label}
                <span className={`mt-1 block text-xs font-medium ${index <= stage ? "text-fg-2" : "text-fg-3"}`}>{index < stage ? "준비됨" : index === stage ? t("studio.bg3dPanelStatus.retainedOwnerHost.preparingStage", "준비 중") : "대기"}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {stage >= 2 ? <p className="relative mt-3 rounded-xl border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">첫 실행은 브라우저와 그래픽 장치에 따라 조금 더 걸릴 수 있어요. 화면이 열리면 장면 프리셋을 바로 선택할 수 있어요.</p> : null}
        {onReturnTo2d || (nonBlockingBanner && onContinueNonBlocking) ? (
          <div className="relative mt-3 flex flex-wrap justify-end gap-2">
            {nonBlockingBanner && onContinueNonBlocking ? (
              <button
                type="button"
                data-testid="studio-bg3d-startup-yield"
                onClick={onContinueNonBlocking}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]"
              >
                <span>백그라운드로 연결 계속</span>
              </button>
            ) : null}
            {onReturnTo2d ? (
              <button
                type="button"
                data-testid="studio-bg3d-startup-return-2d"
                onClick={onReturnTo2d}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]"
              >
                <ArrowLeft size={14} aria-hidden />
                <span>2D 원고로 복귀</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}

function RouterBg3dColdStartupGate({ active }: { readonly active: boolean }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const gate = useSyncExternalStore(
    studioBg3dRoutedStartupGateSource.subscribe,
    studioBg3dRoutedStartupGateSource.getSnapshot,
    studioBg3dRoutedStartupGateSource.getSnapshot,
  );
  useEffect(() => {
    if (!isBg3dRoutedPathname(pathname) && gate.yielded) {
      setStudioBg3dRoutedStartupYielded(false);
    }
  }, [gate.yielded, pathname]);

  if (!active || !isBg3dRoutedPathname(pathname) || gate.yielded) {
    return null;
  }
  return (
    <Bg3DRetainedLoadingOverlay
      onContinueNonBlocking={() => setStudioBg3dRoutedStartupYielded(true)}
      onReturnTo2d={() => {
        setStudioBg3dRoutedStartupYielded(true);
        navigate(resolveBg3dCanvasFallbackHref(pathname, search), { replace: true });
      }}
    />
  );
}

interface HostedBg3dRetainedElementProps {
  readonly element: StudioBg3dRetainedElement;
  readonly generation: number;
  readonly logicalOpen: boolean;
  readonly onHostMounted: (generation: number) => void;
  readonly onHostUnmounted: (generation: number) => void;
  readonly onWebXrCleanupPendingChange: (generation: number, pending: boolean) => void;
}

function HostedBg3dRetainedElement({
  element,
  generation,
  logicalOpen,
  onHostMounted,
  onHostUnmounted,
  onWebXrCleanupPendingChange,
}: HostedBg3dRetainedElementProps) {
  useLayoutEffect(() => {
    onHostMounted(generation);
    return () => {
      onHostUnmounted(generation);
    };
  }, [generation, onHostMounted, onHostUnmounted]);

  return cloneElement(element, {
    open: logicalOpen,
    onWebXrCleanupPendingChange: (pending: boolean) => {
      onWebXrCleanupPendingChange(generation, pending);
    },
  });
}

/**
 * Lives in AppShell's chrome layer, outside RouteStage. This is the sole render site for the BG3D
 * editor, so a route teardown can retain the same R3F Canvas without constructing a second
 * renderer. Normal route changes still show nothing; only an in-flight cleanup lease remains.
 */
export function StudioBg3dRetainedOwnerHost() {
  const hostMountedGenerationRef = useRef(0);
  const staleReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearStaleReleaseTimer = useCallback(() => {
    if (staleReleaseTimerRef.current === null) return;
    clearTimeout(staleReleaseTimerRef.current);
    staleReleaseTimerRef.current = null;
  }, []);

  const markHostMounted = useCallback(
    (generation: number) => {
      hostMountedGenerationRef.current = generation;
      clearStaleReleaseTimer();
    },
    [clearStaleReleaseTimer],
  );

  const markHostUnmounted = useCallback((generation: number) => {
    if (hostMountedGenerationRef.current === generation) {
      hostMountedGenerationRef.current = 0;
    }
  }, []);

  const lease = useSyncExternalStore(
    studioBg3dRetainedOwnerSource.subscribe,
    studioBg3dRetainedOwnerSource.getSnapshot,
    studioBg3dRetainedOwnerSource.getSnapshot,
  );

  useEffect(() => {
    clearStaleReleaseTimer();
    if (
      lease.element === null
      || lease.routeAttached
      || !lease.cleanupPending
      || lease.logicalOpen
      || hostMountedGenerationRef.current === lease.generation
    ) {
      return;
    }

    staleReleaseTimerRef.current = setTimeout(() => {
      const latestLease = studioBg3dRetainedOwnerSource.getSnapshot();
      if (
        latestLease.generation !== lease.generation
        || latestLease.routeAttached
        || latestLease.element === null
        || !latestLease.cleanupPending
        || hostMountedGenerationRef.current === latestLease.generation
      ) {
        return;
      }
      releaseStudioBg3dRetainedOwnerLease(latestLease.generation);
    }, BG3D_RETAINED_OWNER_STALE_RELEASE_MS);

    return clearStaleReleaseTimer;
  }, [lease, clearStaleReleaseTimer]);

  const inRouter = useInRouterContext();

  if (!lease.element) {
    return inRouter ? <RouterBg3dColdStartupGate active /> : null;
  }
  return (
    <Suspense fallback={lease.logicalOpen ? <Bg3DRetainedLoadingOverlay /> : null}>
      <HostedBg3dRetainedElement
        element={lease.element}
        generation={lease.generation}
        logicalOpen={lease.logicalOpen}
        onHostMounted={markHostMounted}
        onHostUnmounted={markHostUnmounted}
        onWebXrCleanupPendingChange={(generation, pending) => {
          reportStudioBg3dRetainedOwnerCleanup(generation, pending);
        }}
      />
    </Suspense>
  );
}
