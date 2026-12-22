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
import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { RecommendView } from "@/shared/components/recommend-view";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { RecommendSwipeDeck } from "./RecommendSwipeDeck";
import { parseCatalogDiscoveryState } from "@/shared/lib/catalog-discovery-state";
import { copyText } from "@/shared/lib/copy-text";
import { getActiveI18nLocale, useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const RECOMMEND_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["recommend-curated"];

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

      <div className="mt-4">
        <AtelierPageVisualHero
          testId="recommend-atelier-visual-hero"
          imageSrc={RECOMMEND_HERO.src}
          imageAlt={bt(RECOMMEND_HERO.altKo, RECOMMEND_HERO.altEn)}
          eyebrow={bt(RECOMMEND_HERO.eyebrowKo, RECOMMEND_HERO.eyebrowEn)}
          title={bt(RECOMMEND_HERO.titleKo, RECOMMEND_HERO.titleEn)}
          subtitle={bt(RECOMMEND_HERO.subtitleKo, RECOMMEND_HERO.subtitleEn)}
          chips={RECOMMEND_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt("취향 카드 · CSV 내보내기 안내", "Taste cards & CSV export guide")}
          disclosureCount={2}
        >
          <p className="m-0">
            {bt(
              "장르 버튼을 누르면 주소창 taste 쿼리에 바로 반영되고, 상단 더보기 메뉴에서 링크 복사나 CSV 저장을 할 수 있어요.",
              "Toggling quick genres syncs the taste query in the URL; use the top More menu to copy links or export CSV.",
            )}
          </p>
          <p className="m-0">
            {bt(
              "카드 스와이프로 가볍게 고른 뒤 아래 전체 추천 패널을 열면 상세 목록까지 한 번에 살펴볼 수 있어요.",
              "Swipe through tailored cards above, then expand the All picks panel below to inspect the full list.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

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

      <SurfaceTelemetryAudioHud
        className="mt-4"
        testId="recommend-telemetry-hud"
        audioButtonTestId="recommend-telemetry-audio-btn"
        locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
        title={bt("취향 추천 신호 분포", "Taste recommendation signal mix")}
        summaryBadge={bt(`라운드 ${round + 1}`, `Round ${round + 1}`)}
        segments={[
          { id: "active", label: bt("선택 장르", "Active genres"), value: initialGenres.length, tone: "accent" },
          { id: "saved", label: bt("저장 취향", "Saved taste"), value: savedTaste?.genres?.length ?? 0, tone: "good" },
          { id: "pool", label: bt("빠른 장르 풀", "Quick genre pool"), value: RECOMMEND_QUICK_GENRES.length, tone: "cool" },
        ]}
      />

      <section aria-label={bt("카드 넘기기", "Swipe cards")} className="mt-5">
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
