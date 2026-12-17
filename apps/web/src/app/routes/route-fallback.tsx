import { Clock3, WifiOff } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { LoadingState } from "@/shared/components/LoadingState";
import { RouteSilhouetteSkeleton, type RouteSilhouetteFamily } from "@/shared/components/route-silhouette";
import { resolveStudioRoute } from "@/domains/creator/studio-router/studio-route-manifest";
import { isStudioRoutePathname } from "@/domains/creator/project/workspace-route";
import { defineBilingualText, translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { resolveSiteRouteExperience } from "@/shared/lib/site-route-experience";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

const SILHOUETTE_EXACT: Record<string, RouteSilhouetteFamily> = {
  "/": "site-home", "/home": "studio-home", "/create": "create", "/studio/new": "create-wizard",
  "/studio/poser": "poser", "/pricing": "pricing", "/market": "market", "/ranking": "catalog-rank",
  "/discover": "catalog-grid", "/search": "catalog-grid", "/library": "catalog-grid",
  "/explore": "catalog-grid", "/recommend": "catalog-grid",
};

function routeSilhouetteFamily(pathname: string): RouteSilhouetteFamily | null {
  const path = trimTrailingSlashes(pathname) || "/";
  if (SILHOUETTE_EXACT[path]) return SILHOUETTE_EXACT[path];
  if (path === "/studio/space" || /^\/studio\/p\/[^/]+\/space(?:\/.*)?$/u.test(path)) return "virtual-space";
  if (path === "/community" || path.startsWith("/community/")) return "community";
  if (isStudioRoutePathname(path) && resolveStudioRoute({ pathname: path, search: "" }).kind === "editor") return "editor";
  if (path === "/learn" || path.startsWith("/learn/")) return "learn";
  if (path === "/fortune" || path.startsWith("/fortune/")) return "fortune";
  return null;
}

const rf = (k: string, ko: string, en: string) => defineBilingualText("routeFallback", k, ko, en);
const C = {
  load: rf("loadingPage", "화면 불러오기", "Loading page"),
  rev: rf("recoveryRevision", "저장된 버전과 검토 상태를 확인한 뒤 화면을 열어요.", "Checking saved versions and review state before opening the page."),
  draft: rf("recoveryDraft", "작성 중인 초안과 복구 상태를 확인하고 있어요.", "Checking the draft and recovery state."),
  recent: rf("recoveryRecent", "마지막으로 작업한 위치를 확인하고 있어요.", "Finding the last workspace you used."),
  prep: rf("preparingComponents", "화면을 준비하고 있어요.", "Preparing the page components."),
  waitNet: rf("waitingConnection", "인터넷 연결을 기다리고 있어요.", "Waiting for your connection."),
  prepTask: rf("preparingTaskState", "이 작업에 필요한 상태를 준비하고 있어요.", "Preparing the state required for this task."),
  s0: rf("stageLoading", "화면 불러오는 중이에요.", "Loading the page."),
  s1: rf("stagePreparing", "화면 요소를 준비하고 있어요.", "Preparing the page elements."),
  s2: rf("stageWaiting", "연결이 느려 화면을 여는 데 시간이 걸리고 있어요.", "The connection is slow, so this page is taking a while to open."),
  keep: rf("keepOpen", "이 화면을 닫지 마세요. 연결이 돌아오면 저장과 복구 상태를 다시 확인해요.", "Keep this page open. Save and recovery state will be checked after reconnection."),
  cont: rf("continueWhenOnline", "연결이 돌아오면 화면을 다시 불러와요.", "Loading can continue when the connection returns."),
  browse: rf("browseMeanwhile", "기다리는 동안 다른 경로를 둘러보세요.", "Browse other pages while you wait."),
  recheck: rf("recheckConnection", "연결 다시 확인", "Check connection again"),
  offDraw: rf("openOfflineDraw", "오프라인 그림판 열기", "Open offline sketchpad"),
  stillOff: rf("stillOffline", "아직 연결되지 않았어요. 연결이 돌아오면 자동으로 이어가요.", "Still offline. Loading will continue once you reconnect."),
} as const;

const QUICK_LINKS = [
  ["/", "홈", "Home"], ["/discover", "작품 탐색", "Discover"], ["/studio", "스튜디오", "Studio"],
  ["/search", "검색", "Search"], ["/help", "도움말", "Help"],
] as const;

const BTN = "inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

export function RouteFallback({ accessibleTitle }: { readonly accessibleTitle?: string }) {
  const t = useT();
  const { pathname, search } = useLocation();
  const exp = useMemo(() => resolveSiteRouteExperience(`${pathname}${search}`), [pathname, search]);
  const [delayed, setDelayed] = useState(false);
  const [stage, setStage] = useState(0);
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  const [retryOff, setRetryOff] = useState(false);

  useEffect(() => {
    const timers = [
      window.setTimeout(() => setDelayed(true), 4_500),
      window.setTimeout(() => setStage(1), 2_500),
      window.setTimeout(() => setStage(2), 5_000),
    ];
    const sync = () => {
      const next = !navigator.onLine;
      setOffline(next);
      if (!next) setRetryOff(false);
    };
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const recheck = () => {
    const next = typeof navigator !== "undefined" && !navigator.onLine;
    setOffline(next);
    setRetryOff(next);
  };

  const silhouette = routeSilhouetteFamily(pathname);
  const stageMsg = t(stage === 2 ? C.s2 : stage === 1 ? C.s1 : C.s0);
  const recoveryMsg = t(
    exp.recoveryPolicy === "restore-revision" ? C.rev
      : exp.recoveryPolicy === "preserve-draft" ? C.draft
        : exp.recoveryPolicy === "resume-recent" ? C.recent : C.prep,
  );

  return (
    <div data-route-loading-fallback="" className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6 [word-break:keep-all]">
      <h1 className="sr-only">{accessibleTitle?.trim() || t(C.load)}</h1>
      <p className="sr-only">{t(exp.pagePurpose)}</p>
      {silhouette ? <RouteSilhouetteSkeleton family={silhouette} label={t("common.loading")} /> : <LoadingState variant="cards" label={t("common.loading")} />}
      <p className="mt-5 text-center text-sm leading-6 text-fg-2" aria-live="polite">{stageMsg}</p>
      {delayed ? (
        <div className="mt-6 flex min-w-0 items-start gap-3 rounded-2xl border border-line bg-panel/75 p-4 text-sm text-fg-2" role="status" aria-live="polite">
          {offline ? <WifiOff size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" /> : <Clock3 size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />}
          <div className="min-w-0">
            <strong className="block break-words text-fg">{t(offline ? C.waitNet : C.prepTask)}</strong>
            <p className="mt-1 break-words leading-6">{offline ? t(exp.saveTrustRequired ? C.keep : C.cont) : recoveryMsg}</p>
            <p className="mt-2 break-words text-xs text-fg-3">{t(exp.pagePurpose)}</p>
            <div className="mt-3 border-t border-line/60 pt-3">
              {offline ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={recheck} className={`${BTN} bg-accent text-on-accent border-accent hover:text-on-accent hover:opacity-90`}>{t(C.recheck)}</button>
                    <a href="/offline-draw/" className={BTN}>{t(C.offDraw)}</a>
                  </div>
                  {retryOff ? <p className="mt-2 text-xs text-fg-2">{t(C.stillOff)}</p> : null}
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold text-fg-2">{t(C.browse)}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {QUICK_LINKS.map(([href, ko, en]) => (
                      <a key={href} href={href} className={BTN}>{translateBilingualValueForActiveLocale("routeFallback", ko, en)}</a>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
