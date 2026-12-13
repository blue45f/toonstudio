import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";
import { preloadRouteChunkForHref, shouldSkipPreloadForNetwork } from "@/shared/lib/route-chunk-preload";

// 공개 화면에서는 아직 고르지 않은 제작 도구가 원화·검색 결과보다 먼저 내려오지 않게 한다.
// 새 작품을 시작한 뒤에는 기존 순서를 쓰고, 직접 가리키거나 초점을 둔 링크는 모든 화면에서 준비한다.
export function waitForRouteIntent(): boolean {
  const { pathname } = window.location;
  return isPublicCreativeRoute(pathname) && !/^\/create(?:\/|$)/iu.test(pathname);
}

/** 공개 경로에서는 사용자가 실제로 가리킨 첫 링크부터 목록과 해당 화면을 순서대로 준비한다. */
export function installRoutePreloadIntent(root: Document | HTMLElement, register: () => Promise<unknown>): () => void {
  let active = true;
  let pending: Promise<boolean> | undefined;
  const ensureRegistry = () => {
    pending ??= register().then(() => true, () => {
      // 통신이 복구되면 다음 입력에서 재시도한다. 이동 자체는 일반 링크가 맡는다.
      pending = undefined;
      return false;
    });
    return pending;
  };

  if (!waitForRouteIntent() && !shouldSkipPreloadForNetwork()) void ensureRegistry();

  const destination = (link: Element) => {
    if (link.hasAttribute("data-skip-route-preload") || link.hasAttribute("download")) return;
    const path = link.getAttribute("href")?.split(/[?#]/u, 1)[0];
    if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path === window.location.pathname) return;
    return path;
  };

  const prepare = (event: Event) => {
    if (shouldSkipPreloadForNetwork() || !(event.target instanceof Element)) return;
    const link = event.target.closest("a[href]");
    if (!link) return;
    const path = destination(link);
    if (!path) return;
    // 주소의 검색어나 해시는 화면 파일 선택에 필요하지 않다. 같은 화면은 공용 로더에서 한 번만 받는다.
    void ensureRegistry().then((ready) => {
      if (ready && active && link.isConnected && destination(link) === path) {
        preloadRouteChunkForHref(path);
      }
    });
  };
  root.addEventListener("pointerover", prepare, { passive: true });
  root.addEventListener("focusin", prepare, { passive: true });
  return () => {
    active = false;
    root.removeEventListener("pointerover", prepare);
    root.removeEventListener("focusin", prepare);
  };
}
