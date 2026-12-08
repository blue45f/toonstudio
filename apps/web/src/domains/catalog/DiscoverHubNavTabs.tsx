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
  readonly accentColor: string;
  readonly activeBg: string;
  readonly activeBorder: string;
}

const CATALOG_HUB_TABS: readonly CatalogHubTabSpec[] = [
  {
    id: "discover",
    href: "/discover",
    icon: Compass,
    label: ["작품 허브", "Discover"],
    accentColor: "oklch(0.54 0.19 268)",
    activeBg: "oklch(0.54 0.19 268 / 0.11)",
    activeBorder: "oklch(0.54 0.19 268 / 0.42)",
  },
  {
    id: "explore",
    href: "/explore",
    icon: SlidersHorizontal,
    label: ["조건 탐색", "Explore"],
    accentColor: "oklch(0.54 0.16 178)",
    activeBg: "oklch(0.54 0.16 178 / 0.11)",
    activeBorder: "oklch(0.54 0.16 178 / 0.42)",
  },
  {
    id: "ranking",
    href: "/ranking",
    icon: TrendingUp,
    label: ["랭킹", "Rankings"],
    accentColor: "oklch(0.62 0.18 48)",
    activeBg: "oklch(0.62 0.18 48 / 0.12)",
    activeBorder: "oklch(0.62 0.18 48 / 0.42)",
  },
  {
    id: "calendar",
    href: "/calendar",
    icon: CalendarDays,
    label: ["연재 캘린더", "Calendar"],
    accentColor: "oklch(0.58 0.19 16)",
    activeBg: "oklch(0.58 0.19 16 / 0.11)",
    activeBorder: "oklch(0.58 0.19 16 / 0.42)",
  },
  {
    id: "search",
    href: "/search",
    icon: Search,
    label: ["작품 검색", "Search"],
    accentColor: "oklch(0.53 0.18 232)",
    activeBg: "oklch(0.53 0.18 232 / 0.11)",
    activeBorder: "oklch(0.53 0.18 232 / 0.42)",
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
      aria-label={bt("작품 찾기 허브", "Story discovery hubs")}
      data-testid="catalog-hub-nav"
      className={cn(
        "flex flex-wrap items-center gap-1.5 rounded-2xl border border-line bg-panel/80 p-1.5 shadow-xs",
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
            style={
              active
                ? {
                    backgroundColor: hub.activeBg,
                    borderColor: hub.activeBorder,
                  }
                : undefined
            }
            className={cn(
              "group inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-[180ms] motion-reduce:transition-none motion-reduce:transform-none",
              active
                ? "font-semibold text-fg shadow-xs"
                : "border-transparent text-fg-2 hover:-translate-y-0.5 hover:border-line hover:bg-card hover:text-fg",
            )}
          >
            <Icon
              size={15}
              strokeWidth={active ? 2 : 1.7}
              aria-hidden="true"
              style={{ color: active ? hub.accentColor : undefined }}
              className={cn("shrink-0 transition-transform duration-[180ms] group-hover:scale-110 motion-reduce:transition-none motion-reduce:transform-none", !active && "text-fg-3 group-hover:text-fg")}
            />
            <span>{bt(...hub.label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
