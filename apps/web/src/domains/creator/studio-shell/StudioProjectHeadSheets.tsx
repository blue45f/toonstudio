import { ArrowRight, Brush, Columns2 } from "lucide-react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { WorkbenchSheet } from "./WorkbenchSheet";

export interface ShellEpisodeOption {
  readonly id: string;
  readonly episodeNumber: number;
  readonly title: string;
  readonly isLatest?: boolean;
}

/** 최근에 연 다른 작품으로 건너간다. */
export function StudioProjectSwitchSheet({ open, onClose, projects, projectHref }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly projects: readonly StudioProjectLibraryEntry[];
  readonly projectHref: (projectId: string) => string;
}) {
  const bt = useBilingual("StudioProjectSwitchSheet");
  const row = "flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-semibold hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent";
  return (
    <WorkbenchSheet title={bt("작품 바꾸기", "Switch project")} open={open} onClose={onClose}>
      <nav aria-label={bt("최근 프로젝트", "Recent projects")} className="grid gap-1" data-studio-project-switcher="true">
        {projects.map((project) => (
          <Link key={project.id} href={projectHref(project.id)} onClick={onClose} className={`${row} text-fg`}>
            <span className="min-w-0 flex-1 truncate">{project.title}</span>
          </Link>
        ))}
        <Link href="/studio" onClick={onClose} className={`${row} text-accent`}>
          <span className="min-w-0 flex-1">{bt("모든 작업 보기", "View all work")}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </nav>
    </WorkbenchSheet>
  );
}

/** 회차를 고르고 그 회차의 원고를 열거나, 콘티부터 채색까지 나란히 견준다. */
export function StudioProjectEpisodeSheet({ open, onClose, projectId, episodes, activeEpisode, onSelect, compareOpen, onToggleCompare }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly projectId: string;
  readonly episodes: readonly ShellEpisodeOption[];
  readonly activeEpisode: ShellEpisodeOption;
  readonly onSelect: (episodeId: string) => void;
  readonly compareOpen: boolean;
  /** 비교판을 그리지 않는 집중·설정·보관 화면에서는 넘기지 않는다. */
  readonly onToggleCompare?: () => void;
}) {
  const bt = useBilingual("StudioProjectEpisodeSheet");
  return (
    <WorkbenchSheet title={bt("회차", "Episodes")} open={open} onClose={onClose}>
      <div className="grid gap-3" data-studio-episode-switcher-bar="true">
        <select
          data-studio-episode-switcher="true"
          aria-label={bt("프로젝트 회차 전환", "Switch project episode")}
          value={activeEpisode.id}
          onChange={(event) => onSelect(event.target.value)}
          className="min-h-12 w-full rounded-xl border border-line-strong bg-panel px-3 text-base font-semibold text-fg tabular-nums"
        >
          {episodes.map((episode) => (
            <option key={episode.id} value={episode.id}>
              {episode.isLatest
                ? bt(`${episode.title} (최신화)`, `Ep.${episode.episodeNumber} ${episode.title} (Latest)`)
                : bt(episode.title, `Ep.${episode.episodeNumber} ${episode.title}`)}
            </option>
          ))}
        </select>
        <Link
          href={`/studio/canvas?episode=${encodeURIComponent(activeEpisode.id)}&project=${encodeURIComponent(projectId)}`}
          data-studio-episode-canvas-link="true"
          className={buttonClass({ size: "lg", className: "min-h-12 w-full gap-2 tabular-nums" })}
        >
          <Brush size={18} aria-hidden="true" />
          {bt(`${activeEpisode.episodeNumber}화 그리기`, `Draw ep.${activeEpisode.episodeNumber}`)}
        </Link>
        {onToggleCompare ? (
          <button
            type="button"
            data-studio-episode-compare-toggle="true"
            aria-expanded={compareOpen}
            onClick={() => { onToggleCompare(); onClose(); }}
            className={buttonClass({ variant: "outline", size: "lg", className: "min-h-12 w-full gap-2" })}
          >
            <Columns2 size={18} aria-hidden="true" />
            {compareOpen ? bt("단계 비교 닫기", "Hide stage compare") : bt("단계 나란히 보기", "Compare stages")}
          </button>
        ) : null}
      </div>
    </WorkbenchSheet>
  );
}
