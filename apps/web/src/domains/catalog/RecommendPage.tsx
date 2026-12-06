import { Compass, Download, Link2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildRecommendTasteProfileCsv,
  downloadRecommendCsv,
  RECOMMEND_QUICK_GENRES,
  toggleRecommendGenre,
} from "./recommend-taste-csv";

import { useEngagement } from "@/domains/engagement/public/engagement-store";
import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { DiscoveryWorkspaceNav } from "@/shared/components/discovery-workspace-nav";
import { RecommendView } from "@/shared/components/recommend-view";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { parseCatalogDiscoveryState } from "@/shared/lib/catalog-discovery-state";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

export function RecommendPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("RecommendPage");
  const [searchParams, setSearchParams] = useSearchParams();
  const [copiedLink, setCopiedLink] = useState(false);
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
    <Container size="wide" className="py-6 sm:py-10">
      <SitePageHeader
        className="mb-6 sm:mb-8"
        icon={Compass}
        eyebrow={bt("맞춤 추천", "For you")}
        title={bt("오늘 뭐 볼까", "What to read today")}
        description={bt(
          "취향을 고르면 바로 추천이 나와요. 평가를 남길수록 추천이 내 취향에 가까워져요.",
          "Pick what you like and recommendations appear right away. The more you rate, the closer they get.",
        )}
      />

      <SiteContextualSubNav pathnameOverride="/recommend" className="mb-5" />
      <DiscoveryWorkspaceNav current="recommend" className="mb-6" />

      <section
        aria-label={bt("빠른 장르 선택 및 취향 내보내기", "Quick genre filter and taste export")}
        className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-4"
      >
        <div role="group" aria-label={bt("추천 빠른 장르 필터", "Quick recommendation genre filter")} className="flex flex-wrap items-center gap-2">
          {RECOMMEND_QUICK_GENRES.map((genre) => {
            const active = state.tasteGenres.includes(genre);
            return (
              <button
                key={genre}
                type="button"
                aria-pressed={active}
                onClick={() => handleToggleQuickGenre(genre)}
                className={`inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-canvas text-fg-2 hover:bg-raised hover:text-fg"
                }`}
              >
                {genre}
              </button>
            );
          })}
          {state.tasteGenres.length > 0 ? (
            <button
              type="button"
              onClick={handleResetQuickGenres}
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-fg hover:bg-raised"
            >
              {bt("장르 초기화", "Reset genres")}
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyTasteLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-semibold text-fg hover:bg-raised"
          >
            <Link2 size={14} aria-hidden="true" />
            {copiedLink ? bt("추천 링크 복사됨", "Copied link") : bt("추천 링크 복사", "Copy taste link")}
          </button>
          <button
            type="button"
            onClick={handleExportTasteCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-canvas px-3.5 text-xs font-semibold text-fg hover:bg-raised"
          >
            <Download size={14} aria-hidden="true" />
            {bt("취향 프로필 CSV", "Export taste CSV")}
          </button>
        </div>
      </section>

      <RecommendView
        key={initialGenres.join(",")}
        initialGenres={initialGenres}
        tastePreferences={savedTaste}
      />
    </Container>
  );
}
