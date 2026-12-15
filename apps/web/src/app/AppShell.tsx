import { type ReactNode, lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { afterPublicFirstPaint } from "./after-public-first-paint";
import { RouteEnterMotion } from "./RouteEnterMotion";
import { RouteScrollRestoration } from "./RouteScrollRestoration";
import { AppRouter } from "./routes/AppRouter";
import { resolveShellChrome, usesFloatingServiceNotice } from "./shell-chrome-policy";
import { SpatialCampusFrame } from "./spatial-campus/SpatialCampusFrame";
import {
  campusTaskRoute,
  resolveCampusLocation,
} from "./spatial-campus/campus-route-adapter";

import { ErrorBoundary } from "@/app/errors/error-boundary";
import { AccountNudgeHost } from "@/domains/auth/components/account-required-nudge";
import { AuthMenuShell, AuthModalRequestHost } from "@/domains/auth/components/auth-menu-shell";
import { GuestMigrationBridge } from "@/domains/auth/components/guest-migration-bridge";
import { AuthSessionProvider } from "@/domains/auth/components/session-provider";
import {
  activeProjectIdFromLocation,
  supportsActiveProjectBridge,
  writeActiveProjectContext,
} from "@/domains/creator/studio-shell/active-project-context";
import { noteDocumentRoute } from "@/domains/creator/public/manuscript-return";
import { isStudioWorkspaceRoutePathname } from "@/domains/creator/project/workspace-route";
import { isAmbientRouteAllowed } from "@/shared/ambient/ambient-routes";
import { CommandPaletteHost } from "@/shared/components/command-palette-host";
import { PwaInstallNudgeHost as PwaInstallNudge } from "@/shared/components/pwa-install-nudge-host";
import { isPublicCreativeRoute, supportsPublicSiteOnwardJourney, supportsPwaInstallPrompts } from "@/shared/components/site-public-routes";
import { SiteExperienceFrame } from "@/shared/components/site-experience/SiteExperienceFrame";
import { supportsSiteExperience } from "@/shared/components/site-experience/site-experience-policy";
import { WorkspaceAccountContext } from "@/shared/components/workspace/workspace-account-context";
import { workspaceTaskRoute } from "@/shared/components/workspace/workspace-task-route";
import { isCreatorOnboardingEntry } from "@/shared/lib/creator-onboarding-entry";
import { recordCreatorDestination } from "@/shared/lib/creator-continuity-store";
import { useT } from "@/shared/lib/i18n";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { recordSiteRouteVisit } from "@/shared/lib/site-route-history";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";
import Link from "@/shared/navigation/router-link";

import "@toonstudio/core/fx/fx.css";

const AccessibleTooltipLayer = lazy(() =>
  import("@/shared/components/AccessibleTooltipLayer").then((mod) => ({
    default: mod.AccessibleTooltipLayer,
  })),
);
const SiteNextSteps = lazy(() =>
  import("@/shared/components/site-experience/SiteNextSteps").then((mod) => ({
    default: mod.SiteNextSteps,
  })),
);
const PublicSiteNextSteps = lazy(() =>
  afterPublicFirstPaint(() => import("@/shared/components/public-site-next-steps").then((mod) => ({
    default: mod.PublicSiteAtelierJourney,
  }))),
);
const AgeGateHost = lazy(() =>
  import("@/shared/components/age-gate-host").then((mod) => ({
    default: mod.AgeGateHost,
  })),
);
const StoreSync = lazy(() =>
  import("@/domains/auth/components/store-sync").then((mod) => ({
    default: mod.StoreSync,
  })),
);
const CreatorAdaptiveOnboardingGate = lazy(() =>
  import("@/domains/creator/onboarding/CreatorAdaptiveOnboardingGate").then((mod) => ({
    default: mod.CreatorAdaptiveOnboardingGate,
  })),
);
const ActiveProjectContextBridge = lazy(() =>
  import("@/domains/creator/studio-shell/ActiveProjectContextBridge").then((mod) => ({
    default: mod.ActiveProjectContextBridge,
  })),
);
const ToastHost = lazy(() =>
  import("@/shared/components/toast-host").then((mod) => ({
    default: mod.ToastHost,
  })),
);
const ServiceCapabilityRuntime = lazy(() =>
  afterPublicFirstPaint(() => import("@/app/service-state/ServiceCapabilityRuntime").then((mod) => ({
    default: mod.ServiceCapabilityRuntime,
  }))),
);
const ServiceDegradedBanner = lazy(() =>
  afterPublicFirstPaint(() => import("@/app/service-state/ServiceDegradedBanner").then((mod) => ({
    default: mod.ServiceDegradedBanner,
  }))),
);
const AmbientExperienceHost = lazy(() =>
  afterPublicFirstPaint(() => import("@/shared/ambient/AmbientExperienceHost").then((mod) => ({
    default: mod.AmbientExperienceHost,
  }))),
);
const PwaInstallShowcaseHost = lazy(() =>
  afterPublicFirstPaint(() => import("@/shared/pwa/PwaInstallShowcaseHost").then((mod) => ({
    default: mod.PwaInstallShowcaseHost,
  }))),
);
const StudioPwaFileNotice = lazy(() => import("@/domains/creator/studio-shell/StudioPwaFileOpenNotice"));
const PwaConnectionPulse = lazy(() =>
  import("@/shared/pwa/PwaConnectionPulse").then((mod) => ({
    default: mod.PwaConnectionPulse,
  })),
);
const SiteConnectionNotice = lazy(() =>
  import("@/shared/components/site-experience/SiteConnectionNotice").then((mod) => ({
    default: mod.SiteConnectionNotice,
  })),
);

function CreatorContinuityTracker() {
  const { pathname, search } = useLocation();
  const session = useSession();
  const owner = session.status === "authenticated" ? session.data.user.id || undefined : null;
  useEffect(() => {
    // 로그인 응답에 계정이 아직 없을 때는 방문자 원고로 기록하지 않는다.
    if (session.ready && owner !== undefined) noteDocumentRoute(pathname, owner);
  }, [pathname, owner, session.ready]);
  useEffect(() => {
    const binding = resolveCampusLocation(pathname, search);
    if (binding?.surface === "protected" || binding?.districtId === "observatory") {
      return;
    }
    recordCreatorDestination(pathname, search);
    recordSiteRouteVisit(pathname);
    const projectId = activeProjectIdFromLocation(pathname, search);
    if (projectId && typeof window !== "undefined") {
      writeActiveProjectContext(window.sessionStorage, projectId);
    }
    return () => {
      void import("@/shared/runtime/intelligent-resource-cache").then((mod) => {
        mod.getSharedResourceCache().releaseScope(`route:${pathname}`);
      });
    };
  }, [pathname, search]);
  return null;
}

function useDeferredByInput(timeoutMs = 4_500) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    const activate = () => setReady(true);
    const options = { passive: true } as const;
    const timeoutId = window.setTimeout(activate, timeoutMs);
    window.addEventListener("pointerdown", activate, options);
    window.addEventListener("keydown", activate);
    window.addEventListener("scroll", activate, options);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("pointerdown", activate);
      window.removeEventListener("keydown", activate);
      window.removeEventListener("scroll", activate);
    };
  }, [ready, timeoutMs]);
  return ready;
}

function DeferredGlobalOverlays() {
  const ready = useDeferredByInput();
  if (!ready) return null;
  return (
    <Suspense fallback={null}>
      <AgeGateHost />
      <ToastHost />
    </Suspense>
  );
}

function isCompactWatchViewportNow(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function" && window.matchMedia("(max-width: 280px)").matches) {
    return true;
  }
  const clientWidth = typeof document !== "undefined" ? document.documentElement.clientWidth : 0;
  return (clientWidth > 0 && clientWidth <= 280) || (window.innerWidth > 0 && window.innerWidth <= 280);
}

function useCompactWatchViewport(): boolean {
  const [compact, setCompact] = useState(isCompactWatchViewportNow);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 280px)") : null;
    const update = () => setCompact(isCompactWatchViewportNow());
    update();
    mql?.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      mql?.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return compact;
}

const shellDomain = (p: string) =>
  /^\/(?:discover|explore|ranking|calendar|recommend|title|library|search|random|tags|authors?|character|poser|studio\/(?:poser|assets\/characters|character)|onboarding\/character|story-lab|play|fortune|now)(?=\/|$)/iu.test(p) ? "character"
  : /^\/(?:market|research|pricing|membership|creator\/revenue|studio\/growth|insights|opportunities|studio\/assets|references)(?=\/|$)/iu.test(p) ? "market"
  : /^\/(?:learn|tech|about\/technology|compare|studio\/(?:bg3d|3d|space|lift3d)|developers|integrations|devices)(?=\/|$)/iu.test(p) ? "3d"
  : /^\/(?:community|production|collaborate|showcase|my|me|team|pencafe|reviews|about|events|creators|settings|account|notifications|messages|newsletter|character-chat|publish)(?=\/|$)/iu.test(p) ? "collab"
  : "draw";

export interface AppShellProps {
  header?: ReactNode;
  footer?: ReactNode;
  floatingControls?: ReactNode;
  chromeOverlay?: ReactNode;
  showSkipLink?: boolean;
  showCommandPalette?: boolean;
  showGlobalOverlays?: boolean;
  mainClassName?: string;
  publicExperience?: boolean;
}

export function AppShell({
  header,
  footer,
  floatingControls,
  chromeOverlay,
  showSkipLink = true,
  showCommandPalette = true,
  showGlobalOverlays = true,
  publicExperience = false,
  mainClassName = "min-h-dvh pb-[max(5rem,var(--floating-stack-clearance,0px))] outline-none md:pb-[var(--floating-stack-clearance,0px)]",
}: AppShellProps) {
  const { pathname, search } = useLocation();
  const t = useT();
  const compactWatchViewport = useCompactWatchViewport();

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (document.querySelector("dialog[open]") !== null) return;
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;
    let release: (() => void) | undefined;
    void import("@/shared/hooks/global-tactile-pointer").then(({ installGlobalTactilePointerOrigin }) => {
      if (!cancelled) release = installGlobalTactilePointerOrigin();
    });
    return () => {
      cancelled = true;
      release?.();
    };
  }, []);
  const publicCreativeRoute = isPublicCreativeRoute(pathname);
  const campus = publicCreativeRoute
    ? null
    : resolveCampusLocation(pathname, search);
  const protectedCampus = campus?.surface === "protected";
  const taskRoute = publicCreativeRoute || protectedCampus
    ? null
    : workspaceTaskRoute(pathname, search) ?? campusTaskRoute(campus);
  const normalizedPath = trimTrailingSlashes(pathname) || "/";
  // PWA 설치 안내는 발표·영상 화면에서만 제외한다(호스트 자체 게이트와 이중 구조).
  const pwaInstallPromptAllowed = supportsPwaInstallPrompts(pathname);
  // 몰입 예외(전역 크롬 제거) 판정은 shell-chrome-policy의 명시 목록이 단일 기준이다.
  const shellChrome = resolveShellChrome({
      pathname,
      normalizedPath,
      hasTaskRoute: taskRoute !== null,
      protectedCampus,
      compactWatchViewport,
    });
  const { immersiveVirtualHome, immersiveVirtualProject, immersiveReader, immersiveWatch, immersiveVirtualExperience } = shellChrome;
  const enhancedSite =
    Boolean(header)
    && supportsSiteExperience(pathname)
    && !immersiveVirtualExperience;
  // 날씨·계절 배경: 몰입형 작업 화면과 작업 집중 경로(편집기·3D·제작 보드·발표·영상·관리자)에서는 끈다.
  const ambientBackdrop = !immersiveVirtualExperience && isAmbientRouteAllowed(pathname);
  const studioEditor = isStudioWorkspaceRoutePathname(pathname);
  const resolvedMainClassName = immersiveVirtualHome || immersiveReader || immersiveWatch || taskRoute !== null
    ? "min-h-dvh bg-canvas outline-none"
    : immersiveVirtualProject
      ? "min-h-dvh bg-canvas outline-none"
      : mainClassName;

  return (
    <AuthSessionProvider>
      <Suspense fallback={null}>
        <ServiceCapabilityRuntime />
      </Suspense>
      <Suspense fallback={null}><AccessibleTooltipLayer /></Suspense>
      <Suspense fallback={null}><StoreSync /></Suspense>
      <GuestMigrationBridge />
      <AccountNudgeHost />
      <AuthModalRequestHost />
      {pwaInstallPromptAllowed ? (
        <Suspense fallback={null}><PwaInstallShowcaseHost /></Suspense>
      ) : null}
      <Suspense fallback={null}><PwaConnectionPulse /></Suspense>
      <Suspense fallback={null}>{typeof window !== "undefined" && "launchQueue" in window && <StudioPwaFileNotice />}</Suspense>
      {showGlobalOverlays && !immersiveVirtualExperience && isCreatorOnboardingEntry(pathname, search) ? (
        <Suspense fallback={null}><CreatorAdaptiveOnboardingGate /></Suspense>
      ) : null}
      <RouteScrollRestoration />
      <RouteEnterMotion enabled={taskRoute === null && !immersiveVirtualExperience && !immersiveReader} />
      <CreatorContinuityTracker />
      <SiteExperienceFrame enabled={enhancedSite}>
        {/* main의 형제로 두어 콘텐츠 뒤(음수 z-index) 배경에만 그린다. */}
        {ambientBackdrop ? (
          <Suspense fallback={null}><AmbientExperienceHost /></Suspense>
        ) : null}
        {showSkipLink ? (
          <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[300] focus:flex focus:min-h-11 focus:items-center focus:rounded-xl focus:border focus:border-line-strong focus:bg-fg focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-canvas focus:shadow-lg focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-accent">
            {t("app.skipToContent")}
          </a>
        ) : null}
        {immersiveVirtualExperience ? null : header}
        {header && !immersiveVirtualExperience && !studioEditor ? <div className="atelier-scroll-progress" aria-hidden="true" /> : null}
        {normalizedPath !== "/watch" && !protectedCampus && !studioEditor ? (
          <aside
            data-watch-global-jump="true"
            aria-label={t("app.watchShortcut.label")}
            className="watch-global-jump"
          >
            <Link href="/watch" className="watch-global-jump__link">
              {t("app.watchShortcut.open")}
            </Link>
          </aside>
        ) : null}
        {immersiveWatch ? null : (
          <Suspense fallback={null}>
            <ServiceDegradedBanner immersive={usesFloatingServiceNotice(normalizedPath, shellChrome, {
              studioWorkspace: studioEditor,
              focusedTask: taskRoute?.chrome === "focused",
            })} />
          </Suspense>
        )}
        <Suspense fallback={null}>{enhancedSite ? <SiteConnectionNotice /> : null}</Suspense>
        {immersiveVirtualExperience || !pwaInstallPromptAllowed ? null : <PwaInstallNudge />}
        <main
          id="main-content"
          tabIndex={-1}
          className={resolvedMainClassName}
          data-public-experience={
            publicCreativeRoute ? "atelier" : publicExperience || undefined
          }
          data-spectrum-domain={studioEditor || protectedCampus ? undefined : shellDomain(normalizedPath)}
        >
          {publicCreativeRoute && supportsActiveProjectBridge(pathname) ? (
            <Suspense fallback={null}><ActiveProjectContextBridge /></Suspense>
          ) : null}
          <WorkspaceAccountContext.Provider value={<AuthMenuShell />}>
            <SpatialCampusFrame binding={immersiveReader || immersiveWatch ? null : campus} route={immersiveReader || immersiveWatch ? null : taskRoute}>
              <AppRouter />
            </SpatialCampusFrame>
          </WorkspaceAccountContext.Provider>
          {publicCreativeRoute && !immersiveVirtualExperience && supportsPublicSiteOnwardJourney(pathname) ? (
            <ErrorBoundary resetKey={pathname}>
              <Suspense fallback={null}>
                <PublicSiteNextSteps pathname={pathname} />
              </Suspense>
            </ErrorBoundary>
          ) : null}
        </main>
        {enhancedSite && !publicCreativeRoute ? (
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={null}><SiteNextSteps /></Suspense>
          </ErrorBoundary>
        ) : null}
        {immersiveVirtualExperience ? null : footer}
        {showCommandPalette && !protectedCampus ? <CommandPaletteHost /> : null}
        {showGlobalOverlays && !protectedCampus ? <DeferredGlobalOverlays /> : null}
        {immersiveVirtualExperience ? null : floatingControls}
        {immersiveVirtualExperience ? null : chromeOverlay}
      </SiteExperienceFrame>
    </AuthSessionProvider>
  );
}

export default AppShell;
