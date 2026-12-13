import { CalendarDays, Compass, Search, SlidersHorizontal, TrendingUp } from "lucide-react";
import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { UNDERLINE_INK_CLASS, UNDERLINE_TAB_LIST_CLASS, underlineTabTriggerClass } from "@/shared/components/ui/segmented-underline-style";
import { useUnderlineTrack } from "@/shared/components/ui/segmented-underline-track";
import { catalogDiscoveryHref } from "@/shared/lib/catalog-discovery-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import "@/shared/components/ui/segmented-underline.css";
import "./catalog-reading-room.css";

export type CatalogHubKey = "discover" | "explore" | "ranking" | "calendar" | "search";

interface CatalogHubTabSpec {
  readonly id: CatalogHubKey;
  readonly href: string;
  readonly icon: typeof Compass;
  readonly label: readonly [string, string];
}

const CATALOG_HUB_TABS: readonly CatalogHubTabSpec[] = [
  {
    id: "discover",
    href: "/discover",
    icon: Compass,
    label: ["추천", "Discover"],
  },
  {
    id: "explore",
    href: "/explore",
    icon: SlidersHorizontal,
    label: ["장르·조건", "Explore"],
  },
  {
    id: "ranking",
    href: "/ranking",
    icon: TrendingUp,
    label: ["인기", "Popular"],
  },
  {
    id: "calendar",
    href: "/calendar",
    icon: CalendarDays,
    label: ["요일별", "By day"],
  },
  {
    id: "search",
    href: "/search",
    icon: Search,
    label: ["검색", "Search"],
  },
];

/**
 * 작품 찾기 5대 허브(/discover · /explore · /ranking · /calendar · /search) 공통 전환 줄.
 * 모양은 공용 밑줄 탭 정본을 따르고, role="tab" 대신 <nav> + <Link> + aria-current="page"로 페이지 이동을 알린다.
 */
export function DiscoverHubNavTabs({
  current,
  className,
}: {
  readonly current: CatalogHubKey;
  readonly className?: string;
}) {
  const bt = useBilingual("DiscoverHubNavTabs");
  const location = useLocation();
  const [params] = useSearchParams();
  const destination = (hub: CatalogHubTabSpec) => {
    // 같은 탭에서 다시 눌러도 현재 목록과 페이지 위치를 잃지 않는다.
    if (hub.id === current && location.pathname === hub.href) return hub.href + location.search + location.hash;
    if (hub.id === "search" && (current === "explore" || current === "discover")) {
      return catalogDiscoveryHref("search", params);
    }
    if (hub.id === "explore" && current === "search") return catalogDiscoveryHref("explore", params);
    return hub.href;
  };
  const trackRef = useRef<HTMLDivElement>(null);
  useUnderlineTrack(trackRef, '[aria-current="page"]', current);

  useEffect(() => {
    const track = trackRef.current;
    const active = track?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!track || !active || track.scrollWidth <= track.clientWidth) return;
    const rail = track.getBoundingClientRect();
    const tab = active.getBoundingClientRect();
    if (tab.left < rail.left) track.scrollLeft += tab.left - rail.left;
    else if (tab.right > rail.right) track.scrollLeft += tab.right - rail.right;
  }, [current]);

  return (
    <nav
      aria-label={bt("작품 탐색 목적", "Story discovery destinations")}
      data-testid="catalog-hub-nav"
      className={cn("catalog-room-tabs min-w-0", className)}
    >
      <div ref={trackRef} data-underline-track="" className={UNDERLINE_TAB_LIST_CLASS}>
        {CATALOG_HUB_TABS.map((hub) => {
          const Icon = hub.icon;
          const active = hub.id === current;
          return (
            <Link
              key={hub.id}
              href={destination(hub)}
              replace={active}
              aria-current={active ? "page" : undefined}
              className={underlineTabTriggerClass(active)}
            >
              <Icon
                size={16}
                strokeWidth={active ? 2 : 1.75}
                aria-hidden="true"
                className={cn("shrink-0", active ? "text-accent" : "text-fg-2")}
              />
              <span>{bt(...hub.label)}</span>
              {/* 페이지 링크는 레이아웃 이동이 없어 공통 밑줄만 그린다. */}
              {active ? <span aria-hidden="true" data-slot="tabs-indicator" className={UNDERLINE_INK_CLASS} /> : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
