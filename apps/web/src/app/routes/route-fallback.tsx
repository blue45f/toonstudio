import { Clock3, WifiOff } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { LoadingState } from "@/shared/components/LoadingState";

import {
  RouteSilhouetteSkeleton,
  type RouteSilhouetteFamily,
} from "@/shared/components/route-silhouette";

import { resolveStudioRoute } from "@/domains/creator/studio-router/studio-route-manifest";
import { isStudioRoutePathname } from "@/domains/creator/studio-workspace-route";

import {
  defineBilingualText,
  translateBilingualValueForActiveLocale,
} from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { resolveSiteRouteExperience } from "@/shared/lib/site-route-experience";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

/**
 * 경로가 속한 실루엣 화면군. 어느 군에도 속하지 않으면 null(일반 카드 스켈레톤 유지).
 * 매핑은 "첫 화면 골격이 같은가"가 기준이다 — 본문이 목록형이라도 상세·도구 화면처럼
 * 골격이 다른 하위 경로는 군에 넣지 않는다. 규격과 역할 경계는
 * shared/components/route-silhouette.tsx 머리말이 정본이다.
 */
function routeSilhouetteFamily(pathname: string): RouteSilhouetteFamily | null {
  const path = trimTrailingSlashes(pathname) || "/";
  if (path === "/studio/space" || /^\/studio\/p\/[^/]+\/space(?:\/.*)?$/u.test(path)) {
    return "virtual-space";
  }
  // 명시 경로는 스튜디오 라우트 해석보다 먼저 본다 — /studio/poser는 편집기
  // 표면 패턴에도 걸리지만 실제 페이지는 포저 단독 진입이라 poser 실루엣이 맞다.
  if (path === "/create") return "create";
  if (path === "/studio/new") return "create-wizard";
  if (path === "/studio/poser") return "poser";
  if (path === "/pricing") return "pricing";
  if (path === "/community" || path.startsWith("/community/")) return "community";
  if (isStudioRoutePathname(path) && resolveStudioRoute({ pathname: path, search: "" }).kind === "editor") {
    return "editor";
  }
  if (path === "/home") return "studio-home";
  if (path === "/learn" || path.startsWith("/learn/")) return "learn";
  if (path === "/") return "site-home";
  if (path === "/market") return "market";
  if (path === "/fortune" || path.startsWith("/fortune/")) return "fortune";
  if (path === "/ranking") return "catalog-rank";
  if (
    path === "/discover"
    || path === "/search"
    || path === "/library"
    || path === "/explore"
    || path === "/recommend"
  ) {
    return "catalog-grid";
  }
  return null;
}


const COPY = {
  loadingPage: defineBilingualText("routeFallback", "loadingPage", "화면 불러오기", "Loading page"),
  recoveryRevision: defineBilingualText(
    "routeFallback",
    "recoveryRevision",
    "저장된 버전과 검토 상태를 확인한 뒤 화면을 열어요.",
    "Checking saved versions and review state before opening the page.",
  ),
  recoveryDraft: defineBilingualText(
    "routeFallback",
    "recoveryDraft",
    "작성 중인 초안과 복구 상태를 확인하고 있어요.",
    "Checking the draft and recovery state.",
  ),
  recoveryRecent: defineBilingualText(
    "routeFallback",
    "recoveryRecent",
    "마지막으로 작업한 위치를 확인하고 있어요.",
    "Finding the last workspace you used.",
  ),
  preparingComponents: defineBilingualText(
    "routeFallback",
    "preparingComponents",
    "화면을 준비하고 있어요.",
    "Preparing the page components.",
  ),
  waitingConnection: defineBilingualText(
    "routeFallback",
    "waitingConnection",
    "인터넷 연결을 기다리고 있어요.",
    "Waiting for your connection.",
  ),
  preparingTaskState: defineBilingualText(
    "routeFallback",
    "preparingTaskState",
    "이 작업에 필요한 상태를 준비하고 있어요.",
    "Preparing the state required for this task.",
  ),
  stageLoading: defineBilingualText(
    "routeFallback",
    "stageLoading",
    "화면 불러오는 중이에요.",
    "Loading the page.",
  ),
  stagePreparing: defineBilingualText(
    "routeFallback",
    "stagePreparing",
    "화면 요소를 준비하고 있어요.",
    "Preparing the page elements.",
  ),
  stageWaiting: defineBilingualText(
    "routeFallback",
    "stageWaiting",
    "조금만 더 기다려 주세요 — 화면이 곧 열려요.",
    "Almost there — the page is about to open.",
  ),
  keepOpen: defineBilingualText(
    "routeFallback",
    "keepOpen",
    "이 화면을 닫지 마세요. 연결이 돌아오면 저장과 복구 상태를 다시 확인해요.",
    "Keep this page open. Save and recovery state will be checked after reconnection.",
  ),
  continueWhenOnline: defineBilingualText(
    "routeFallback",
    "continueWhenOnline",
    "연결이 돌아오면 화면을 다시 불러와요.",
    "Loading can continue when the connection returns.",
  ),
  browseMeanwhile: defineBilingualText(
    "routeFallback",
    "browseMeanwhile",
    "기다리는 동안 다른 경로를 둘러보세요.",
    "Browse other pages while you wait.",
  ),
} as const;

/** 로딩이 길어질 때 제안하는 인기 경로. 모두 등록된 canonical 경로만 사용한다. */
const QUICK_LINKS = [
  { href: "/", ko: "홈", en: "Home" },
  { href: "/discover", ko: "작품 탐색", en: "Discover" },
  { href: "/studio", ko: "스튜디오", en: "Studio" },
  { href: "/search", ko: "검색", en: "Search" },
  { href: "/help", ko: "도움말", en: "Help" },
] as const;

/**
 * Route loading fallback mirrors the eventual page structure. When a chunk or loader takes longer
 * than a normal transition, it explains what is happening instead of leaving an endless silent
 * skeleton. RouteStage owns the final recovery controls after the longer timeout.
 *
 * 경계: 이 폴백은 Suspense 경계(코드 청크·셸 준비) 전용이다. 페이지가 마운트된 뒤의
 * 데이터 로딩 표시는 페이지 내부 스켈레톤이 소유하므로, 페이지 안에서 이 폴백을
 * 다시 렌더해 이중으로 겹치지 않는다 (공용 규격: shared/components/route-silhouette.tsx).
 */
export function RouteFallback({ accessibleTitle }: { readonly accessibleTitle?: string }) {
  const t = useT();
  const { pathname, search } = useLocation();
  const experience = useMemo(
    () => resolveSiteRouteExperience(`${pathname}${search}`),
    [pathname, search],
  );
  const [delayed, setDelayed] = useState(false);
  const [stage, setStage] = useState(0);
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDelayed(true), 4_500);
    const stageOneId = window.setTimeout(() => setStage(1), 2_500);
    const stageTwoId = window.setTimeout(() => setStage(2), 5_000);
    const syncConnection = () => setOffline(!navigator.onLine);
    window.addEventListener("online", syncConnection);
    window.addEventListener("offline", syncConnection);
    return () => {
      window.clearTimeout(timeoutId);
      window.clearTimeout(stageOneId);
      window.clearTimeout(stageTwoId);
      window.removeEventListener("online", syncConnection);
      window.removeEventListener("offline", syncConnection);
    };
  }, []);

  const silhouette = routeSilhouetteFamily(pathname);
  const title = accessibleTitle?.trim() || t(COPY.loadingPage);
  const stageMessage = stage === 2
    ? t(COPY.stageWaiting)
    : stage === 1
      ? t(COPY.stagePreparing)
      : t(COPY.stageLoading);
  const recoveryMessage = experience.recoveryPolicy === "restore-revision"
    ? t(COPY.recoveryRevision)
    : experience.recoveryPolicy === "preserve-draft"
      ? t(COPY.recoveryDraft)
      : experience.recoveryPolicy === "resume-recent"
        ? t(COPY.recoveryRecent)
        : t(COPY.preparingComponents);

  return (
    <div data-route-loading-fallback="" className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6">
      <h1 className="sr-only">{title}</h1>
      <p className="sr-only">
        {t(experience.pagePurpose)}
      </p>
      {silhouette ? (
        <RouteSilhouetteSkeleton family={silhouette} label={t("common.loading")} />
      ) : (
        <LoadingState variant="cards" label={t("common.loading")} />
      )}
      <p className="mt-5 text-center text-sm leading-6 text-fg-2" aria-live="polite">
        {stageMessage}
      </p>
      {delayed ? (
        <div className="mt-6 flex min-w-0 items-start gap-3 rounded-2xl border border-line bg-panel/75 p-4 text-sm text-fg-2" role="status" aria-live="polite">
          {offline ? <WifiOff size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" /> : <Clock3 size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />}
          <div className="min-w-0">
            <strong className="block break-words text-fg">
              {t(offline ? COPY.waitingConnection : COPY.preparingTaskState)}
            </strong>
            <p className="mt-1 break-words leading-6">
              {offline
                ? t(experience.saveTrustRequired ? COPY.keepOpen : COPY.continueWhenOnline)
                : recoveryMessage}
            </p>
            <p className="mt-2 break-words text-xs text-fg-3">{t(experience.pagePurpose)}</p>
            <div className="mt-3 border-t border-line/60 pt-3">
              <p className="text-xs font-semibold text-fg-2">{t(COPY.browseMeanwhile)}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    className="inline-flex min-h-9 items-center rounded-lg border border-line-strong bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {translateBilingualValueForActiveLocale("routeFallback", link.ko, link.en)}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
