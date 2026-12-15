import "./guided-genre-starter-cards.css";

import { ArrowRight } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import type { StudioProjectFormat } from "../../project/project-definition";

import { buildGuidedGenreStarterHref, STUDIO_GUIDED_GENRE_STARTERS } from "./studio-guided-flow-catalog";

const SHEET = "guided-genre-diagram__sheet";
const CUT = "guided-genre-diagram__cut";
const CUT_FOCUS = "guided-genre-diagram__cut guided-genre-diagram__cut--focus";

/**
 * 장르 프리셋 카드 머리의 작은 도식 — 원고 판형과 컷 나눔을 입체 CSS 도형으로 그린다.
 * 예전 썸네일(`brand/studio-canvas-previews/*.webp`, 생성형 배경을 줄인 것) 대신 쓴다.
 * 세로 웹툰은 긴 띠에 높이가 다른 컷 셋, 컷툰은 정사각 4컷, 페이지 만화는 세로 쪽에 칸 나눔.
 */
export function GuidedGenreStarterDiagram({
  formatId,
  className,
}: {
  readonly formatId: StudioProjectFormat;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-genre-starter-diagram={formatId}
      className={cn("guided-genre-diagram flex h-28 items-center justify-center", className)}
    >
      {formatId === "cuttoon" ? (
        <span className={cn(SHEET, "grid size-20 grid-cols-2 grid-rows-2 gap-1 p-1.5")}>
          <span className={CUT_FOCUS} />
          <span className={CUT} />
          <span className={CUT} />
          <span className={CUT} />
        </span>
      ) : formatId === "page-comic" ? (
        <span className={cn(SHEET, "grid h-24 w-[4.5rem] grid-cols-5 grid-rows-[3fr_2fr_3fr] gap-1 p-1.5")}>
          <span className={cn(CUT_FOCUS, "col-span-3")} />
          <span className={cn(CUT, "col-span-2")} />
          <span className={cn(CUT, "col-span-5")} />
          <span className={cn(CUT, "col-span-2")} />
          <span className={cn(CUT, "col-span-3")} />
        </span>
      ) : (
        <span className={cn(SHEET, "flex h-24 w-11 flex-col gap-1 p-1.5")}>
          <span className={cn(CUT, "h-5")} />
          <span className={cn(CUT_FOCUS, "flex-1")} />
          <span className={cn(CUT, "h-6")} />
        </span>
      )}
    </span>
  );
}

const STARTER_PIGMENT_DOMAIN: Readonly<Record<string, "draw" | "character" | "market" | "3d">> = {
  romance: "draw",
  action: "character",
  daily: "market",
  mystery: "3d",
};

const STARTER_EMBLEM: Readonly<Record<string, string>> = {
  romance: "/brand/toonstudio-premium-icons/story.webp",
  action: "/brand/toonstudio-premium-icons/create.webp",
  daily: "/brand/toonstudio-premium-icons/canvas.webp",
  mystery: "/brand/toonstudio-premium-icons/ai-director.webp",
};

function GuidedGenreStarterCardItem({
  starter,
  locale,
  onKeyDown,
}: {
  readonly starter: (typeof STUDIO_GUIDED_GENRE_STARTERS)[number];
  readonly locale: "ko" | "en";
  readonly onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => void;
}) {
  const bt = useBilingual("CreateStartGenreStarterSection");
  const tilt = usePointerTilt<HTMLAnchorElement>({ maxTilt: 4.2, perspectivePx: 880, enableSpecularRim: true });
  const pigment = STARTER_PIGMENT_DOMAIN[starter.id] ?? "draw";
  const desc = bt(starter.descKo, starter.descEn);

  return (
    <Link
      ref={tilt.ref}
      href={buildGuidedGenreStarterHref(starter, locale)}
      data-testid={`genre-starter-${starter.id}`}
      data-starter-id={starter.id}
      data-starter-pigment={pigment}
      data-spectrum-domain={pigment}
      onKeyDown={onKeyDown}
      {...tilt.handlers}
      className="atelier-chromatic-card guided-genre-card group flex min-h-11 scroll-my-24 flex-col overflow-hidden rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <GuidedGenreStarterDiagram formatId={starter.formatId} className="border-b border-line" />
      <span className="flex flex-1 flex-col justify-between p-4">
        <span>
          <span className="flex items-center gap-1.5">
            <img
              src={STARTER_EMBLEM[starter.id] ?? "/brand/toonstudio-premium-icons/create.webp"}
              alt=""
              width={20}
              height={20}
              loading="lazy"
              decoding="async"
              aria-hidden="true"
              className="size-5 shrink-0 object-contain"
            />
            <span className="guided-genre-card__badge block text-xs font-semibold [word-break:keep-all]">
              {bt(starter.badgeKo, starter.badgeEn)}
            </span>
          </span>
          <strong className="mt-1.5 block text-sm font-semibold text-fg [word-break:keep-all] sm:text-base">
            {bt(starter.titleKo, starter.titleEn)}
          </strong>
          <span
            title={desc}
            className="mt-1.5 line-clamp-1 block text-xs leading-5 text-fg-2 [word-break:keep-all]"
          >
            {desc}
          </span>
        </span>
        <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-fg-2 underline-offset-4 group-hover:text-fg group-hover:underline">
          {bt(starter.ctaKo, starter.ctaEn)}
          <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" className="guided-genre-card__arrow" />
        </span>
      </span>
    </Link>
  );
}

/**
 * 시작 화면(/create)의 장르 프리셋 카드 묶음. 카드를 누르면 캔버스 크기·첫 단계가 정해진 새 작품 화면으로 간다.
 * 카드 머리는 그림 대신 도메인 안료 입체 판형 도식이며, 이동 글자는 채움 버튼 없이 단일 주 행동 위계를 지킨다.
 */
export function GuidedGenreStarterCards({ className }: { readonly className?: string } = {}) {
  const bt = useBilingual("CreateStartGenreStarterSection");
  const lang = useI18n((state) => state.lang);
  const locale = lang.toLowerCase().startsWith("ko") ? "ko" : "en";
  const gridRef = useRef<HTMLDivElement>(null);

  const handleCardKeyDown = (event: KeyboardEvent<HTMLAnchorElement>, index: number) => {
    const count = STUDIO_GUIDED_GENRE_STARTERS.length;
    if (count <= 1) return;
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIdx = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIdx = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = count - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    gridRef.current?.querySelectorAll<HTMLAnchorElement>("[data-starter-id]")[nextIdx]?.focus();
  };

  return (
    <section
      aria-label={bt("장르 프리셋", "Genre presets")}
      data-testid="create-start-genre-starters"
      className={cn("mt-6", className)}
    >
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line pb-3">
        <h2 className="text-base font-semibold text-fg [word-break:keep-all] sm:text-lg">
          {bt("장르 프리셋", "Genre presets")}
        </h2>
        <p className="text-xs text-fg-3 [word-break:keep-all]">
          {bt(
            "카드를 누르면 캔버스 크기와 첫 작업 단계가 정해진 채로 열려요",
            "Pick a card to open with the canvas size and first step already set",
          )}
        </p>
      </div>

      <div ref={gridRef} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STUDIO_GUIDED_GENRE_STARTERS.map((starter, index) => (
          <GuidedGenreStarterCardItem
            key={starter.id}
            starter={starter}
            locale={locale}
            onKeyDown={(event) => handleCardKeyDown(event, index)}
          />
        ))}
      </div>
    </section>
  );
}
