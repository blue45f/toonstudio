import { ArrowRight } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import type { StudioProjectFormat } from "../../studio-project-definition";

import { buildGuidedGenreStarterHref, STUDIO_GUIDED_GENRE_STARTERS } from "./studio-guided-flow-catalog";

const SHEET = "rounded-[3px] border border-line-strong bg-panel p-1";
const CUT = "rounded-[2px] border border-line bg-raised";

/**
 * 장르 프리셋 카드 머리의 작은 도식 — 원고 판형과 컷 나눔을 CSS 도형으로 그린다.
 * 예전 썸네일(`brand/studio-canvas-previews/*.webp`, 생성형 배경을 줄인 것) 대신 쓴다.
 * 세로 웹툰은 긴 띠에 높이가 다른 컷 셋, 컷툰은 정사각 4컷, 페이지 만화는 세로 쪽에 칸 나눔.
 */
export function GuidedGenreStarterDiagram({ formatId, className }: { readonly formatId: StudioProjectFormat; readonly className?: string }) {
  return (
    <span aria-hidden="true" data-genre-starter-diagram={formatId} className={cn("flex h-28 items-center justify-center bg-canvas", className)}>
      {formatId === "cuttoon" ? (
        <span className={cn(SHEET, "grid size-20 grid-cols-2 grid-rows-2 gap-1")}>
          <span className={CUT} />
          <span className={CUT} />
          <span className={CUT} />
          <span className={CUT} />
        </span>
      ) : formatId === "page-comic" ? (
        <span className={cn(SHEET, "grid h-24 w-[4.5rem] grid-cols-5 grid-rows-[3fr_2fr_3fr] gap-1")}>
          <span className={cn(CUT, "col-span-3")} />
          <span className={cn(CUT, "col-span-2")} />
          <span className={cn(CUT, "col-span-5")} />
          <span className={cn(CUT, "col-span-2")} />
          <span className={cn(CUT, "col-span-3")} />
        </span>
      ) : (
        <span className={cn(SHEET, "flex h-24 w-10 flex-col gap-1")}>
          <span className={cn(CUT, "h-5")} />
          <span className={cn(CUT, "flex-1")} />
          <span className={cn(CUT, "h-6")} />
        </span>
      )}
    </span>
  );
}

/**
 * 시작 화면(/create)의 장르 프리셋 카드 묶음. 카드를 누르면 캔버스 크기·첫 단계가 정해진 새 작품 화면으로 간다.
 * 카드 머리는 그림 대신 판형 도식, 이동 글자는 강조색 없이(화면의 채움 강조는 한 곳).
 */
export function GuidedGenreStarterCards({ className }: { readonly className?: string } = {}) {
  const bt = useBilingual("CreateStartGenreStarterSection");
  const lang = useI18n((state) => state.lang);
  const locale = lang.toLowerCase().startsWith("ko") ? "ko" : "en";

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

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STUDIO_GUIDED_GENRE_STARTERS.map((starter) => (
          <Link
            key={starter.id}
            href={buildGuidedGenreStarterHref(starter, locale)}
            data-testid={`genre-starter-${starter.id}`}
            className="group flex min-h-11 scroll-my-24 flex-col overflow-hidden rounded-xl border border-line bg-panel transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <GuidedGenreStarterDiagram formatId={starter.formatId} className="border-b border-line" />
            <span className="flex flex-1 flex-col justify-between p-4">
              <span>
                <span className="block text-[11px] font-medium text-fg-3">{bt(starter.badgeKo, starter.badgeEn)}</span>
                <strong className="mt-1 block text-sm font-semibold text-fg [word-break:keep-all] sm:text-base">
                  {bt(starter.titleKo, starter.titleEn)}
                </strong>
                <span className="mt-1.5 block text-xs leading-5 text-fg-2 [word-break:keep-all]">
                  {bt(starter.descKo, starter.descEn)}
                </span>
              </span>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-fg-2 underline-offset-4 group-hover:text-fg group-hover:underline">
                {bt(starter.ctaKo, starter.ctaEn)}
                <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
