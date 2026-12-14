import { useEffect, useRef, type CSSProperties } from "react";
import {
  Bookmark,
  ChevronDown,
  Compass,
  Ellipsis,
  Film,
  Info,
  MessageSquare,
  Package,
  PenTool,
  type LucideIcon,
} from "lucide-react";
import { useLocation } from "react-router-dom";

import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { cn } from "@/shared/lib/utils";
import {
  resolveContextualSubNavForPath,
  resolvePageSimplicityProfile,
  type ContextualHubGroupId,
  type ContextualSubNavGroup,
  type ContextualSubNavItem,
} from "@/shared/navigation/webtoon-platform-router-ux-model";
import { resolveSiteArtCardMetaForSubNavGroup } from "./site-experience/site-art-card-meta";
import { SpectrumNavIcon, type SpectrumNavDomain } from "./icons/SpectrumNavIcon";
import { useUnderlineTrack } from "./ui/segmented-underline-track";

import "./site-contextual-subnav.css";
import "./site-experience/site-art-ui.css";

export const MAX_PRIMARY_RIBBON_ITEMS = 5;

const SUBNAV_GROUP_ACCENT_VARS: Readonly<Record<ContextualHubGroupId, string>> = {
  "promo-cuts-hub": "var(--spectrum-pigment-draw, var(--color-accent))",
  "discover-hub": "var(--spectrum-pigment-character, var(--color-accent))",
  "community-hub": "var(--spectrum-pigment-collab, var(--color-accent))",
  "studio-hub": "var(--spectrum-pigment-draw, var(--color-accent))",
  "market-hub": "var(--spectrum-pigment-market, var(--color-accent))",
  "personal-library-hub": "var(--spectrum-pigment-collab, var(--color-accent))",
};

const SUBNAV_GROUP_DOMAINS: Readonly<Record<ContextualHubGroupId, SpectrumNavDomain>> = {
  "promo-cuts-hub": "draw",
  "discover-hub": "character",
  "community-hub": "collab",
  "studio-hub": "draw",
  "market-hub": "market",
  "personal-library-hub": "collab",
};

const SUBNAV_GROUP_ICONS: Readonly<Record<ContextualHubGroupId, LucideIcon>> = {
  "promo-cuts-hub": Film,
  "discover-hub": Compass,
  "community-hub": MessageSquare,
  "studio-hub": PenTool,
  "market-hub": Package,
  "personal-library-hub": Bookmark,
};

function partitionSubNavItems(
  items: readonly ContextualSubNavItem[],
  currentItem: ContextualSubNavItem | undefined,
): {
  readonly primaryItems: readonly ContextualSubNavItem[];
  readonly overflowItems: readonly ContextualSubNavItem[];
} {
  if (items.length <= MAX_PRIMARY_RIBBON_ITEMS) {
    return { primaryItems: items, overflowItems: [] };
  }
  const initialPrimary = items.slice(0, MAX_PRIMARY_RIBBON_ITEMS);
  const initialOverflow = items.slice(MAX_PRIMARY_RIBBON_ITEMS);
  if (!currentItem || initialPrimary.includes(currentItem)) {
    return { primaryItems: initialPrimary, overflowItems: initialOverflow };
  }
  const displaced = initialPrimary[initialPrimary.length - 1];
  const promotedPrimary = [...initialPrimary.slice(0, -1), currentItem];
  const nextOverflow = [
    ...(displaced ? [displaced] : []),
    ...initialOverflow.filter((candidate) => candidate !== currentItem),
  ];
  return { primaryItems: promotedPrimary, overflowItems: nextOverflow };
}

export function SiteContextualSubNav({
  pathnameOverride,
  groupOverride,
  className,
}: {
  readonly pathnameOverride?: string;
  readonly groupOverride?: ContextualSubNavGroup;
  readonly className?: string;
} = {}) {
  useBilingualI18nRevision();
  const { pathname: currentPathname, search: currentSearch } = useLocation();
  const pathname = canonicalSitePath(pathnameOverride ?? currentPathname);
  const lang = useI18n((state) => state.lang);
  const isKo = lang.toLowerCase().startsWith("ko");
  const primaryListRef = useRef<HTMLUListElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);

  const group = groupOverride ?? resolveContextualSubNavForPath(pathname);
  const currentSearchString = pathnameOverride?.includes("?")
    ? pathnameOverride.slice(pathnameOverride.indexOf("?"))
    : pathname === canonicalSitePath(currentPathname) ? currentSearch : "";

  // 현재 항목이 가로 스크롤 밖에 있으면 줄 안으로 데려오고, 잘린 쪽 끝에 흐림을 단다.
  useUnderlineTrack(primaryListRef, '[aria-current="page"]', `${group?.id ?? ""}${pathname}${currentSearchString}${lang}`);

  useEffect(() => {
    const more = moreRef.current;
    if (!more || typeof document === "undefined") return undefined;
    // 떠 있는 더보기 면은 바깥을 누르면 닫힌다.
    const onPointerDown = (event: PointerEvent) => {
      if (more.open && event.target instanceof Node && !more.contains(event.target)) more.open = false;
    };
    // Esc는 펼친 면 안 어디에 초점이 있든 닫고 여는 단추로 초점을 돌려준다.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || !more.open) return;
      more.open = false;
      more.querySelector("summary")?.focus();
      event.stopPropagation();
    };
    document.addEventListener("pointerdown", onPointerDown);
    more.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      more.removeEventListener("keydown", onKeyDown);
    };
  }, [group?.id, pathname, currentSearchString]);

  if (!group) return null;

  const title = isKo ? group.koTitle : group.enTitle;
  // 줄에 보이는 이름은 한 낱말(첫 마디)만: "커뮤니티 · 갤러리 · 홍보" → "커뮤니티". 전체 이름은 nav 이름에 남긴다.
  const shortTitle = title.split(" · ")[0] ?? title;
  const style = {
    "--subnav-hub-pigment": SUBNAV_GROUP_ACCENT_VARS[group.id] ?? group.accentToken,
  } as CSSProperties;
  const nbCard = resolveSiteArtCardMetaForSubNavGroup(group.id);
  const simplicity = resolvePageSimplicityProfile(group.id);
  const goalCopy = isKo ? simplicity.koPrimaryGoal : simplicity.enPrimaryGoal;
  const simplicityBadge = isKo ? "이곳에서 할 수 있는 일" : "What you can do here";
  const HubIcon = SUBNAV_GROUP_ICONS[group.id];
  const hubDomain = SUBNAV_GROUP_DOMAINS[group.id];
  const search = new URLSearchParams(currentSearchString);
  // 같은 경로의 서재 탭은 쿼리까지 비교하고, 가장 구체적인 목적지 하나만 현재 위치로 표시한다.
  const currentItem = group.items.filter((item) => {
    const itemPath = canonicalSitePath(item.href);
    const pathMatches = item.exact ? pathname === itemPath
      : pathname === itemPath || pathname.startsWith(`${itemPath}/`);
    const params = new URLSearchParams(item.href.split("?")[1]);
    return pathMatches && [...params].every(([key, value]) => search.get(key) === value);
  }).sort((left, right) => right.href.length - left.href.length)[0];

  const { primaryItems, overflowItems } = partitionSubNavItems(group.items, currentItem);

  const renderItem = (item: ContextualSubNavItem) => (
    <li key={item.id}>
      <Link
        href={item.href}
        aria-current={item === currentItem ? "page" : undefined}
        className="site-contextual-subnav__link min-h-11"
      >
        <span>{isKo ? item.koLabel : item.enLabel}</span>
      </Link>
    </li>
  );

  const hasOverflow = overflowItems.length > 0;
  const moreLabel = hasOverflow ? (isKo ? "더보기" : "More") : isKo ? "화면 안내" : "Guide";
  const MoreIcon = hasOverflow ? Ellipsis : Info;

  return (
    <nav
      aria-label={title}
      data-contextual-subnav={group.id}
      data-atelier-card={nbCard.cardId}
      data-visual-preset={simplicity.visualEffectPreset}
      data-simplicity-grade={simplicity.simplicityGrade}
      className={cn("site-contextual-subnav", className)}
      style={style}
    >
      <div className="site-contextual-subnav__ribbon">
        <span className="site-contextual-subnav__hub-chip" data-spectrum-domain={hubDomain} aria-hidden="true" title={title}>
          <SpectrumNavIcon
            id={group.id}
            domain={hubDomain}
            fallbackIcon={HubIcon}
            size={16}
            strokeWidth={1.75}
            badge
            scale="sm"
            badgeClassName="site-contextual-subnav__icon"
          />
          <span className="site-contextual-subnav__hub-title">{shortTitle}</span>
        </span>
        <ul
          ref={primaryListRef}
          className="site-contextual-subnav__list site-contextual-subnav__list--primary"
        >
          {primaryItems.map(renderItem)}
        </ul>
        <details
          key={`${pathname}${search.toString()}`}
          ref={moreRef}
          className="site-contextual-subnav__more"
        >
          <summary className="min-h-11 min-w-11">
            <MoreIcon size={16} strokeWidth={1.75} aria-hidden="true" className="site-contextual-subnav__more-icon" />
            <span className="site-contextual-subnav__more-label">{moreLabel}</span>
            {hasOverflow ? <span className="site-contextual-subnav__more-count">+{overflowItems.length}</span> : null}
            <ChevronDown size={14} aria-hidden="true" className="site-contextual-subnav__more-chevron" />
          </summary>
          <div className="site-contextual-subnav__additional">
            <p data-testid="site-ux-simplicity-pill" className="text-xs leading-5 text-fg-2">
              <span className="block font-semibold text-fg">{simplicityBadge}</span>
              {goalCopy}
            </p>
            {hasOverflow ? (
              <ul className="site-contextual-subnav__list site-contextual-subnav__list--overflow">
                {overflowItems.map(renderItem)}
              </ul>
            ) : null}
          </div>
        </details>
      </div>
    </nav>
  );
}
