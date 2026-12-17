import { Download, Layers, Link2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildRecommendTasteProfileCsv,
  downloadRecommendCsv,
  RECOMMEND_QUICK_GENRES,
  toggleRecommendGenre,
} from "./recommend-taste-csv";

import { useEngagement } from "@/domains/engagement/public/engagement-store";
import { RecommendView } from "@/shared/components/recommend-view";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { RecommendSwipeDeck } from "./RecommendSwipeDeck";
import { parseCatalogDiscoveryState } from "@/shared/lib/catalog-discovery-state";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

export function RecommendPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("RecommendPage");
  const [searchParams, setSearchParams] = useSearchParams();
  const [copiedLink, setCopiedLink] = useState(false);
  const [round, setRound] = useState(0);
  const [allOpen, setAllOpen] = useState(false);
  const state = parseCatalogDiscoveryState(searchParams);
  const savedTaste = useEngagement((engagement) => engagement.tastePreferences);
  const initialGenres = state.tasteGenres.length
    ? [...state.tasteGenres]
    : state.filters.genres.length
      ? [...state.filters.genres]
      : [...(savedTaste?.genres ?? [])];

  const handleToggleQuickGenre = (genre: string) => {
    const nextTaste = toggleRecommendGenre(state.tasteGenres, genre);
    setCopiedLink(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTaste.length > 0) next.set("taste", nextTaste.join(","));
        else next.delete("taste");
        return next;
      },
      { replace: true },
    );
  };

  const handleResetQuickGenres = () => {
    setCopiedLink(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("taste");
        return next;
      },
      { replace: true },
    );
  };

  const handleCopyTasteLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/recommend${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const handleExportTasteCsv = () => {
    const csv = buildRecommendTasteProfileCsv({
      activeGenres: initialGenres,
      savedGenres: savedTaste?.genres ?? [],
    });
    downloadRecommendCsv("toonstudio-recommend-taste-profile.csv", csv);
  };

  return (
    <Container size="wide" className="py-4 sm:py-6">
      <SceneHead
        scene="cards"
        title={bt("추천", "For you")}
        titleId="recommend-title"
        action={{ label: bt("뽑기", "Draw"), icon: Layers, onSelect: () => setRound((value) => value + 1) }}
        moreLabel={bt("더보기", "More")}
        more={[
          { label: copiedLink ? bt("추천 링크 복사됨", "Copied link") : bt("추천 링크 복사", "Copy taste link"), icon: Link2, onSelect: () => void handleCopyTasteLink() },
          { label: bt("취향 프로필 CSV", "Export taste CSV"), icon: Download, onSelect: handleExportTasteCsv },
          ...(state.tasteGenres.length > 0 ? [{ label: bt("장르 초기화", "Reset genres"), icon: RotateCcw, onSelect: handleResetQuickGenres }] : []),
        ]}
      />

      <div role="group" aria-label={bt("장르", "Genres")} className="mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {RECOMMEND_QUICK_GENRES.map((genre) => {
          const active = state.tasteGenres.includes(genre);
          return (
            <button
              key={genre}
              type="button"
              aria-pressed={active}
              onClick={() => handleToggleQuickGenre(genre)}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 text-sm font-semibold transition-[background-color,transform] duration-150 active:scale-95 motion-reduce:transform-none ${
                active ? "border-accent bg-accent-soft text-accent" : "border-line bg-canvas text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      <section aria-label={bt("카드 넘기기", "Swipe cards")} className="mt-6">
        <RecommendSwipeDeck genres={initialGenres} round={round} />
      </section>

      <details className="mt-10 rounded-lg border border-line" onToggle={(event) => setAllOpen(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 text-sm font-semibold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
          {bt("전체 추천", "All picks")}
        </summary>
        {allOpen ? (
          <div className="border-t border-line p-3 sm:p-4">
            <RecommendView key={initialGenres.join(",")} initialGenres={initialGenres} tastePreferences={savedTaste} />
          </div>
        ) : null}
      </details>
    </Container>
  );
}
