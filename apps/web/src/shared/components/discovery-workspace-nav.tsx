import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { Compass, Search, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { catalogDiscoveryHref, type CatalogDiscoveryMode } from "@/shared/lib/catalog-discovery-state";

import { cn } from "@/shared/lib/utils";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("discovery-workspace-nav", ko, en);

interface DiscoveryDestination {
  readonly id: CatalogDiscoveryMode;
  readonly icon: LucideIcon;
  readonly ko: string;
  readonly en: string;
  readonly koDescription: string;
  readonly enDescription: string;
}

const DESTINATIONS: readonly DiscoveryDestination[] = [
  {
    id: "search",
    icon: Search,
    ko: "바로 찾기",
    en: "Search",
    koDescription: "제목·작가·태그를 검색",
    enDescription: "Search titles, creators and tags",
  },
  {
    id: "explore",
    icon: Compass,
    ko: "조건으로 둘러보기",
    en: "Explore",
    koDescription: "장르·분위기·상태로 좁히기",
    enDescription: "Browse by genre, mood and status",
  },
  {
    id: "recommend",
    icon: SlidersHorizontal,
    ko: "취향 추천",
    en: "Recommendations",
    koDescription: "선택과 평가로 추천 다듬기",
    enDescription: "Shape recommendations with feedback",
  },
] as const;

const QUICK_SURFACES = [
  { href: "/discover", ko: "발견 허브", en: "Discover Hub" },
  { href: "/cuts", ko: "컷 쇼츠", en: "Cuts Shorts" },
  { href: "/character-chat", ko: "캐릭터 대화", en: "Character Chat" },
  { href: "/studio", ko: "웹툰 만들기", en: "Create in Studio" },
  { href: "/market", ko: "소재 마켓", en: "Asset Market" },
] as const;

export function DiscoveryWorkspaceNav({
  current,
  className,
}: {
  readonly current: CatalogDiscoveryMode;
  readonly className?: string;
}) {
  useBilingualI18nRevision();
  const [params] = useSearchParams();

  return (
    <nav
      aria-label={bi("작품 발견 방식", "Discovery modes")}
      className={cn(
        "overflow-visible sm:overflow-x-auto sm:overscroll-x-contain sm:[scrollbar-width:none] sm:[&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      <div className="grid grid-cols-3 gap-2 sm:min-w-0">
        {DESTINATIONS.map((destination) => {
          const active = destination.id === current;
          const Icon = destination.icon;
          const pigment =
            destination.id === "search"
              ? "oklch(0.62 0.16 252)"
              : destination.id === "explore"
                ? "oklch(0.62 0.15 156)"
                : "oklch(0.66 0.16 38)";
          return (
            <Link
              key={destination.id}
              href={catalogDiscoveryHref(destination.id, params)}
              aria-current={active ? "page" : undefined}
              style={{ "--nav-pigment": pigment } as React.CSSProperties}
              className={cn(
                "ink-frame group flex min-h-[5.25rem] min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-t-2 p-2 text-center transition-[border-color,background-color,color,transform] duration-[180ms] ease-out motion-safe:hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none sm:min-h-16 sm:flex-row sm:justify-start sm:gap-3 sm:p-3 sm:text-left",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                active
                  ? "border-line-strong border-t-[var(--nav-pigment)] bg-[color-mix(in_oklch,var(--nav-pigment)_14%,var(--color-raised))] text-fg shadow-xs"
                  : "border-line border-t-[color-mix(in_oklch,var(--nav-pigment)_55%,var(--color-line))] bg-card text-fg-2 hover:border-line-strong hover:border-t-[var(--nav-pigment)] hover:bg-raised hover:text-fg",
              )}
            >
              <span
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-[180ms] motion-reduce:transition-none",
                  active
                    ? "bg-[color-mix(in_oklch,var(--nav-pigment)_22%,transparent)] text-[var(--nav-pigment)]"
                    : "bg-[color-mix(in_oklch,var(--nav-pigment)_12%,var(--color-panel))] text-[var(--nav-pigment)] group-hover:bg-[color-mix(in_oklch,var(--nav-pigment)_20%,var(--color-panel))]",
                )}
              >
                <Icon size={16} strokeWidth={1.65} aria-hidden="true" />
              </span>
              <span className="min-w-0 max-w-full">
                <strong className="block line-clamp-2 whitespace-normal text-xs font-medium leading-tight text-fg [word-break:keep-all] sm:truncate sm:text-sm">
                  {bi(destination.ko, destination.en)}
                </strong>
                <span className="mt-0.5 hidden truncate text-xs text-fg-3 sm:block">
                  {bi(destination.koDescription, destination.enDescription)}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
      <div
        data-testid="discovery-quick-surfaces"
        className="mt-3 flex flex-wrap items-center gap-1.5 text-xs"
      >
        <span className="px-1 text-xs font-medium text-fg-3">
          {bi("목적별 바로가기", "Quick jump")}
        </span>
        {QUICK_SURFACES.map((surface) => (
          <Link
            key={surface.href}
            href={surface.href}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 py-1 text-xs font-medium text-fg-2 transition-[border-color,background-color,color,transform] duration-[180ms] ease-out motion-safe:hover:-translate-y-0.5 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none motion-reduce:transform-none"
          >
            {bi(surface.ko, surface.en)}
          </Link>
        ))}
      </div>
    </nav>
  );
}
