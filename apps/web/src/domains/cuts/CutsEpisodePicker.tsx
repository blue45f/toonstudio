import { Search, Shuffle } from "lucide-react";
import { useState } from "react";

import { TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { buildCutsClip, formatClipDuration } from "./cuts-clip-builder";
import { resolveRemixAllowed, type RemixPolicyOverrides } from "./cuts-remix";
import { DEMO_EPISODES } from "./cuts-seed";
import type { EpisodeSource } from "./cuts-types";

export function CutsEpisodePicker({
  selected,
  onSelect,
  remixOverrides,
}: Readonly<{
  selected: EpisodeSource | null;
  onSelect: (episode: EpisodeSource) => void;
  remixOverrides: RemixPolicyOverrides;
}>) {
  const t = useBilingual("cuts");
  const [query, setQuery] = useState("");
  const [remixOnly, setRemixOnly] = useState(false);
  // 머리의 더보기에서 연다. 조건이 걸려 있으면 접어도 이름이 남는다.
  const [finderOpen, setFinderOpen] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredEpisodes = DEMO_EPISODES.filter((episode) => {
    if (remixOnly && !resolveRemixAllowed(episode, remixOverrides)) return false;
    if (!normalizedQuery) return true;
    return (
      episode.title.toLowerCase().includes(normalizedQuery) ||
      episode.episodeTitle.toLowerCase().includes(normalizedQuery) ||
      episode.author.toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className="space-y-3">
      <div
        className="cuts-episode-list"
        role="radiogroup"
        aria-label={t("회차 선택", "Choose an episode")}
      >
        {filteredEpisodes.map((episode) => {
          const checked =
            selected?.titleId === episode.titleId &&
            selected?.episodeNumber === episode.episodeNumber;
          const preview = buildCutsClip(episode, "preview");
          const remixAllowed = resolveRemixAllowed(episode, remixOverrides);
          return (
            <button
              key={`${episode.titleId}-ep${episode.episodeNumber}`}
              type="button"
              role="radio"
              aria-checked={checked}
              className={`cuts-episode-card${checked ? " cuts-episode-card--selected" : ""}`}
              onClick={() => onSelect(episode)}
            >
              {preview ? <img src={preview.thumbnailUrl} alt="" aria-hidden="true" /> : null}
              <span>
                <h3>{episode.title}</h3>
                <p>
                  {t("{{episode}}화", "Ep.{{episode}}").replace("{{episode}}", String(episode.episodeNumber))}
                  {preview ? ` · ${formatClipDuration(preview.durationMs)}` : ""}
                  {remixAllowed ? (
                    <span className="cuts-episode-card__remix">
                      <Shuffle size={13} aria-hidden="true" />
                      <span className="sr-only">{t("팬 리믹스 허용 중", "Fan remixes allowed")}</span>
                    </span>
                  ) : null}
                </p>
                <span className="sr-only">
                  {episode.episodeTitle} · {episode.author} · {t("{{panels}}개 패널", "{{panels}} panels").replace("{{panels}}", String(episode.panels.length))}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {filteredEpisodes.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-line bg-panel/50 px-4 py-3 text-xs text-fg-2">
          <span>{t("검색 조건에 맞는 회차가 없어요.", "No episodes match your filter.")}</span>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setRemixOnly(false);
            }}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-accent hover:border-accent/50"
          >
            {t("조건 초기화", "Reset filter")}
          </button>
        </div>
      ) : null}
      <details
        id="cuts-episode-finder"
        open={finderOpen}
        onToggle={(event) => setFinderOpen(event.currentTarget.open)}
        className={query !== "" || remixOnly ? undefined : TUCKED_FOLD}
      >
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <Search size={16} aria-hidden="true" /> {t("회차 찾기", "Find an episode")}
        </summary>
      <div
        data-testid="cuts-episode-filter-bar"
        className="flex flex-wrap items-center gap-2 pb-2"
      >
        <label className="relative flex min-w-52 flex-1 items-center">
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 text-fg-3" />
          <input
            type="search"
            data-testid="cuts-episode-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t("회차·작가 검색", "Search title or creator")}
            placeholder={t("작품명·회차 제목·작가 검색", "Search title, episode, or creator")}
            className="min-h-11 w-full rounded-lg border border-line bg-panel pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </label>
        <button
          type="button"
          data-testid="cuts-episode-remix-only-btn"
          aria-pressed={remixOnly}
          onClick={() => setRemixOnly((prev) => !prev)}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            remixOnly
              ? "border-accent bg-accent text-on-accent"
              : "border-line bg-panel text-fg-2 hover:border-accent/50"
          }`}
        >
          <Shuffle size={13} aria-hidden="true" />
          {t("팬 리믹스 허용만", "Remix allowed only")}
        </button>
      </div>
      </details>
    </div>
  );
}
