import { type ComponentType, type ReactNode, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { afterPublicFirstPaint } from "./after-public-first-paint";
import { RouteScrollRestoration } from "./RouteScrollRestoration";
import { AppRouter } from "./routes/AppRouter";
import { protectedCampusOmitsChrome, resolveShellChrome, usesFloatingServiceNotice } from "./shell-chrome-policy";
import {
  campusTaskRoute,
  resolveCampusLocation,
} from "./spatial-campus/campus-route-adapter";

import { AccountNudgeHost } from "@/domains/auth/components/account-required-nudge";
import { AuthMenuShell, AuthModalRequestHost } from "@/domains/auth/components/auth-menu-shell";
import { AuthSessionProvider } from "@/domains/auth/components/session-provider";
import {
  activeProjectIdFromLocation,
  readActiveProjectContext,
  supportsActiveProjectBridge,
  writeActiveProjectContext,
} from "@/domains/creator/studio-shell/active-project-context";
import { noteDocumentRoute } from "@/domains/creator/public/manuscript-return";
import { isStudioWorkspaceRoutePathname } from "./routes/studio-route-predicates";
import { isAmbientRouteAllowed } from "@/shared/ambient/ambient-routes";
import { isPublicCreativeRoute, supportsPwaInstallPrompts } from "@/shared/components/site-public-routes";
import { setTopNoticeSlot } from "@/shared/components/site-header-beta-notice-store";
import { SiteExperienceFrame } from "@/shared/components/site-experience/SiteExperienceFrame";
import { supportsSiteExperience } from "@/shared/components/site-experience/site-experience-policy";
import { WorkspaceAccountContext } from "@/shared/components/workspace/workspace-account-context";
import { workspaceTaskRoute } from "@/shared/components/workspace/workspace-task-route";
import { isCreatorOnboardingEntry } from "@/shared/lib/creator-onboarding-entry";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { recordSiteRouteVisit } from "@/shared/lib/site-route-history";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";
import { useUi } from "@/shared/lib/ui-store";
import Link from "@/shared/navigation/router-link";

import "@/shared/fx/fx.css";

const AccessibleTooltipLayer = lazy(() => import("@/shared/components/AccessibleTooltipLayer").then((m) => ({ default: m.AccessibleTooltipLayer })));
const SpatialCampusFrame = lazy(() => import("./spatial-campus/SpatialCampusFrame").then((m) => ({ default: m.SpatialCampusFrame })));
const AgeGateHost = lazy(() => import("@/shared/components/age-gate-host").then((m) => ({ default: m.AgeGateHost })));
const StoreSync = lazy(() => import("@/domains/auth/components/store-sync").then((m) => ({ default: m.StoreSync })));
const CreatorAdaptiveOnboardingGate = lazy(() => import("@/domains/creator/onboarding/CreatorAdaptiveOnboardingGate").then((m) => ({ default: m.CreatorAdaptiveOnboardingGate })));
const ActiveProjectContextBridge = lazy(() => import("@/domains/creator/studio-shell/ActiveProjectContextBridge").then((m) => ({ default: m.ActiveProjectContextBridge })));
const ToastHost = lazy(() => import("@/shared/components/toast-host").then((m) => ({ default: m.ToastHost })));
const GuestMigrationBridge = lazyRetry(
  () => afterPublicFirstPaint(() => import("@/domains/auth/components/guest-migration-bridge").then((m) => ({ default: m.GuestMigrationBridge }))),
  "GuestMigrationBridge",
);
const CommandPaletteHost = lazyRetry(
  () => afterPublicFirstPaint(() => import("@/shared/components/command-palette-host").then((m) => ({ default: m.CommandPaletteHost }))),
  "CommandPaletteHost",
);
const ServiceCapabilityRuntime = lazy(() => afterPublicFirstPaint(() => import("@/app/service-state/ServiceCapabilityRuntime").then((m) => ({ default: m.ServiceCapabilityRuntime }))));
const ServiceDegradedBanner = lazy(() => afterPublicFirstPaint(() => import("@/app/service-state/ServiceDegradedBanner").then((m) => ({ default: m.ServiceDegradedBanner }))));
const AmbientExperienceHost = lazy(() => afterPublicFirstPaint(() => import("@/shared/ambient/AmbientExperienceHost").then((m) => ({ default: m.AmbientExperienceHost }))));
const loadPwaShowcase = () => import("@/shared/pwa/PwaInstallShowcaseHost").then((m) => ({ default: m.PwaInstallShowcaseHost }));
const PwaInstallShowcaseHost = lazy(() => afterPublicFirstPaint(loadPwaShowcase));
const StudioPwaFileNotice = lazy(() => import("@/domains/creator/studio-shell/StudioPwaFileOpenNotice"));
const PwaConnectionPulse = lazy(() => afterPublicFirstPaint(() => import("@/shared/pwa/PwaConnectionPulse").then((m) => ({ default: m.PwaConnectionPulse }))));
const RouteEnterMotion = lazy(() => afterPublicFirstPaint(() => import("./RouteEnterMotion").then((m) => ({ default: m.RouteEnterMotion }))));
const GlobalNoticeBudgetBridge = lazy(() => afterPublicFirstPaint(() => import("@/shared/components/site-experience/GlobalNoticeBudgetBridge").then((m) => ({ default: m.GlobalNoticeBudgetBridge }))));
const SiteConnectionNotice = lazy(() => afterPublicFirstPaint(() => import("@/shared/components/site-experience/SiteConnectionNotice").then((m) => ({ default: m.SiteConnectionNotice }))));

const STUDIO_PROJECT_LIBRARY_STORAGE_KEY = "toonspectrum:studio-project-library:v1";
const PROJECT_LIBRARY_EVENT = "toonspectrum:studio-project-library-updated";
function hasActiveProjectBridgeHint(pathname: string, search: string): boolean {
  if (activeProjectIdFromLocation(pathname, search)) return true;
  if (typeof window === "undefined") return false;
  try { return Boolean(readActiveProjectContext(window.sessionStorage) || (window.localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)?.length ?? 0) > 2); }
  catch { return false; }
}
function DeferredStoreSync() {
  const authenticated = useSession().status === "authenticated";
  const [paintReady, setPaintReady] = useState(false);
  useEffect(() => {
    if (authenticated || paintReady) return;
    let alive = true;
    void afterPublicFirstPaint(() => Promise.resolve()).then(() => { if (alive) setPaintReady(true); });
    return () => { alive = false; };
  }, [authenticated, paintReady]);
  if (!authenticated && !paintReady) return null;
  return <Suspense fallback={null}><StoreSync /></Suspense>;
}
function DeferredActiveProjectContextBridge({ pathname, search }: { readonly pathname: string; readonly search: string }) {
  const authenticated = useSession().status === "authenticated";
  const [on, setOn] = useState(() => hasActiveProjectBridgeHint(pathname, search));
  useEffect(() => {
    if (on) return;
    const sync = () => { if (authenticated || hasActiveProjectBridgeHint(pathname, search)) setOn(true); };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(PROJECT_LIBRARY_EVENT, sync);
    return () => { window.removeEventListener("storage", sync); window.removeEventListener(PROJECT_LIBRARY_EVENT, sync); };
  }, [on, authenticated, pathname, search]);
  return on ? <Suspense fallback={null}><ActiveProjectContextBridge /></Suspense> : null;
}

const PWA_SHOWCASE_EVENT = "toonstudio:open-install-showcase";
function DeferredStudioPwaInstallShowcase({ studioEditor }: { readonly studioEditor: boolean }) {
  const [mounted, setMounted] = useState(!studioEditor);
  const [Host, setHost] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (!studioEditor) { setMounted(true); return; }
    if (mounted || Host || typeof window === "undefined") return;
    let alive = true;
    const onOpen = () => void loadPwaShowcase().then(
      (m) => { if (alive) setHost(() => m.default); },
      () => { if (alive) window.addEventListener(PWA_SHOWCASE_EVENT, onOpen, { once: true }); },
    );
    window.addEventListener(PWA_SHOWCASE_EVENT, onOpen, { once: true });
    return () => { alive = false; window.removeEventListener(PWA_SHOWCASE_EVENT, onOpen); };
  }, [Host, mounted, studioEditor]);
  useEffect(() => { if (!mounted && Host) window.dispatchEvent(new CustomEvent(PWA_SHOWCASE_EVENT)); }, [Host, mounted]);
  if (mounted) return <Suspense fallback={null}><PwaInstallShowcaseHost /></Suspense>;
  return Host ? <Host /> : null;
}

/** 공개 셸 본문 맨 위의 알림 한 줄 자리(첫 방문 베타 안내). 작업공간은 자기 본문 칸에 따로 둔다. */
const registerShellNoticeSlot = (element: HTMLDivElement | null) => setTopNoticeSlot("shell", element);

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
    let cancelled = false;
    void import("./creator-continuity-runtime-entry").then((mod) => {
      if (!cancelled) mod.recordCreatorDestination(pathname, search);
    }).catch(() => {});
    recordSiteRouteVisit(pathname);
    const projectId = activeProjectIdFromLocation(pathname, search);
    if (projectId && typeof window !== "undefined") {
      writeActiveProjectContext(window.sessionStorage, projectId);
    }
    return () => {
      cancelled = true;
      void import("@/shared/runtime/intelligent-resource-cache")
        .then((mod) => {
          mod.getSharedResourceCache().releaseScope(`route:${pathname}`);
        })
        .catch(() => {
          // 선택적 캐시 스코프 해제 실패는 라우트 전환·종료를 막지 않는다.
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

const TOOLTIP_LAYER_MOUNTED_EVENT = "toonstudio:tooltip-layer-mounted";
const TOOLTIP_REPLAY_KEYBOARD_KEY = Symbol.for("toonstudio.tooltipReplayKeyboard");

type PendingTooltipTrigger =
  | { readonly type: "pointerover"; readonly target: HTMLElement; readonly pointerType: string }
  | { readonly type: "focusin"; readonly target: HTMLElement; readonly keyboard: boolean };

function matchesFocusVisibleSafe(element: HTMLElement): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return false;
  }
}

function DeferredTooltipLayer({ studioEditor }: { readonly studioEditor: boolean }) {
  const [ready, setReady] = useState(!studioEditor);
  const pendingRef = useRef<PendingTooltipTrigger | null>(null);
  const replayedRef = useRef(false);
  const sawKeyboardRef = useRef(false);

  useEffect(() => {
    const clearIfStale = (event: Event) => {
      const pending = pendingRef.current;
      if (!pending || !(event.target instanceof Node)) return;
      if (pending.target === event.target || pending.target.contains(event.target)) {
        const related = (event as PointerEvent | FocusEvent).relatedTarget;
        if (related instanceof Node && pending.target.contains(related)) return;
        pendingRef.current = null;
      }
    };
    const clearOnPointerDown = () => { pendingRef.current = null; };
    const replay = () => {
      if (replayedRef.current) return;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (!pending || !pending.target.isConnected) return;
      replayedRef.current = true;
      if (pending.type === "pointerover") {
        const synthetic = typeof PointerEvent === "function"
          ? new PointerEvent("pointerover", { bubbles: true, cancelable: false, pointerType: pending.pointerType })
          : new MouseEvent("pointerover", { bubbles: true, cancelable: false });
        pending.target.dispatchEvent(synthetic);
        return;
      }
      if (document.activeElement !== pending.target) return;
      const synthetic = typeof FocusEvent === "function"
        ? new FocusEvent("focusin", { bubbles: true })
        : new Event("focusin", { bubbles: true });
      if (pending.keyboard) {
        (synthetic as unknown as Record<symbol, boolean>)[TOOLTIP_REPLAY_KEYBOARD_KEY] = true;
      }
      pending.target.dispatchEvent(synthetic);
    };
    const passiveCapture = { capture: true, passive: true } as const;
    window.addEventListener("pointerout", clearIfStale, passiveCapture);
    window.addEventListener("focusout", clearIfStale, true);
    window.addEventListener("pointerdown", clearOnPointerDown, passiveCapture);
    window.addEventListener(TOOLTIP_LAYER_MOUNTED_EVENT, replay);
    return () => {
      window.removeEventListener("pointerout", clearIfStale, passiveCapture);
      window.removeEventListener("focusout", clearIfStale, true);
      window.removeEventListener("pointerdown", clearOnPointerDown, passiveCapture);
      window.removeEventListener(TOOLTIP_LAYER_MOUNTED_EVENT, replay);
    };
  }, []);

  useEffect(() => {
    if (ready) return;
    const onKeyDown = () => { sawKeyboardRef.current = true; };
    const onPointerDown = () => { sawKeyboardRef.current = false; };
    const onPointerOver = (event: Event) => {
      const pointerEvent = event as PointerEvent;
      if (pointerEvent.pointerType === "touch") return;
      if (event.target instanceof HTMLElement) {
        pendingRef.current = {
          type: "pointerover",
          target: event.target,
          pointerType: pointerEvent.pointerType || "mouse",
        };
      }
      setReady(true);
    };
    const onFocusIn = (event: Event) => {
      if (event.target instanceof HTMLElement) {
        pendingRef.current = {
          type: "focusin",
          target: event.target,
          keyboard: sawKeyboardRef.current || matchesFocusVisibleSafe(event.target),
        };
      }
      setReady(true);
    };
    const passiveCapture = { capture: true, passive: true } as const;
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, passiveCapture);
    window.addEventListener("pointerover", onPointerOver, passiveCapture);
    window.addEventListener("focusin", onFocusIn, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, passiveCapture);
      window.removeEventListener("pointerover", onPointerOver, passiveCapture);
      window.removeEventListener("focusin", onFocusIn, true);
    };
  }, [ready]);

  if (!ready) return null;
  return <Suspense fallback={null}><AccessibleTooltipLayer /></Suspense>;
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

/** 보호 화면에는 팔레트가 없다. 머리의 검색 단추는 검색 화면으로 보낸다. */
function ProtectedSearchRedirect() {
  const requested = useUi((state) => state.commandPaletteOpen);
  const setOpen = useUi((state) => state.setCommandPaletteOpen);
  const navigate = useNavigate();
  useEffect(() => {
    if (!requested) return;
    setOpen(false);
    navigate("/search");
  }, [navigate, requested, setOpen]);
  return null;
}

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
      protectedCampus: protectedCampus && protectedCampusOmitsChrome(campus.routeId, search),
      compactWatchViewport,
    });
  const { immersiveVirtualHome, immersiveVirtualProject, immersiveReader, immersiveWatch, immersiveVirtualExperience } = shellChrome;
  const enhancedSite =
    Boolean(header)
    && supportsSiteExperience(pathname)
    && !protectedCampus
    && !immersiveVirtualExperience;
  // 날씨·계절 배경: 몰입형 작업 화면과 작업 집중 경로(편집기·3D·제작 보드·발표·영상·관리자)에서는 끈다.
  const ambientBackdrop = !immersiveVirtualExperience && isAmbientRouteAllowed(pathname);
  const accountSlot = useMemo(() => <AuthMenuShell />, []);
  const appRouter = useMemo(() => <AppRouter />, []);
  const activeCampus = immersiveReader || immersiveWatch ? null : campus;
  const activeTaskRoute = immersiveReader || immersiveWatch ? null : taskRoute;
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
      <DeferredTooltipLayer studioEditor={studioEditor} />
      <DeferredStoreSync />
      <Suspense fallback={null}><GuestMigrationBridge /></Suspense>
      <AccountNudgeHost />
      <AuthModalRequestHost />
      {pwaInstallPromptAllowed ? (
        <DeferredStudioPwaInstallShowcase studioEditor={studioEditor} />
      ) : null}
      <Suspense fallback={null}><PwaConnectionPulse /></Suspense>
      <Suspense fallback={null}><GlobalNoticeBudgetBridge /></Suspense>
      <Suspense fallback={null}>{typeof window !== "undefined" && "launchQueue" in window && <StudioPwaFileNotice />}</Suspense>
      {showGlobalOverlays && !immersiveVirtualExperience && isCreatorOnboardingEntry(pathname, search) ? (
        <Suspense fallback={null}><CreatorAdaptiveOnboardingGate /></Suspense>
      ) : null}
      <RouteScrollRestoration />
      {!immersiveVirtualExperience && !immersiveReader ? <Suspense fallback={null}><RouteEnterMotion enabled /></Suspense> : null}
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
        <main
          id="main-content"
          tabIndex={-1}
          className={resolvedMainClassName}
          data-public-experience={
            publicCreativeRoute ? "atelier" : publicExperience || undefined
          }
          data-spectrum-domain={studioEditor || protectedCampus ? undefined : shellDomain(normalizedPath)}
        >
          <div ref={registerShellNoticeSlot} className="site-notice-slot" />
          {publicCreativeRoute && supportsActiveProjectBridge(pathname) ? (
            <DeferredActiveProjectContextBridge pathname={pathname} search={search} />
          ) : null}
          <WorkspaceAccountContext.Provider value={accountSlot}>
            {activeCampus || activeTaskRoute ? (
              <Suspense fallback={null}>
                <SpatialCampusFrame binding={activeCampus} route={activeTaskRoute}>
                  {appRouter}
                </SpatialCampusFrame>
              </Suspense>
            ) : (
              appRouter
            )}
          </WorkspaceAccountContext.Provider>
        </main>
        {immersiveVirtualExperience ? null : footer}
        {showCommandPalette && !protectedCampus ? (
          <Suspense fallback={null}><CommandPaletteHost /></Suspense>
        ) : null}
        {protectedCampus && !immersiveVirtualExperience ? <ProtectedSearchRedirect /> : null}
        {showGlobalOverlays && !protectedCampus ? <DeferredGlobalOverlays /> : null}
        {immersiveVirtualExperience ? null : floatingControls}
        {immersiveVirtualExperience ? null : chromeOverlay}
      </SiteExperienceFrame>
    </AuthSessionProvider>
  );
}

export default AppShell;
