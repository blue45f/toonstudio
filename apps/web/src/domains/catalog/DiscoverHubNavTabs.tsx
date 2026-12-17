import { CalendarDays, Compass, Search, SlidersHorizontal, TrendingUp } from "lucide-react";
import { useLocation, useSearchParams } from "react-router-dom";

import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { catalogDiscoveryHref } from "@/shared/lib/catalog-discovery-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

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
    label: ["발견 홈", "Discover"],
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
 * 작품 찾기 5대 허브(/discover · /explore · /ranking · /calendar · /search) 이름표 하나.
 * 지금 허브 이름이 보이고, 누르면 나머지 허브가 열린다. 현재 허브는 aria-current="page".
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

  return (
    <div data-testid="catalog-hub-nav" className={cn("catalog-room-tabs min-w-0", className)}>
      <SceneSwitch
        label={bt("작품 찾기", "Find titles")}
        items={CATALOG_HUB_TABS.map((hub) => ({
          id: hub.id,
          label: bt(...hub.label),
          icon: hub.icon,
          to: destination(hub),
          active: hub.id === current,
        }))}
      />
    </div>
  );
}
