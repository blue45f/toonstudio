import { ArrowUpRight, FileStack, ListChecks } from "lucide-react";
import { useId, useMemo } from "react";
import { Link } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { productionProcessLabel, taskStatusLabel } from "./production-labels";
import { DASHBOARD_LIMITS, type ProductionDashboardTodo } from "./production-project-dashboard-model";
import { buildProductionReviewDeepLinkPath } from "./production-review-deep-link-model";
import { episodeManuscriptPath, taskBoardPath, TASK_VIEWS, taskViews } from "./production-work-focus";
import { ProductionDueTime, ProductionViewFilters } from "./ProductionWorkFocus";
import { useProductionWorkFocus } from "./use-production-work-focus";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function ProductionTaskQueue({
  aggregate, todos, now,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly todos: readonly ProductionDashboardTodo[];
  readonly now: number;
}) {
  const bt = useBilingual("ProductionTaskQueue");
  const { params, change } = useProductionWorkFocus();
  const listId = useId();
  const { view, groups, visible } = taskViews(todos, params.get("todoView"));
  const expanded = params.get("todoList") === "all";
  const displayed = expanded ? visible : visible.slice(0, DASHBOARD_LIMITS.todos);
  const episodes = useMemo(() => {
    const plans = new Map<string, ProductionProjectAggregate["episodePlans"][number]>();
    for (const plan of aggregate.episodePlans) {
      if ((plans.get(plan.episodeId)?.revision ?? -1) < plan.revision) plans.set(plan.episodeId, plan);
    }
    return new Map(aggregate.episodes.map(({ episodeId }) => [episodeId, plans.get(episodeId)?.episodeNumber]));
  }, [aggregate.episodePlans, aggregate.episodes]);
  if (!todos.length) return <p className="text-sm text-fg-2">{bt("지금 맡은 열린 작업이 없어요.", "You have no open tasks right now.")}</p>;

  return (
    <div className="production-focus">
      <div className="production-focus-tools">
        <ProductionViewFilters
          keys={TASK_VIEWS}
          groups={groups}
          labels={{ all: bt("전체", "All"), assigned: bt("담당", "Assigned"), review: bt("검수할 차례", "To review"), overdue: bt("기한 지남", "Overdue") }}
          label={bt("할 일 표시 범위", "Filter tasks")}
          value={view}
          onChange={(key) => change({ todoView: key === "all" ? null : key, todoList: null })}
        />
        {visible.length > DASHBOARD_LIMITS.todos ? (
          <button
            type="button"
            className="production-work-link"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => change({ todoList: expanded ? null : "all" })}
          >
            {expanded
              ? bt("다섯 건만 보기", "Show first five")
              : bt(`${visible.length}건 모두 보기`, `Show all ${visible.length}`)}
          </button>
        ) : null}
      </div>
      <p role="status" className={visible.length ? "sr-only" : "py-4 text-sm"}>
        {visible.length
          ? bt(`마감순 ${visible.length}건 중 ${displayed.length}건 표시`, `Showing ${displayed.length} of ${visible.length} by deadline`)
          : bt("이 조건에 맞는 할 일이 없어요.", "No tasks match this filter.")}
      </p>
      <ul id={listId} className="production-task-list">
        {displayed.map(({ task, episodeId, reviewRequested }) => {
          const episode = episodeId && episodes.has(episodeId) ? episodeId : null;
          const number = episode ? episodes.get(episode) : null;
          const episodeLabel = number == null ? episode : bt(`${number}화`, `Ep. ${number}`);
          return (
            <li key={task.id}>
              <ProductionDueTime value={task.dueAt} now={now} bt={bt} />
              <Link className="production-task-title" to={taskBoardPath(aggregate.projectId, task.id)}>
                <strong>{task.title} <ArrowUpRight aria-hidden="true" /></strong>
                <span>{[episodeLabel, productionProcessLabel(aggregate, task.processKey, bt), taskStatusLabel(task.status, bt)].filter(Boolean).join(" · ")}</span>
              </Link>
              {episode || reviewRequested ? (
                <div className="production-task-links">
                  {episode ? (
                    <Link className="production-work-link" to={episodeManuscriptPath(aggregate.projectId, episode)}>
                      <FileStack aria-hidden="true" />
                      {bt("원고", "Manuscript")}<span className="sr-only"> · {task.title}</span>
                    </Link>
                  ) : null}
                  {reviewRequested ? (
                    <Link
                      className="production-work-link"
                      to={buildProductionReviewDeepLinkPath({ projectId: aggregate.projectId, taskId: task.id, episodeId: episode })}
                    >
                      <ListChecks aria-hidden="true" />
                      {bt("검수", "Review")}<span className="sr-only"> · {task.title}</span>
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
