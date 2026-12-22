import { useState } from "react";

import { ManuscriptPageArt } from "./ManuscriptPageArt";
import { stageFromEpisodeState } from "./manuscript-wall-model";
import { deriveEpisodeStageStates } from "./production-episode-stage";
import type { EpisodeOperationsRow } from "./production-episode-operations";
import { formatProductionDday } from "./production-format";
import { episodeDeadlineHealthLabel, episodeStateLabel } from "./production-labels";
import { ProductionSceneFigure } from "./ProductionSceneFigure";
import { EPISODE_STAGES } from "./production-project-surfaces";
import "./manuscript-wall.css";
import "./production-frame.css";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const FIRST_EPISODES = 5;

/** 제작 단계 일곱 칸. 지나온 칸은 채우고 지금 칸은 굵게 둔다. */
function StageBar({ row }: { readonly row: EpisodeOperationsRow }) {
  const states = new Map(deriveEpisodeStageStates(row.episode).map((state) => [state.id, state.status]));
  return (
    <span className="episode-shelf__stages" aria-hidden="true">
      {EPISODE_STAGES.map((stage) => <span key={stage.id} data-status={states.get(stage.id) ?? "unknown"} />)}
    </span>
  );
}

function EpisodeTile({ row, onOpen }: { readonly row: EpisodeOperationsRow; readonly onOpen: (episodeId: string) => void }) {
  const bt = useBilingual("ProductionEpisodeShelf");
  const finished = row.episode.state === "published" || row.episode.state === "cancelled";
  const number = row.episodeNumber ? formatI18nTemplate(bt("{v0}화", "Ep. {v0}"), { v0: row.episodeNumber }) : row.episode.episodeId;
  const state = episodeStateLabel(row.episode.state, bt);
  const due = finished ? state : formatProductionDday(row.daysUntilRelease, bt);
  return (
    <li>
      <button type="button" className="episode-shelf__tile" data-health={row.health} onClick={() => onOpen(row.episode.episodeId)}
        aria-label={[number, row.title, state, finished ? null : due, episodeDeadlineHealthLabel(row.health, bt)].filter(Boolean).join(", ")}>
        <span className="episode-shelf__desk">
          <ManuscriptPageArt stage={stageFromEpisodeState(row.episode.state)} className="episode-shelf__page" />
          <span className="episode-shelf__number">{row.episodeNumber ?? "EP"}</span>
          {row.episode.openBlockerCount > 0 ? <span className="episode-shelf__alert">!</span> : null}
        </span>
        <StageBar row={row} />
        <span className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-sm font-semibold">{row.title}</span>
          <span className="episode-shelf__due">{due}</span>
        </span>
      </button>
    </li>
  );
}

/** 회차 선반. 원고 한 장이 단계만큼 채워진 그림으로 놓이고, 누르면 그 회차를 고치는 판이 열린다. */
export function ProductionEpisodeShelf({ rows, onOpen }: { readonly rows: readonly EpisodeOperationsRow[]; readonly onOpen: (episodeId: string) => void }) {
  const bt = useBilingual("ProductionEpisodeShelf");
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <ProductionSceneFigure scene="compartment"><span role="status">{bt("여기에 맞는 회차가 없어요", "No episodes here")}</span></ProductionSceneFigure>;
  const shown = all ? rows : rows.slice(0, FIRST_EPISODES);
  return (
    <section aria-label={bt("회차 운영 목록", "Episode schedules")}>
      <ul className="episode-shelf">{shown.map((row) => <EpisodeTile key={row.episode.id} row={row} onOpen={onOpen} />)}</ul>
      {shown.length < rows.length ? (
        <button type="button" className={buttonClass({ variant: "outline", className: "mt-4 min-h-11 w-full" })} onClick={() => setAll(true)}>
          {formatI18nTemplate(bt("더 보기 {v0}", "Show {v0} more"), { v0: rows.length - shown.length })}
        </button>
      ) : null}
    </section>
  );
}
