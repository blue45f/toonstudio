import {
  ClipboardCheck, Clock3, GitBranch, ListFilter, LockKeyhole, PanelTopOpen, Search, UserCheck, Users, Workflow,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import "./production-hub-i18n";
import {
  PRODUCTION_DEPARTMENTS, buildProductionRoleWorkcellBoard, inferProductionTaskDepartment,
  productionDepartment,
  type ProductionProjectAggregate,
} from "@toonstudio/contracts/production";
import type { ProductionClientCommand } from "./production-api";
import { ProductionRoleTaskInspector } from "./ProductionRoleTaskInspector";
import { buildProductionRoleDispatch } from "./production-role-dispatch";
import { productionErrorMessage } from "./production-error-message";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { productionScopeEpisodeId } from "./production-scope-episode";
import { hubText } from "./production-hub-text";
import {
  CLOSED_STATUSES, LENS_DEPARTMENTS, LENS_LABELS, REVIEW_STATUSES,
  STATUS_COLUMNS, assignmentLabel, scopeLabel,
  type DepartmentFilter, type ProductionRoleLens, type WorkspaceView,
} from "./production-role-workspace-model";
import {
  DepartmentSidebar, EmptyInspector, MetricTile, Pill, PipelineView, ProductionCrewCoverage, TaskCard,
} from "./ProductionRoleWorkspaceSections";

export { ProductionCrewCoverage } from "./ProductionRoleWorkspaceSections";
export type { ProductionRoleLens } from "./production-role-workspace-model";

export function ProductionRoleWorkspace({
  aggregate,
  roleLens,
  canEdit,
  execute,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly roleLens: ProductionRoleLens;
  readonly canEdit: boolean;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
}) {
  const bt = useBilingual("ProductionRoleWorkspace");
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTaskId = searchParams.get("task");
  const [view, setView] = useState<WorkspaceView>("workcells");
  const [departmentFilter, setDepartmentFilter] = useState<DepartmentFilter>("lens");
  const [episodeFilter, setEpisodeFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    aggregate.tasks.some((task) => task.id === requestedTaskId)
      ? requestedTaskId
      : aggregate.tasks[0]?.id ?? null,
  );
  const [at] = useState(() => new Date().toISOString());
  const board = useMemo(() => buildProductionRoleWorkcellBoard({ aggregate, at }), [aggregate, at]);
  const lensDepartmentKeys = LENS_DEPARTMENTS[roleLens];
  const queryKey = query.trim().toLocaleLowerCase("ko-KR");
  const episodeIds = useMemo(() => {
    const values = new Set<string>();
    for (const episode of aggregate.episodes) values.add(episode.episodeId);
    for (const task of aggregate.tasks) {
      const episodeId = productionScopeEpisodeId(task.scope);
      if (episodeId) values.add(episodeId);
    }
    return [...values].sort((left, right) => left.localeCompare(right, "ko-KR", { numeric: true }));
  }, [aggregate.episodes, aggregate.tasks]);
  const episodeTasks = useMemo(() => aggregate.tasks.filter((task) => {
    if (CLOSED_STATUSES.has(task.status) && task.status !== "done") return false;
    return episodeFilter === "all" || productionScopeEpisodeId(task.scope) === episodeFilter;
  }), [aggregate.tasks, episodeFilter]);
  const visibleTasks = useMemo(() => episodeTasks.filter((task) => {
    const departmentKey = inferProductionTaskDepartment(task, aggregate.assignments);
    const departmentMatch = departmentFilter === "all"
      || (departmentFilter === "lens" && departmentKey !== null && lensDepartmentKeys.includes(departmentKey))
      || departmentKey === departmentFilter;
    if (!departmentMatch) return false;
    if (!queryKey) return true;
    const people = [...task.assignmentIds, ...task.reviewerAssignmentIds]
      .map((assignmentId) => assignmentLabel(aggregate, assignmentId))
      .join(" ");
    return [task.title, task.processKey, scopeLabel(task), people]
      .join(" ")
      .toLocaleLowerCase("ko-KR")
      .includes(queryKey);
  }), [aggregate, departmentFilter, episodeTasks, lensDepartmentKeys, queryKey]);
  useEffect(() => {
    if (!requestedTaskId) return;
    const requestedTask = aggregate.tasks.find((task) => task.id === requestedTaskId);
    if (!requestedTask) return;
    const department = inferProductionTaskDepartment(requestedTask, aggregate.assignments);
    setSelectedTaskId(requestedTask.id);
    setView("workcells");
    setQuery("");
    setEpisodeFilter(productionScopeEpisodeId(requestedTask.scope) ?? "all");
    setDepartmentFilter(department ?? "all");
  }, [aggregate.assignments, aggregate.tasks, requestedTaskId]);
  useEffect(() => {
    if (requestedTaskId && aggregate.tasks.some((task) => task.id === requestedTaskId)) return;
    if (selectedTaskId && visibleTasks.some((task) => task.id === selectedTaskId)) return;
    setSelectedTaskId(visibleTasks[0]?.id ?? null);
  }, [aggregate.tasks, requestedTaskId, selectedTaskId, visibleTasks]);
  const selectTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    const next = new URLSearchParams(searchParams);
    next.set("task", taskId);
    setSearchParams(next, { replace: true });
  };
  const selectedTask = selectedTaskId
    ? aggregate.tasks.find((task) => task.id === selectedTaskId) ?? null
    : null;
  const selectedGate = selectedTask ? board.taskGates[selectedTask.id] : null;
  const blockedCount = episodeTasks.filter((task) =>
    task.status === "blocked" || (board.taskGates[task.id]?.blockers.length ?? 0) > 0).length;
  const reviewCount = episodeTasks.filter((task) => REVIEW_STATUSES.has(task.status)).length;
  const activeCellCount = board.workcells.filter((entry) => entry.openTaskCount > 0).length;
  const autoAssignable = useMemo(() => buildProductionRoleDispatch(aggregate, visibleTasks, at), [aggregate, at, visibleTasks]);
  const assigning = useRef(false);
  const [assignmentBusy, setAssignmentBusy] = useState(false);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const autoAssign = async () => {
    if (!canEdit || assigning.current || !autoAssignable.length) return;
    const currentPlan = buildProductionRoleDispatch(aggregate, visibleTasks, new Date().toISOString());
    if (!currentPlan.length) {
      setAssignmentError(bt("현재 배정 가능한 담당자가 없어요. 역할과 계약 기간을 확인해 주세요.", "No eligible assignee is currently available. Check roles and assignment dates."));
      return;
    }
    assigning.current = true;
    setAssignmentBusy(true);
    setAssignmentError(null);
    try {
      await execute({ type: "upsert-task-batch",
        tasks: currentPlan.map(({ task, assignmentId }) => ({ ...task, assignmentIds: [assignmentId] })),
        expectedTasks: currentPlan.map(({ task }) => task),
      }, formatI18nTemplate(bt("{v0}개 미배정 작업을 역할·업무량에 맞게 배치했어요.", "Assigned {v0} task(s) by role and workload."), { v0: currentPlan.length }));
    } catch (cause) {
      setAssignmentError(productionErrorMessage(cause, bt("담당 배정을 저장하지 못했어요. 다시 시도해 주세요.", "Could not save assignments. Try again.")));
    } finally { assigning.current = false; setAssignmentBusy(false); }
  };

  return (
    <div className="space-y-4">
      {assignmentError ? <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 p-3 text-sm text-fg">{assignmentError}</p> : null}
      <section className="overflow-hidden rounded-3xl border border-line bg-card">
        <div className="relative p-5 sm:p-6">
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <div className="flex items-center gap-2 text-accent">
                <Workflow className="size-4" aria-hidden="true" />
                <p className="text-xs font-semibold uppercase tracking-wide">Role-based production</p>
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
                {hubText("직군별 제작 셀과 인수인계를 한 화면에서")}
              </h1>
              <p className="mt-2 text-sm leading-7 text-fg-2">
                {hubText("스토리, 콘티, 선화, 배경, 채색, 식자, 편집 직군이 각자의 작업 queue를 가지면서, 승인된 산출물이 다음 직군의 고정 입력으로 이어져요.")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {autoAssignable.length > 0 ? (
                <button
                  type="button"
                  className={buttonClass({ variant: "outline", size: "sm" })}
                  disabled={!canEdit || assignmentBusy}
                  onClick={() => void autoAssign()}
                >
                  <UserCheck className="size-4" aria-hidden="true" /> {bt("업무량에 맞춰 배치", "Assign by workload")} {autoAssignable.length}
                </button>
              ) : null}
              <Pill tone={board.coverageGapDepartmentKeys.length > 0 ? "warning" : "success"}>
                {board.coverageGapDepartmentKeys.length > 0
                  ? formatI18nTemplate(hubText("인력 공백 {v0}"), { v0: board.coverageGapDepartmentKeys.length })
                  : hubText("핵심 직군 배치 완료")}
              </Pill>
            </div>
          </div>
        </div>
        <div className="border-t border-line bg-panel/70 p-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-line bg-card p-1" role="group" aria-label={hubText("제작 보기 방식")}>
              {([
                ["workcells", "직군 보드", ListFilter],
                ["pipeline", "공정 흐름", GitBranch],
                ["crew", "팀 구성", Users],
              ] as const).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={view === value}
                  onClick={() => setView(value)}
                  className={cn(
                    "flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors",
                    view === value ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
            <label className="flex min-h-10 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg-2">
              <PanelTopOpen className="size-4" aria-hidden="true" />
              <span className="sr-only">{hubText("회차 필터")}</span>
              <select
                aria-label={hubText("제작 회차 필터")}
                value={episodeFilter}
                onChange={(event) => setEpisodeFilter(event.target.value)}
                className="bg-transparent font-semibold text-fg outline-none"
              >
                <option value="all">{hubText("전체 회차")}</option>
                {episodeIds.map((episodeId) => (
                  <option key={episodeId} value={episodeId}>{episodeId}</option>
                ))}
              </select>
            </label>
            <label className="relative ml-auto min-w-[13rem] flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" aria-hidden="true" />
              <span className="sr-only">{hubText("제작 작업 검색")}</span>
              <input
                type="search"
                aria-label={hubText("제작 작업 검색")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={hubText("작업, 담당자, 회차 검색")}
                className="min-h-10 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent"
              />
            </label>
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricTile label={hubText("활성 작업 셀")} value={String(activeCellCount)} detail={formatI18nTemplate(hubText("{v0}개 직군 중"), { v0: PRODUCTION_DEPARTMENTS.length })} icon={Workflow} tone="accent" />
        <MetricTile label={hubText("차단 작업")} value={String(blockedCount)} detail={hubText("선행, 입력, 담당 조건")} icon={LockKeyhole} tone={blockedCount > 0 ? "danger" : "success"} />
        <MetricTile label={hubText("검수 대기")} value={String(reviewCount)} detail={hubText("내부·외부 검수 queue")} icon={ClipboardCheck} tone={reviewCount > 0 ? "warning" : "neutral"} />
        <MetricTile label={hubText("직군 공백")} value={String(board.coverageGapDepartmentKeys.length)} detail={hubText("열린 작업이 있는 미충원 셀")} icon={Users} tone={board.coverageGapDepartmentKeys.length > 0 ? "danger" : "success"} />
        <MetricTile label={hubText("예상 잔여 공수")} value={`${board.totalLikelyHours}h`} detail={hubText("열린 작업 likely 합계")} icon={Clock3} />
      </div>
      {view === "crew" ? (
        <ProductionCrewCoverage aggregate={aggregate} at={at} />
      ) : view === "pipeline" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start">
          <PipelineView
            aggregate={aggregate}
            board={board}
            tasks={episodeTasks.filter((task) => {
              if (!queryKey) return true;
              return [task.title, task.processKey, scopeLabel(task)]
                .join(" ")
                .toLocaleLowerCase("ko-KR")
                .includes(queryKey);
            })}
            selectedTaskId={selectedTaskId}
            onSelectTask={selectTask}
          />
          {selectedTask && selectedGate ? (
            <ProductionRoleTaskInspector
              key={`${aggregate.projectId}:${selectedTask.id}`}
              aggregate={aggregate}
              task={selectedTask}
              gate={selectedGate}
              canEdit={canEdit}
              execute={execute}
              at={at}
            />
          ) : <EmptyInspector />}
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[13rem_minmax(0,1fr)_21rem] xl:items-start">
          <DepartmentSidebar
            board={board}
            filter={departmentFilter}
            roleLens={roleLens}
            onChange={setDepartmentFilter}
          />
          <section className="min-w-0 rounded-2xl border border-line bg-card p-3">
            <header className="flex flex-wrap items-center justify-between gap-3 px-1 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-fg">
                  {departmentFilter === "all"
                    ? hubText("전체 직군 작업")
                    : departmentFilter === "lens"
                      ? LENS_LABELS[roleLens]
                      : productionDepartment(departmentFilter).label}
                </h2>
                <p className="mt-1 text-xs text-fg-3">
                  {formatI18nTemplate(hubText("{v0}개 작업 · 카드를 선택해 담당과 단계 게이트를 편집해요."), { v0: visibleTasks.length })}
                </p>
              </div>
              <Pill tone={blockedCount > 0 ? "warning" : "success"}>
                {blockedCount > 0 ? formatI18nTemplate(hubText("프로젝트 차단 {v0}"), { v0: blockedCount }) : hubText("공정 흐름 정상")}
              </Pill>
            </header>
            <div className="overflow-x-auto pb-1">
              <div className="grid min-w-[54rem] grid-cols-4 gap-2.5">
                {STATUS_COLUMNS.map((column) => {
                  const tasks = visibleTasks.filter((task) => column.statuses.includes(task.status));
                  return (
                    <section key={column.id} className="rounded-2xl border border-line bg-panel p-2.5">
                      <header className="mb-2.5 flex items-start justify-between gap-2 px-1">
                        <div>
                          <h3 className="text-xs font-semibold text-fg">{column.label}</h3>
                          <p className="mt-0.5 text-xs text-fg-3">{column.description}</p>
                        </div>
                        <Pill>{tasks.length}</Pill>
                      </header>
                      <div className="space-y-2">                        {tasks.map((task) => (
                          <TaskCard
                            key={task.id}
                            aggregate={aggregate}
                            task={task}
                            gate={board.taskGates[task.id]}
                            selected={selectedTaskId === task.id}
                            onSelect={() => selectTask(task.id)}
                          />
                        ))}
                        {tasks.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-fg-3">
                            {hubText("작업 없음")}
                          </div>
                        ) : null}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          </section>
          {selectedTask && selectedGate ? (
            <ProductionRoleTaskInspector
              key={`${aggregate.projectId}:${selectedTask.id}`}
              aggregate={aggregate}
              task={selectedTask}
              gate={selectedGate}
              canEdit={canEdit}
              execute={execute}
              at={at}
            />
          ) : <EmptyInspector />}
        </div>
      )}
    </div>
  );
}
