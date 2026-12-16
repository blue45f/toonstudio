import {
  createContext,
  forwardRef,
  useContext,
  useMemo,
  type AnchorHTMLAttributes,
  type FocusEventHandler,
  type MouseEventHandler,
  type ReactNode,
} from "react";
import {
  Link as RouterLink,
  useLocation,
  useResolvedPath,
  type LinkProps as RouterLinkProps,
} from "react-router-dom";

import { preloadRouteChunkForHref } from "@/shared/lib/route-chunk-preload";

const CATALOG_ORIGIN_RE =
  /^\/(?:discover|explore|ranking|calendar|search|library|recommend|random|compare|tags|authors|insights|news|my)(?:[/?]|$)|^\/author\//u;

function writeCatalogTitleReturnHint(targetPathname: string, currentLocation: string): void {
  if (!targetPathname.startsWith("/title/")) return;
  const rawSlug = targetPathname.slice(7);
  if (!rawSlug || rawSlug.includes("/") || currentLocation.startsWith("//") || currentLocation.includes("\\")) return;
  if (!CATALOG_ORIGIN_RE.test(currentLocation)) return;
  let slug: string;
  try {
    slug = decodeURIComponent(rawSlug);
  } catch {
    slug = rawSlug;
  }
  try {
    window.sessionStorage?.setItem(`toonstudio:catalog-return:${slug}`, currentLocation);
  } catch {
    // 스토리지 제한 환경에서는 아래 지연 로드 메모리 맵으로만 복귀 경로를 유지한다.
  }
  void import("./catalog-return-context").then(({ rememberCatalogReturnContextFromNavigation }) => {
    rememberCatalogReturnContextFromNavigation(targetPathname, currentLocation);
  });
}

type Href =
  | string
  | {
      pathname?: string;
      query?: Record<string, string | number | boolean | null | undefined>;
    };

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: Href;
  replace?: boolean;
  scroll?: boolean;
  /**
   * 무거운 진입 청크 의도 시점 미리 받기. 기본값은 켜짐이다 — 호버·포커스에서
   * 매핑된 진입 청크를 미리 받는다. `false`면 받지 않는다.
   * (route-chunk-preload: 매핑·데이터 절약·저속 연결 규칙은 그 모듈이 소유한다.)
   */
  prefetch?: boolean;
  /** 실험: 지원 브라우저에서 이 이동을 View Transition으로 감싼다 (미지원이면 일반 이동). */
  viewTransition?: boolean;
};

export type PreservedLinkQueryParams = Readonly<Record<string, string>>;

const PreservedLinkQueryContext = createContext<PreservedLinkQueryParams>({});

export function PreserveLinkQueryParams({ params, children }: { readonly params: PreservedLinkQueryParams; readonly children: ReactNode }) {
  const sig = JSON.stringify(Object.entries(params).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const stableParams = useMemo<PreservedLinkQueryParams>(() => Object.freeze(Object.fromEntries(JSON.parse(sig) as [string, string][])), [sig]);
  return <PreservedLinkQueryContext.Provider value={stableParams}>{children}</PreservedLinkQueryContext.Provider>;
}

function hrefToString(href: Href): string {
  if (typeof href === "string") return href;
  const pathname = href.pathname ?? "/";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(href.query ?? {})) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

function isExternalHref(href: string): boolean {
  return /^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith("//");
}

function isStudioPathname(pathname: string): boolean {
  return pathname === "/studio" || pathname.startsWith("/studio/");
}

// Only internal links require router context; external/target anchors remain usable without it.
const InternalRouterLink = forwardRef<HTMLAnchorElement, RouterLinkProps>(function InternalRouterLink(
  { to, onClick, ...props },
  ref,
) {
  const current = useLocation();
  const resolved = useResolvedPath(to);
  const reloadDocument = isStudioPathname(current.pathname) !== isStudioPathname(resolved.pathname);
  const handleClick: MouseEventHandler<HTMLAnchorElement> = (event) => {
    if (!event.defaultPrevented && !isStudioPathname(current.pathname)) {
      writeCatalogTitleReturnHint(resolved.pathname, `${current.pathname}${current.search}`);
    }
    onClick?.(event);
  };
  // Native default navigation runs after user and ancestor guards, unlike a capture redirect.
  return <RouterLink {...props} ref={ref} to={to} reloadDocument={reloadDocument} onClick={handleClick} />;
});

function appendPreservedQueryParams(
  href: string,
  preserved: PreservedLinkQueryParams,
): string {
  if (isExternalHref(href) || Object.keys(preserved).length === 0) return href;
  const hashIndex = href.indexOf("#");
  const hash = hashIndex < 0 ? "" : href.slice(hashIndex);
  const withoutHash = hashIndex < 0 ? href : href.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const pathname = queryIndex < 0 ? withoutHash : withoutHash.slice(0, queryIndex);
  const query = queryIndex < 0 ? "" : withoutHash.slice(queryIndex + 1);
  const params = new URLSearchParams(query);
  for (const [key, value] of Object.entries(preserved)) {
    if (!params.has(key)) params.set(key, value);
  }
  const serialized = params.toString();
  return `${pathname}${serialized ? `?${serialized}` : ""}${hash}`;
}

const Link = forwardRef<HTMLAnchorElement, LinkProps>(function LinkCompat(
  { href, replace, ...props },
  ref,
) {
  const preserved = useContext(PreservedLinkQueryContext);
  const to = appendPreservedQueryParams(hrefToString(href), preserved);
  const { prefetch, scroll: _scroll, viewTransition, onMouseEnter, onFocus, ...linkProps } = props;
  const replaceFlag = Boolean(replace);
  const skipPreload = prefetch === false ? "" : undefined;
  // 의도 신호(호버·포커스)에서만 미리 받는다. 호출부가 건 핸들러는 그대로 부른다.
  const handleMouseEnter: MouseEventHandler<HTMLAnchorElement> = (event) => {
    if (prefetch !== false) preloadRouteChunkForHref(to);
    onMouseEnter?.(event);
  };
  const handleFocus: FocusEventHandler<HTMLAnchorElement> = (event) => {
    if (prefetch !== false) preloadRouteChunkForHref(to);
    onFocus?.(event);
  };
  if (isExternalHref(to) || linkProps.target) {
    // 제네릭 Link 래퍼 — 콘텐츠(children)는 호출부가 linkProps에 담아 전달한다.
    // eslint-disable-next-line jsx-a11y/anchor-has-content
    return <a ref={ref} href={to} data-skip-route-preload={skipPreload} onMouseEnter={handleMouseEnter} onFocus={handleFocus} {...linkProps} />;
  }
  return (
    <InternalRouterLink
      ref={ref}
      to={to}
      replace={replaceFlag}
      data-skip-route-preload={skipPreload}
      viewTransition={viewTransition}
      onMouseEnter={handleMouseEnter}
      onFocus={handleFocus}
      {...linkProps}
    />
  );
});

export default Link;
