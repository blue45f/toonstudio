import { ArrowDown, ArrowUpRight, Check, ChevronLeft, ChevronRight, FileStack, ListChecks, Minus } from "lucide-react";
import { Link } from "react-router-dom";

import type { EpisodeOperationsRow } from "./production-episode-operations";
import { episodeDeadlineHealthLabel, episodeStateLabel, type ProductionLocalize } from "./production-labels";
import { productionEpisodeRoomPath } from "./production-project-surfaces";
import { buildProductionReviewDeepLinkPath } from "./production-review-deep-link-model";
import { EPISODE_VIEWS, episodeManuscriptPath, taskBoardPath, type EpisodeView, type episodeViews } from "./production-work-focus";
import { ProductionDueTime, ProductionViewFilters } from "./ProductionWorkFocus";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function episodeCaption(row: EpisodeOperationsRow, bt: ProductionLocalize) {
  const number = row.episodeNumber;
  const id = number == null ? row.episode.episodeId : bt(`${number}화`, `Ep. ${number}`);
  const title = row.plan?.title.trim();
  return title ? `${id} · ${title}` : id;
}

export function episodeDetailsId(episodeId: string) {
  return `production-episode-details-${encodeURIComponent(episodeId)}`;
}

export function ProductionEpisodeNavigator({
  projectId, account, focus, now, onFilter, onSelect,
}: {
  readonly projectId: string;
  readonly account: boolean;
  readonly focus: ReturnType<typeof episodeViews>;
  readonly now: number;
  readonly onFilter: (view: EpisodeView) => void;
  readonly onSelect: (episodeId: string) => void;
}) {
  const bt = useBilingual("ProductionEpisodeNavigator");
  const { view, visible, groups, selected, index, selectedTasks } = focus;
  const episode = selected?.episode;
  const next = selectedTasks[0];
  const markers = episode ? [
    { label: bt("스토리 확정", "Story locked"), done: episode.storyLockApproved },
    { label: bt("콘티 확정", "Boards locked"), done: episode.thumbnailLockApproved },
    { label: bt("원고 연결", "Art linked"), done: Boolean(episode.visualRevisionRef) },
    { label: bt("공동 교정 승인", "Proof approved"), done: episode.jointProofApproved },
    { label: bt("게시 점검 통과", "Preflight passed"), done: episode.publicationPreflightPassed },
  ] : [];
  const move = (delta: number) => {
    const target = visible[index + delta];
    if (target) onSelect(target.episode.episodeId);
  };
  return (
    <header className="production-focus production-episode-nav">
      <div className="production-focus-tools">
        <h2>{bt("연재·회차 운영실", "Episode operations")}</h2>
        <ProductionViewFilters
          label={bt("회차 표시 범위", "Filter episodes")}
          keys={EPISODE_VIEWS}
          groups={groups}
          labels={{
            active: bt("진행 회차", "Active"),
            assigned: account ? bt("내 작업", "My tasks") : bt("내 역할 기준", "By role"),
            attention: bt("주의 필요", "Needs attention"),
            all: bt("전체", "All"),
          }}
          value={view}
          onChange={onFilter}
        />
      </div>
      {selected && episode ? (
        <>
          <div className="production-episode-pick">
            <button type="button" disabled={index <= 0} aria-label={bt("이전 회차", "Previous episode")} onClick={() => move(-1)}>
              <ChevronLeft aria-hidden="true" />
            </button>
            <select aria-label={bt("회차 선택", "Choose episode")} value={episode.episodeId} onChange={(event) => onSelect(event.currentTarget.value)}>
              {visible.map((row) => <option key={row.episode.id} value={row.episode.episodeId}>{episodeCaption(row, bt)}</option>)}
            </select>
            <button type="button" disabled={index >= visible.length - 1} aria-label={bt("다음 회차", "Next episode")} onClick={() => move(1)}>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <div className="production-episode-data" role="status" aria-atomic="true">
            <span className="sr-only">{episodeCaption(selected, bt)}</span>
            <strong>{episodeStateLabel(episode.state, bt)}</strong>
            <span>{bt("공정 진행률", "Progress")} {selected.progressPercent}%</span>
            {episode.state !== "published" && episode.state !== "cancelled" ? (
              <>
                <span>{episodeDeadlineHealthLabel(selected.health, bt)}</span>
                <span>{bt("게시 마감", "Publish by")}</span>
                <ProductionDueTime value={selected.releaseAt} now={now} bt={bt} />
              </>
            ) : null}
          </div>
          <ol className="production-episode-marks" aria-label={bt("회차별 확인 항목", "Episode checkpoints")}>
            {markers.map(({ label, done }) => (
              <li key={label} data-done={done}>
                {done ? <Check aria-hidden="true" /> : <Minus aria-hidden="true" />}
                {label}
                <span className="sr-only"> · {done ? bt("확인", "Confirmed") : bt("미확인", "Unconfirmed")}</span>
              </li>
            ))}
          </ol>
          {next ? (
            <Link className="production-episode-next" to={taskBoardPath(projectId, next.task.id)}>
              <span>{account ? bt("내 작업", "My tasks") : bt("역할별 작업", "Tasks for this role")} · {selectedTasks.length}</span>
              <strong>{next.task.title} <ArrowUpRight aria-hidden="true" /></strong>
              <ProductionDueTime value={next.task.dueAt} now={now} bt={bt} />
            </Link>
          ) : null}
          <div className="production-task-links">
            <Link className="production-work-link" data-primary="true" to={productionEpisodeRoomPath(projectId, episode.episodeId)} state={{ productionEpisodeView: view }}>
              {bt("회차 룸", "Episode room")} <ArrowUpRight aria-hidden="true" />
            </Link>
            <Link className="production-work-link" to={episodeManuscriptPath(projectId, episode.episodeId)}>
              <FileStack aria-hidden="true" />{bt("원고", "Manuscript")}
            </Link>
            <Link className="production-work-link" to={buildProductionReviewDeepLinkPath({ projectId, episodeId: episode.episodeId, taskId: next?.reviewRequested ? next.task.id : null })}>
              <ListChecks aria-hidden="true" />{bt("검수", "Review")}
            </Link>
            <button type="button" className="production-work-link" onClick={() => document.getElementById(episodeDetailsId(episode.episodeId))?.focus()}>
              <ArrowDown aria-hidden="true" />{bt("운영 상세", "Schedule details")}
            </button>
          </div>
        </>
      ) : (
        <p role="status">
          {groups.all.length ? bt("이 조건에 맞는 회차가 없어요. 전체에서 다른 회차를 선택하세요.", "No matches. Choose All to see every episode.") : bt("등록된 회차가 없어요.", "No episodes yet.")}
        </p>
      )}
    </header>
  );
}
