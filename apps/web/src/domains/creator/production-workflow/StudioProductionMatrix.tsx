import { useMemo } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { ProductionStage, ProductionTask, ProductionWorkspace } from "./studio-production-workspace-runtime";
import {
  PRODUCTION_APPROVAL_LABELS,
  PRODUCTION_BOARD_PROCESS_LABELS,
  PRODUCTION_BOARD_PROCESSES,
  buildProductionBoard,
} from "./studio-production-board";

/**
 * 회차→컷→공정 보드. 셀마다 담당자·검토자·버전·승인 상태를 함께 보여 주고,
 * 공정별 병목(막힘·기한 지남·미배정·진행 중)을 표 위에 요약한다.
 */
export function StudioProductionMatrix({ workspace, tasks, labels: _labels, onOpen }: {
  readonly workspace: ProductionWorkspace; readonly tasks: readonly ProductionTask[];
  readonly labels: Readonly<Record<ProductionStage,string>>; readonly onOpen: (taskId: string) => void;
}) {
  const bt = useBilingual("StudioProductionMatrix");
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const board = useMemo(
    () => buildProductionBoard({ ...workspace, tasks }, today),
    [workspace, tasks, today],
  );
  const status = { todo: bt("할 일", "To do"), doing: bt("진행 중", "In progress"), blocked: bt("확인 필요", "Blocked"), done: bt("작업 완료", "Task complete") };
  if (!tasks.length) return null;
  const bottleneck = board.bottleneck;
  return <section className="min-w-0 space-y-3" aria-label={bt("회차 컷 공정 보드", "Episode cut process board")} data-production-board="true">
    <p className="text-xs leading-relaxed text-fg-2">{bt("작업을 누르면 기존 편집 목록으로 이동해요. 작업 완료와 원고 승인은 서로 달라요.", "Select a task to open its existing editor. Task completion is not manuscript approval.")}</p>
    <ul aria-label={bt("공정별 병목", "Bottleneck by process")} className="flex flex-wrap gap-2">
      {board.processes.map((entry) => <li key={entry.process}
        className={bottleneck?.process === entry.process && entry.score > 0
          ? "rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-fg"
          : "rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2"}>
        <strong className="text-sm text-fg">{PRODUCTION_BOARD_PROCESS_LABELS[entry.process]}</strong>{" "}
        {bt(`열림 ${entry.openCount} · 진행 ${entry.doingCount} · 막힘 ${entry.blockedCount} · 기한 지남 ${entry.overdueCount} · 미배정 ${entry.unassignedCount}`,
          `open ${entry.openCount} · doing ${entry.doingCount} · blocked ${entry.blockedCount} · overdue ${entry.overdueCount} · unassigned ${entry.unassignedCount}`)}
        {bottleneck?.process === entry.process && entry.score > 0
          ? <span className="ml-1 font-semibold text-bad">{bt("병목", "Bottleneck")}</span> : null}
      </li>)}
    </ul>
    {board.otherStageTaskCount > 0 ? <p role="status" className="text-xs text-fg-2">
      {bt(`기획·대본·게시 등 다섯 공정 밖 작업 ${board.otherStageTaskCount}개는 작업 목록에서 확인해요.`,
        `${board.otherStageTaskCount} tasks outside the five processes stay in the task list.`)}
    </p> : null}
    {board.assigneeLoad.length > 0 ? <p className="text-xs text-fg-2">
      {bt("담당자별 열린 작업", "Open work by assignee")}: {board.assigneeLoad.map((entry) =>
        `${entry.name} ${entry.openCount}${entry.blockedCount > 0 ? ` (${bt("막힘", "blocked")} ${entry.blockedCount})` : ""}`).join(" · ")}
    </p> : null}
    <div className="max-w-full overflow-auto rounded-xl border border-line" role="region" aria-label={bt("가로로 이동할 수 있는 공정 표", "Horizontally scrollable production table")}>
      <table className="w-full border-collapse text-left text-xs">
        <caption className="sr-only">{bt("회차와 컷, 공정별 담당자와 승인 상태", "Tasks by episode, cut and process with assignees and approval")}</caption>
        <thead className="bg-panel"><tr><th scope="col" className="min-w-36 border-b border-line p-3">{bt("회차 · 컷", "Episode · cut")}</th>
          {PRODUCTION_BOARD_PROCESSES.map((process) => <th scope="col" className="min-w-48 border-b border-line p-3" key={process}>{PRODUCTION_BOARD_PROCESS_LABELS[process]}</th>)}
        </tr></thead>
        <tbody>{board.episodes.flatMap((episode) => episode.cuts.map((cut, cutIndex) => <tr key={`${episode.episodeId ?? "none"}:${cut.cutId ?? "common"}`}>
          <th scope="row" className="border-b border-line p-3 align-top">
            {cutIndex === 0 ? <span className="block text-sm font-semibold text-fg">{episode.title}</span> : null}
            <span className="block text-fg-2">{cut.title}</span>
            {cutIndex === 0 ? <span className="mt-1 inline-block rounded-md border border-line bg-card px-1.5 py-0.5 text-fg-2">
              {bt("회차 승인", "Episode approval")} {PRODUCTION_APPROVAL_LABELS[episode.approval]}
            </span> : null}
          </th>
          {cut.cells.map((cell) => <td key={cell.process} className="border-b border-line p-2 align-top">
            {cell.tasks.map((entry) => <button type="button" key={entry.task.id}
              className="mb-2 flex min-h-11 w-full max-w-72 flex-col gap-1 rounded-lg border border-line bg-card p-3 text-left hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              onClick={() => onOpen(entry.task.id)}
              aria-label={`${entry.task.title} · ${status[entry.task.status]} · ${entry.assigneeNames.join(", ") || entry.task.owner || bt("미배정", "Unassigned")}`}>
              <strong className="break-words text-sm">{entry.task.title}</strong>
              <span className="text-fg-2">{status[entry.task.status]} · {entry.assigneeNames.join(", ") || entry.task.owner || bt("미배정", "Unassigned")}</span>
              {entry.reviewerNames.length > 0 ? <span className="text-fg-2">{bt("검토", "Reviewer")} {entry.reviewerNames.join(", ")}</span> : null}
              <span className={entry.overdue ? "font-semibold text-bad" : "text-fg-2"}>
                {entry.task.due || bt("기한 미설정", "No due date")}{entry.overdue ? ` · ${bt("기한 지남", "overdue")}` : ""}
              </span>
              {entry.versionLabel ? <span className="break-all text-fg-3">{bt("버전", "Version")} {entry.versionLabel}</span> : null}
              {entry.task.blockedReason ? <span className="text-bad">{entry.task.blockedReason}</span> : null}
            </button>)}
            {cell.tasks.length > 0 ? <span className="inline-block rounded-md border border-line bg-panel px-1.5 py-0.5 text-fg-2">
              {PRODUCTION_APPROVAL_LABELS[cell.approval]}
            </span> : <span className="px-1 text-fg-3">—</span>}
          </td>)}
        </tr>))}</tbody>
      </table>
    </div>
  </section>;
}
