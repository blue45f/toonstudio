import { READER_PATTERN } from "./shell-chrome-policy";
import { apiFetch } from "@/platform/api";
import { lazy, memo, Suspense, useEffect, useMemo, useState } from "react";
import { BrowserRouter, useLocation } from "react-router-dom";

import { ErrorBoundary } from "../app/errors/error-boundary";

import { afterPublicFirstPaint } from "./after-public-first-paint";
import { AppShell } from "./AppShell";
import { isImmersiveMobileRoute } from "./routes/immersive-mobile-route";
import { installRoutePreloadIntent } from "./routes/route-preload-intent";
import { ensureSerifWebFontForRoute } from "./serif-webfont";
import { StudioRouterDocumentNavigationBoundary } from "./StudioRouterDocumentNavigationBoundary";
import { installStudioDocumentNavigationBridge } from "./studio-document-navigation";

import { AuthMenuShell } from "@/domains/auth/components/auth-menu-shell";
import { isStudioRoutePathname } from "./routes/studio-route-predicates";
import { AppearanceBridge } from "@/shared/components/appearance/AppearanceBridge";
import { SiteHeader } from "@/shared/components/site-header";
import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";
import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";

// 공개 첫 화면에서는 원화·검색과 경쟁하지 않게 한다. 입력하면 대기 중인 요청도 바로 시작한다.
const EngagementHeaderNotifications = lazy(() => afterPublicFirstPaint(() => import("@/domains/engagement/EngagementHeaderNotifications").then((m) => ({ default: m.EngagementHeaderNotifications }))));
const DeskCloudMounts = lazy(() => import("@/platform/integrations/deskcloud/DeskCloudMounts").then((m) => ({ default: m.DeskCloudMounts })));
const SiteFooter = lazy(() => afterPublicFirstPaint(() => import("@/shared/components/site-footer").then((m) => ({ default: m.SiteFooter }))));
const SiteBackgroundMusicPlayer = lazy(() => afterPublicFirstPaint(() => import("@/shared/components/SiteBackgroundMusicPlayer").then((m) => ({ default: m.SiteBackgroundMusicPlayer }))));
const PublicTactileRuntime = lazy(() => afterPublicFirstPaint(() => import("./PublicTactileRuntime").then((m) => ({ default: m.PublicTactileRuntime }))));
const StudioBg3dRetainedOwnerHost = lazy(() => import("../domains/creator/bg3d/StudioBg3dRetainedOwnerHost").then((m) => ({ default: m.StudioBg3dRetainedOwnerHost })));
const TrafficAnalyticsBridge = lazy(() => import("./traffic-analytics/TrafficAnalyticsBridge").then((m) => ({ default: m.TrafficAnalyticsBridge })));
const BrowserCompatibilityBridge = lazy(() => import("./BrowserCompatibilityBridge").then((m) => ({ default: m.BrowserCompatibilityBridge })));
const BetaOpenEventGate = lazy(() => afterPublicFirstPaint(() => import("@/domains/marketing/events/BetaOpenEventGate").then((m) => ({ default: m.BetaOpenEventGate }))));
const StudioBetaNoticeGate = lazy(() => import("@/domains/creator/StudioBetaNoticeGate").then((m) => ({ default: m.StudioBetaNoticeGate })));

const HAS_DESKCLOUD_MOUNTS = Boolean(
  import.meta.env.VITE_SURVEYDESK_URL ||
  import.meta.env.VITE_CHANGELOGDESK_URL ||
  import.meta.env.VITE_NOTIFYDESK_URL,
);
const TRAFFIC_ANALYTICS_ENABLED =
  import.meta.env.PROD &&
  import.meta.env.VITE_TRAFFIC_ANALYTICS_ENABLED !== "false";
let kmasEntryMergeStarted = false;

function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

function useDeferredByScroll(timeoutMs = 6500) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (ready) return;
    let timeoutId = 0;
    const activate = () => setReady(true);
    const options = { passive: true } as const;

    timeoutId = window.setTimeout(activate, timeoutMs);
    window.addEventListener("scroll", activate, options);

    return () => { window.clearTimeout(timeoutId); window.removeEventListener("scroll", activate); };
  }, [ready, timeoutMs]);

  return ready;
}

function DeskCloudHost() {
  if (!HAS_DESKCLOUD_MOUNTS) return null;
  return <Suspense fallback={null}><DeskCloudMounts /></Suspense>;
}

function DeferredFooter({ immediate = false }: { immediate?: boolean }) {
  const ready = useDeferredByScroll();
  if (!ready && !immediate) return null;
  return <Suspense fallback={null}><SiteFooter /></Suspense>;
}

function useKmasEntryMerge(enabled: boolean) {
  useEffect(() => {
    if (!enabled || kmasEntryMergeStarted || import.meta.env.VITE_CATALOG_SOURCE === "static") return;

    let cancelled = false;
    const run = () => {
      if (cancelled || kmasEntryMergeStarted) return;
      // Set the one-shot latch only when the deferred request actually starts.
      // Cancelling the timer while entering the admin workspace must not prevent
      // a later public-route visit from starting the merge.
      kmasEntryMergeStarted = true;
      apiFetch("/api/kmas/merge-on-access", { method: "POST", cache: "no-store", keepalive: true }).catch(() => {
        kmasEntryMergeStarted = false;
      });
    };

    const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
    if (typeof w.requestIdleCallback === "function") {
      const h = w.requestIdleCallback(run, { timeout: 3000 });
      return () => { cancelled = true; w.cancelIdleCallback?.(h); };
    }

    const timer = globalThis.setTimeout(run, 1500);
    return () => { cancelled = true; globalThis.clearTimeout(timer); };
  }, [enabled]);
}

/**
 * Route-level immersive owner: site GNB/footer never flash on /studio (including the
 * lazy StudioPage load gap). The current route owns rendering; this bridge mirrors
 * that truth into the shared UI store for consumers outside the web chrome.
 */
function StudioRouteImmersiveBridge() {
  const { pathname } = useLocation();
  const acquireImmersiveSurface = useUi(
    (state) => state.acquireImmersiveSurface,
  );
  const releaseImmersiveSurface = useUi(
    (state) => state.releaseImmersiveSurface,
  );
  const onStudioPath = isImmersiveMobileRoute(pathname);

  useEffect(() => {
    if (!onStudioPath) return;
    acquireImmersiveSurface("studio");
    return () => {
      releaseImmersiveSurface("studio");
    };
  }, [acquireImmersiveSurface, onStudioPath, releaseImmersiveSurface]);

  return null;
}

function StudioDocumentNavigationBridge() {
  useEffect(() => installStudioDocumentNavigationBridge(), []);
  return null;
}

function SerifWebFontBridge() {
  const { pathname } = useLocation();

  useEffect(() => {
    ensureSerifWebFontForRoute(pathname);
  }, [pathname]);

  return null;
}

function AppRuntime() {
  const { pathname } = useLocation();
  // Legacy bilingual bridges register translation sources during render. Subscribe at the app
  // runtime boundary so completed machine-translation batches refresh every route, not only useT().
  useI18n((state) => state.translationBundleRevision);
  // Route truth is available during the first render; the Zustand bridge runs later in an effect.
  const studioImmersive = isImmersiveMobileRoute(pathname);
  const adminChrome = isAdminPath(pathname);
  const isolatedChrome = studioImmersive || adminChrome || READER_PATTERN.test(pathname);
  const isHomePage = pathname === "/" || pathname === "";
  const publicExperience = isPublicCreativeRoute(pathname);
  // 첫 방문에는 복귀시킬 3D 작업이 없다. 첫 작업실 진입과 동시에 호스트를 붙인 뒤에는
  // 다른 화면으로 가도 유지해 캔버스와 진행 중인 WebXR 정리가 끊기지 않게 한다.
  const inStudio = isStudioRoutePathname(pathname);
  const [studioVisited, setStudioVisited] = useState(inStudio);
  useEffect(() => {
    if (inStudio) setStudioVisited(true);
  }, [inStudio]);
  // 격리 크롬(/studio·/admin·리더) 직접 진입 시 사운드트랙 청크를 부트 경로에서 생략한다.
  // 공개 화면에 한 번 진입한 뒤에는 기존처럼 마운트를 유지하며 suspended로만 제어한다.
  const [musicPlayerMounted, setMusicPlayerMounted] = useState(() => !isolatedChrome);
  useEffect(() => {
    if (!isolatedChrome) setMusicPlayerMounted(true);
  }, [isolatedChrome]);

  // Catalog refresh is unrelated to manuscript creation, review or local recovery.
  useKmasEntryMerge(!adminChrome && /^\/(?:discover|search|ranking|title|genre|tag|platforms|recommendations)(?:\/|$)/u.test(pathname));

  const header = useMemo(() => (isolatedChrome ? null : <SiteHeader authMenuSlot={<AuthMenuShell />} notificationsSlot={<Suspense fallback={null}><EngagementHeaderNotifications /></Suspense>} />), [isolatedChrome]);
  const footer = useMemo(() => (isolatedChrome ? null : <DeferredFooter immediate={publicExperience} />), [isolatedChrome, publicExperience]);
  const mainClassName = studioImmersive
    ? "min-h-0 h-dvh overflow-hidden outline-none pb-0"
    : adminChrome
      ? "min-h-dvh outline-none"
      : isHomePage
        ? "min-h-dvh pb-[var(--floating-stack-clearance,0px)] outline-none md:pb-[var(--floating-stack-clearance,0px)]"
        : "min-h-dvh pb-[max(5rem,var(--floating-stack-clearance,0px))] outline-none md:pb-[var(--floating-stack-clearance,0px)]";
  const chromeOverlay = useMemo(
    () => <AppChromeOverlay adminChrome={adminChrome} inStudio={inStudio} isHomePage={isHomePage} isolatedChrome={isolatedChrome} pathname={pathname} publicExperience={publicExperience} studioVisited={studioVisited} />,
    [adminChrome, inStudio, isHomePage, isolatedChrome, pathname, publicExperience, studioVisited],
  );

  return (
    <>
      {TRAFFIC_ANALYTICS_ENABLED && !adminChrome ? <Suspense fallback={null}><TrafficAnalyticsBridge /></Suspense> : null}
      <AppearanceBridge studio={isStudioRoutePathname(pathname)} />
      <StudioDocumentNavigationBridge />
      <StudioRouteImmersiveBridge />
      <SerifWebFontBridge />
      {musicPlayerMounted ? <Suspense fallback={null}><SiteBackgroundMusicPlayer suspended={isolatedChrome} /></Suspense> : null}
      {isStudioRoutePathname(pathname) || pathname === "/create" ? (
        <Suspense fallback={null}><StudioBetaNoticeGate pathname={pathname} /></Suspense>
      ) : null}
      <AppShell header={header} footer={footer} publicExperience={publicExperience} showSkipLink={!studioImmersive} showCommandPalette={!adminChrome} showGlobalOverlays={!adminChrome} mainClassName={mainClassName} chromeOverlay={chromeOverlay} />
    </>
  );
}

export default function App() {
  useEffect(() => installRoutePreloadIntent(document, () => import("./routes/register-route-chunk-preloaders")), []);
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <StudioRouterDocumentNavigationBoundary>
          <AppRuntime />
        </StudioRouterDocumentNavigationBoundary>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

type OverlayProps = Record<"adminChrome" | "inStudio" | "isHomePage" | "isolatedChrome" | "publicExperience" | "studioVisited", boolean> & { pathname: string };

const AppChromeOverlay = memo(function AppChromeOverlay({ adminChrome, inStudio, isHomePage, isolatedChrome, pathname, publicExperience, studioVisited }: OverlayProps) {
  return (
    <>
      {inStudio || studioVisited ? <ErrorBoundary resetKey={pathname}><Suspense fallback={null}><StudioBg3dRetainedOwnerHost /></Suspense></ErrorBoundary> : null}
      {!isolatedChrome ? (
        <>
          <Suspense fallback={null}><PublicTactileRuntime /></Suspense>
          <DeskCloudHost />
          {publicExperience && !isHomePage ? <Suspense fallback={null}><BetaOpenEventGate pathname={pathname} /></Suspense> : null}
        </>
      ) : null}
      {!adminChrome ? <Suspense fallback={null}><BrowserCompatibilityBridge pathname={pathname} /></Suspense> : null}
    </>
  );
});
