/**
 * 플롯라인×회차 매트릭스 표면 — 연표 탭에서 플롯라인 타임라인 아래에 붙는다.
 * 열 머리 원고 상태, 복선 심음·회수 예정, 캐릭터 등장 빈도를 한 표로 본다.
 */
import { useEffect, useMemo, useState } from "react";
import type { SeasonPlan } from "@toonstudio/contracts/production";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import {
  STUDIO_FORESHADOW_UPDATED_EVENT,
  readStudioForeshadowLedger,
  type ForeshadowSeed,
} from "./studio-foreshadow-ledger";
import type { PlotlineCard, PlotlineTrack } from "./studio-plotline-timeline";
import { buildPlotlineMatrix, plotlineMatrixHints } from "./studio-plotline-matrix";
import { deriveCharacterAppearancesFromPlans } from "./studio-story-planning-views";
import type { StudioStoryCharacter } from "./story-bible";

export interface StudioPlotlineMatrixPanelProps {
  readonly projectId: string;
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
  readonly tracks: readonly PlotlineTrack[];
  readonly cards: readonly PlotlineCard[];
  readonly characters: readonly StudioStoryCharacter[];
  readonly onOpenEpisode?: (episodeId: string) => void;
}

function readSeeds(projectId: string): readonly ForeshadowSeed[] {
  if (typeof window === "undefined") return [];
  try {
    return readStudioForeshadowLedger(window.localStorage, projectId)?.seeds ?? [];
  } catch {
    return [];
  }
}

export function StudioPlotlineMatrixPanel(props: StudioPlotlineMatrixPanelProps) {
  const bt = useBilingual("StudioPlotlineMatrixPanel");
  const [seeds, setSeeds] = useState<readonly ForeshadowSeed[]>(() =>
    readSeeds(props.projectId),
  );
  useEffect(() => {
    setSeeds(readSeeds(props.projectId));
    const onUpdated = () => setSeeds(readSeeds(props.projectId));
    window.addEventListener(STUDIO_FORESHADOW_UPDATED_EVENT, onUpdated);
    return () =>
      window.removeEventListener(STUDIO_FORESHADOW_UPDATED_EVENT, onUpdated);
  }, [props.projectId]);

  const matrix = useMemo(
    () =>
      buildPlotlineMatrix({
        season: props.season,
        plans: props.plans,
        tracks: props.tracks,
        cards: props.cards,
        foreshadowSeeds: seeds,
        characters: props.characters,
        appearances: deriveCharacterAppearancesFromPlans(props.plans),
      }),
    [props.season, props.plans, props.tracks, props.cards, props.characters, seeds],
  );
  const hints = plotlineMatrixHints(matrix);
  if (matrix.episodes.length === 0) return null;
  const characterName = new Map(
    props.characters.map((character) => [character.id, character.name]),
  );

  return (
    <section
      aria-label={bt("플롯라인과 회차 매트릭스", "Plotline by episode matrix")}
      className="space-y-3"
      data-plotline-matrix="true"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
          {bt("플롯라인 × 회차", "Plotlines × episodes")}
        </h3>
        <p className="text-xs text-fg-2 [word-break:keep-all]">
          {bt(
            `복선 심음 ${matrix.foreshadowCounts.planted} · 자라는 중 ${matrix.foreshadowCounts.growing} · 회수 ${matrix.foreshadowCounts.paidOff}`,
            `Foreshadowing planted ${matrix.foreshadowCounts.planted} · growing ${matrix.foreshadowCounts.growing} · paid off ${matrix.foreshadowCounts.paidOff}`,
          )}
        </p>
      </div>
      <div
        className="max-w-full overflow-auto rounded-xl border border-line"
        role="region"
        aria-label={bt("가로로 이동할 수 있는 플롯라인 표", "Horizontally scrollable plotline table")}
      >
        <table className="w-full border-collapse text-left text-xs">
          <caption className="sr-only">
            {bt("플롯라인별 회차 카드와 원고 상태", "Plotline cards by episode with manuscript status")}
          </caption>
          <thead className="bg-panel">
            <tr>
              <th scope="col" className="min-w-32 border-b border-line p-3">
                {bt("플롯라인", "Plotline")}
              </th>
              {matrix.episodes.map((episode) => (
                <th
                  key={episode.episodeId}
                  scope="col"
                  className="min-w-40 border-b border-line p-2 align-top"
                >
                  <button
                    type="button"
                    disabled={!props.onOpenEpisode}
                    onClick={() => props.onOpenEpisode?.(episode.episodeId)}
                    className="flex min-h-11 w-full flex-col items-start gap-1 rounded-lg px-2 py-1 text-left enabled:hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default"
                  >
                    <span className="text-sm font-semibold text-fg">
                      {episode.episodeNumber}화
                      {episode.title.trim() ? ` · ${episode.title.trim()}` : ""}
                    </span>
                    <span
                      className={
                        episode.settled
                          ? "rounded-md border border-good/40 bg-good/10 px-1.5 py-0.5 font-semibold text-good"
                          : "rounded-md border border-line bg-card px-1.5 py-0.5 text-fg-2"
                      }
                    >
                      {bt("원고", "Manuscript")} {episode.manuscriptStatusLabel}
                    </span>
                    {episode.foreshadow.planted.length > 0 ? (
                      <span className="text-fg-2">
                        {bt("복선 심음", "Planted")}{" "}
                        {episode.foreshadow.planted.map((seed) => seed.title).join(", ")}
                      </span>
                    ) : null}
                    {episode.foreshadow.payoffPlanned.length > 0 ? (
                      <span className={episode.foreshadow.overdue.length > 0 ? "font-semibold text-bad" : "text-fg-2"}>
                        {bt("회수 예정", "Payoff due")}{" "}
                        {episode.foreshadow.payoffPlanned.map((seed) => seed.title).join(", ")}
                        {episode.foreshadow.overdue.length > 0
                          ? ` · ${bt("예정 지남", "overdue")}`
                          : ""}
                      </span>
                    ) : null}
                    <span className="text-fg-3">
                      {episode.hasAppearanceRecord
                        ? episode.appearingCharacterIds
                            .map((id) => characterName.get(id) ?? id)
                            .join(", ") || bt("등장 태그 없음", "No appearance tags")
                        : bt("등장 미기록", "Appearances not recorded")}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.track.id}>
                <th scope="row" className="border-b border-line p-3 align-top">
                  <span className="block text-sm font-semibold text-fg">{row.track.label}</span>
                  <span className="text-fg-3">
                    {bt(
                      `${row.coveredEpisodeCount}/${matrix.episodes.length}회차 · 카드 ${row.cardCount}개`,
                      `${row.coveredEpisodeCount}/${matrix.episodes.length} episodes · ${row.cardCount} cards`,
                    )}
                  </span>
                </th>
                {row.cells.map((cell) => (
                  <td
                    key={cell.episodeId}
                    className={
                      cell.settledGap
                        ? "border-b border-line bg-bad/5 p-2 align-top"
                        : "border-b border-line p-2 align-top"
                    }
                  >
                    {cell.cards.length > 0 ? (
                      <ul className="space-y-1">
                        {cell.cards.map((card) => (
                          <li
                            key={card.id}
                            className="rounded-md border border-line bg-card px-2 py-1.5 text-fg"
                          >
                            {card.title}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className={cell.settledGap ? "font-semibold text-bad" : "text-fg-3"}>
                        {cell.settledGap ? bt("승인 회차인데 비어 있어요", "Empty in a settled episode") : "—"}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {matrix.characters.length > 0 ? (
        <ul
          aria-label={bt("캐릭터 등장 빈도", "Character appearance frequency")}
          className="flex flex-wrap gap-2"
        >
          {matrix.characters.map((character) => (
            <li
              key={character.characterId}
              className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2"
            >
              <strong className="text-sm text-fg">{character.name}</strong>{" "}
              {bt(
                `${character.appearedEpisodeCount}/${character.totalEpisodeCount}회차 등장`,
                `in ${character.appearedEpisodeCount}/${character.totalEpisodeCount} episodes`,
              )}
              {character.lastEpisodeNumber !== null
                ? ` · ${bt(`마지막 ${character.lastEpisodeNumber}화`, `last in ep. ${character.lastEpisodeNumber}`)}`
                : ` · ${bt("아직 등장 없음", "not appeared yet")}`}
              {character.currentGap !== null && character.currentGap > 0
                ? ` · ${bt(`${character.currentGap}회차째 안 보여요`, `absent for ${character.currentGap} recorded episodes`)}`
                : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {hints.map((hint) => (
        <p key={hint} role="status" className="text-xs text-fg-2 [word-break:keep-all]">
          {hint}
        </p>
      ))}
    </section>
  );
}
