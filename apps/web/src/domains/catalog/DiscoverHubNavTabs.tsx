import { CalendarDays, Compass, Search, SlidersHorizontal, TrendingUp } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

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
 * 작품 찾기 5대 허브(/discover · /explore · /ranking · /calendar · /search) 공통 전환 레일.
 * role="tab" 대신 <nav> + <Link> + aria-current="page"를 써서 페이지 내부 tablist 계약을 건드리지 않는다.
 */
export function DiscoverHubNavTabs({
  current,
  className,
}: {
  readonly current: CatalogHubKey;
  readonly className?: string;
}) {
  const bt = useBilingual("DiscoverHubNavTabs");

  return (
    <nav
      aria-label={bt("작품 탐색 목적", "Story discovery destinations")}
      data-testid="catalog-hub-nav"
      className={cn(
        "grid min-w-0 grid-cols-5 gap-1 border-b border-line pb-2",
        className,
      )}
    >
      {CATALOG_HUB_TABS.map((hub) => {
        const Icon = hub.icon;
        const active = hub.id === current;
        return (
          <Link
            key={hub.id}
            href={hub.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-11 min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-2.5 text-center text-xs font-medium [word-break:keep-all] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:flex-row sm:gap-2 sm:px-3 sm:text-sm",
              active
                ? "border-accent/35 bg-accent-soft font-semibold text-fg"
                : "border-transparent text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Icon
              size={19}
              strokeWidth={active ? 2 : 1.7}
              aria-hidden="true"
              className={cn("shrink-0", active && "text-accent")}
            />
            <span>{bt(...hub.label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
