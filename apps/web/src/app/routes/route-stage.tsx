import { AlertTriangle, Home, RefreshCw, Rows3 } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type AnimationEvent, type ReactNode } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import { resolveSiteRouteMetadata } from "@/shared/lib/site-route-metadata";
import { inspectRouteContent, routeStageTimeoutMs, type RouteContentSource, type RouteContentState } from "./route-stage-content";
import { resolveRouteStageDesign } from "./route-stage-design";

import { allowStudioProgrammaticReload } from "@/shared/lib/programmatic-reload";
import { resolveStudioRoute } from "@/domains/creator/studio-router/studio-route-manifest";
import { resolvePageIntroMotif } from "@/shared/ambient/page-intro-motif";
import {
  isStudioRoutePathname,
  studioRouteStageKey,
} from "@/domains/creator/project/workspace-route";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  translateCurrentStaticSourceText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const PageIntroMotif = lazyRetry(
  () => import("@/shared/ambient/PageIntroMotif").then((mod) => ({ default: mod.PageIntroMotif })),
  "PageIntroMotif",
);

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("route-stage", ko, en);

interface RouteStageProps {
  pathname: string;
  search: string;
  accessibleTitle: string;
  children: ReactNode;
}

/**
 * Route transitions own three cross-page guarantees: animation cleanup, a single fallback heading
 * when a page forgot one, and a recovery path when a successful navigation renders no usable UI.
 */
export function RouteStage({ pathname, search, accessibleTitle, children }: RouteStageProps) {
  useBilingualI18nRevision();
  const [settled, setSettled] = useState(false);
  const [needsHeading, setNeedsHeading] = useState(true);
  const [routeState, setRouteState] = useState<RouteContentState | "stalled">("pending");
  const [readinessSource, setReadinessSource] = useState<RouteContentSource>("none");
  const stageRef = useRef<HTMLDivElement>(null);


  const location = { pathname, search };
  const routeMetadata = resolveSiteRouteMetadata(`${pathname}${search}`);
  const studioResolution = isStudioRoutePathname(pathname)
    ? resolveStudioRoute(location)
    : null;
  const routeDesign = resolveRouteStageDesign(`${pathname}${search}`, studioResolution);
  const instantEditorEntry = studioResolution?.kind === "editor"
    || studioResolution?.kind === "publish";
  const surfaceIdentity = studioResolution && studioResolution.kind !== "invalid"
    ? studioResolution.kind
    : undefined;
  const instantAdminEntry = pathname === "/admin" || pathname.startsWith("/admin/");
  // 입력 양식의 첫 프레임은 저대비 페이드나 흐림 없이 바로 읽을 수 있어야 한다.
  const instantCreateEntry = pathname === "/studio/new" || pathname === "/studio/new/";
  const instantEntry = instantEditorEntry || instantAdminEntry || instantCreateEntry;
  const stageKey = studioResolution?.lifecycleKey ?? studioRouteStageKey(location);

  useLayoutEffect(() => {
    const root = stageRef.current;
    if (!root) return;
    let frame = 0;
    const syncHeading = () => {
      frame = 0;
      const realHeadings = root.querySelectorAll("h1:not([data-route-semantic-heading])");
      const missing = realHeadings.length === 0;
      setNeedsHeading((current) => (current === missing ? current : missing));
      if (import.meta.env.DEV && realHeadings.length > 1) {
        console.warn(`[route semantics] ${pathname} rendered ${realHeadings.length} h1 elements.`);
      }
    };
    const scheduleHeading = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(syncHeading);
    };
    syncHeading();
    const observer = new MutationObserver(scheduleHeading);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [pathname, stageKey]);

  useEffect(() => {
    const root = stageRef.current;
    if (!root) return;
    setRouteState("pending");
    setReadinessSource("none");
    const delay = routeStageTimeoutMs(pathname);
    let observer: MutationObserver | null = null;
    let frame = 0;
    const inspect = () => {
      frame = 0;
      const inspection = inspectRouteContent(root);
      if (inspection.state === "pending" || inspection.state === "empty") return null;
      setRouteState(inspection.state);
      setReadinessSource(inspection.source);
      if (inspection.source === "explicit") {
        observer?.disconnect();
      }
      return inspection;
    };
    const scheduleInspect = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        inspect();
      });
    };
    const initialInspection = inspect();
    const timeoutId = initialInspection
      ? 0
      : window.setTimeout(() => {
          if (!inspect()) setRouteState("stalled");
        }, delay);
    if (!initialInspection || initialInspection.source !== "explicit") {
      observer = new MutationObserver(scheduleInspect);
      observer.observe(root, { childList: true, subtree: true });
    }
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      if (timeoutId !== 0) window.clearTimeout(timeoutId);
      observer?.disconnect();
    };
  }, [pathname, search, stageKey]);

  const onAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.animationName === "route-stage-in") setSettled(true);
  };
  const reload = () => {
    allowStudioProgrammaticReload();
    window.location.reload();
  };

  return (
    <div
      ref={stageRef}
      key={stageKey}
      data-route-stage-key={stageKey}
      data-route-state={routeState === "empty" ? translateCurrentStaticSourceText("app.routes.route.stage", "en", "pending") : routeState}
      data-route-readiness-source={readinessSource}
      data-route-surface-identity={surfaceIdentity}
      data-theme-contract="unified"
      data-route-product={routeMetadata.product}
      data-route-purpose={routeMetadata.purpose}
      data-route-maturity={routeMetadata.maturity}
      data-site-domain={routeDesign.domain}
      data-site-artwork={routeDesign.artwork}
      data-site-tone={routeDesign.tone}
      data-site-art-placement={routeDesign.artPlacement}
      aria-busy={routeState === "pending" || routeState === "empty"}
      className={cn(
        "route-stage",
        (settled || instantEntry) && "route-stage--settled",
        instantEntry && "route-stage--instant",
      )}
      onAnimationEnd={onAnimationEnd}
    >
      {needsHeading ? (
        <>
          <h1 className="sr-only" data-route-semantic-heading="">{accessibleTitle}</h1>
          <p className="sr-only" data-route-semantic-heading="">
            {formatI18nTemplate(String(bi("{value0} 화면이에요. 도구와 상태 안내를 준비하는 동안 현재 주소와 작업 흐름은 그대로 유지돼요.", "{value0} page. The current address and work context remain available while tools and status information load.")), { value0: accessibleTitle })}
          </p>
        </>
      ) : null}
      {routeState === "stalled" ? (
        <section
          data-route-recovery=""
          role="alert"
          className="mx-auto my-6 w-[min(92%,46rem)] rounded-2xl border border-line-strong bg-card p-5 sm:p-6"
          aria-labelledby="route-recovery-title"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} aria-hidden="true" className="mt-1 shrink-0 text-warn" />
            <div className="min-w-0">
              <h2 id="route-recovery-title" className="font-display text-lg font-bold text-fg">
                {bi("화면 표시가 예상보다 오래 걸리고 있어요.", "This page is taking longer than expected.")}
              </h2>
              {/* 내부 주소 대신 화면 이름을 보인다. 이름이 주소 꼴이면 문장만 남긴다. */}
              {accessibleTitle && !accessibleTitle.startsWith("/") ? (
                <p data-route-recovery-screen="" className="mt-1 text-sm font-semibold text-fg-2 [word-break:keep-all]">{accessibleTitle}</p>
              ) : null}
              <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
                {bi("조금 더 기다리거나 다시 불러와 주세요. 계속되면 전체 메뉴에서 다른 화면으로 갈 수 있어요.", "Keep waiting or reload the page. If it keeps happening, choose another page from the directory.")}
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => setRouteState("pending")} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 py-2 text-sm font-bold text-fg-2 hover:text-accent">
              <RefreshCw size={16} aria-hidden="true" />{bi("계속 기다리기", "Keep waiting")}
            </button>
            <button type="button" onClick={reload} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-fg bg-fg px-4 py-2 text-sm font-bold text-canvas">
              <RefreshCw size={16} aria-hidden="true" />{bi("다시 불러오기", "Reload")}
            </button>
            <a href="/sitemap" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 py-2 text-sm font-bold text-fg-2 hover:text-accent">
              <Rows3 size={16} aria-hidden="true" />{bi("전체 메뉴", "Directory")}
            </a>
            <a href="/" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-fg-3 hover:text-fg">
              <Home size={16} aria-hidden="true" />{bi("홈", "Home")}
            </a>
          </div>
        </section>
      ) : null}
      {children}
      {resolvePageIntroMotif(pathname) ? (
        <Suspense fallback={null}>
          <PageIntroMotif pathname={pathname} />
        </Suspense>
      ) : null}
    </div>
  );
}
