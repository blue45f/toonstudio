import "./production-hub-i18n";
import { Boxes, Compass, GitBranch, Layers3, Users, Workflow, type LucideIcon } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import {
  PRODUCTION_DEPARTMENTS, PRODUCTION_ROLE_LABELS, WEBTOON_PRODUCTION_PIPELINE,
  buildProductionRoleWorkcellBoard, inferProductionTaskDepartment, productionDepartment,
  type ProductionProjectAggregate,
  type ProductionTask, type ProductionTaskGate, type RoleAssignment,
} from "@toonstudio/contracts/production";
import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { productionToneClass, type ProductionTone } from "./production-tone";
import { hubText } from "./production-hub-text";
import {
  COMPLETED_DEPENDENCY_STATUSES, DEPARTMENT_ICONS, LENS_LABELS, STATUS_LABELS,
  assignmentLabel, coverageLabel, formatDay, healthTone,
  initials, scopeLabel, statusTone,
  type DepartmentFilter, type ProductionRoleLens,
} from "./production-role-workspace-model";

export function Pill({ children, tone = "neutral" }: { readonly children: ReactNode; readonly tone?: ProductionTone }) {
  return (
    <span className={cn("inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-xs font-semibold", productionToneClass(tone))}>
      {children}
    </span>
  );
}

export function MetricTile({
  label,
  value,
  detail,
  icon: Icon,
  tone = "neutral",
}: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly icon: LucideIcon;
  readonly tone?: ProductionTone;
}) {
  return (
    <div className={cn("rounded-2xl border p-3.5", productionToneClass(tone))}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide">{label}</p>
        <Icon className="size-4" aria-hidden="true" />
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-fg">{value}</p>
      <p className="mt-1 text-xs leading-5 text-fg-2">{detail}</p>
    </div>
  );
}

export function AssignmentAvatars({
  aggregate,
  assignmentIds,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly assignmentIds: readonly string[];
}) {
  if (assignmentIds.length === 0) return <span className="text-xs text-bad">{hubText("미배정")}</span>;
  return (
    <div className="flex items-center">
      {assignmentIds.slice(0, 3).map((assignmentId, index) => {
        const label = assignmentLabel(aggregate, assignmentId);
        return (
          <span
            key={assignmentId}
            title={label}
            className={cn(
              "flex size-7 items-center justify-center rounded-full border-2 border-panel bg-raised text-xs font-semibold text-fg",
              index > 0 && "-ml-2",
            )}
          >
            {initials(label)}
          </span>
        );
      })}
      {assignmentIds.length > 3 ? <span className="ml-1 text-xs text-fg-3">+{assignmentIds.length - 3}</span> : null}
    </div>
  );
}
export function TaskCard({
  aggregate,
  task,
  gate,
  selected,
  onSelect,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly task: ProductionTask;
  readonly gate: ProductionTaskGate;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const departmentKey = gate.departmentKey;
  const department = departmentKey ? productionDepartment(departmentKey) : null;
  const Icon = departmentKey ? DEPARTMENT_ICONS[departmentKey] : Boxes;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "w-full rounded-xl border p-3 text-left transition-colors",
        selected
          ? "border-accent/55 bg-accent-soft shadow-sm"
          : "border-line bg-panel hover:border-accent/35 hover:bg-raised",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg border", productionToneClass(statusTone(task.status)))}>
            <Icon className="size-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-accent">
              {department?.shortLabel ?? task.processKey} · {scopeLabel(task)}
            </p>
            <h3 className="mt-1 line-clamp-2 text-sm font-bold leading-5 text-fg">{task.title}</h3>
          </div>
        </div>
        <Pill tone={statusTone(task.status)}>{STATUS_LABELS[task.status]}</Pill>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <AssignmentAvatars aggregate={aggregate} assignmentIds={task.assignmentIds} />
        <span className={cn(
          "text-xs font-semibold",
          gate.overdue ? "text-bad" : gate.dueSoon ? "text-warn" : "text-fg-3",
        )}>
          {formatDay(task.dueAt)}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {gate.blockers.length > 0 ? <Pill tone="danger">{formatI18nTemplate(hubText("차단 {v0}"), { v0: gate.blockers.length })}</Pill> : null}
        {gate.warnings.length > 0 ? <Pill tone="warning">{formatI18nTemplate(hubText("주의 {v0}"), { v0: gate.warnings.length })}</Pill> : null}
        {task.dependencyTaskIds.length > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs text-fg-3">
            <GitBranch className="size-3" aria-hidden="true" />{" "}{formatI18nTemplate(hubText("선행 {v0}"), { v0: task.dependencyTaskIds.length })}
          </span>
        ) : null}
      </div>
    </button>
  );
}
export function ProductionCrewCoverage({
  aggregate,
  at = new Date().toISOString(),
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly at?: string;
}) {
  const t = useT();
  const board = useMemo(() => buildProductionRoleWorkcellBoard({ aggregate, at }), [aggregate, at]);
  const covered = board.workcells.filter((entry) => entry.coverage === "covered").length;
  const scheduled = board.workcells.filter((entry) => entry.coverage === "scheduled").length;
  const activeCells = board.workcells.filter((entry) => entry.openTaskCount > 0).length;
  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-accent">
            <Users className="size-4" aria-hidden="true" />
            <p className="text-xs font-semibold uppercase tracking-wide">Crew map</p>
          </div>
          <h2 className="mt-2 text-lg font-semibold text-fg">{hubText("담당 역할별 팀 커버리지")}</h2>
          <p className="mt-1 max-w-3xl text-xs leading-6 text-fg-2">
            {hubText("담당 역할 배정은 실제 기여, 권리, 보상과 분리하면서, 작업 범위별 책임자와 검수 공백을 빠르게 확인해요.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Pill tone={covered === PRODUCTION_DEPARTMENTS.length ? "success" : "warning"}>
            {formatI18nTemplate(hubText("{v0}/{v1} 현재 커버"), { v0: covered, v1: PRODUCTION_DEPARTMENTS.length })}
          </Pill>
          {scheduled > 0 ? <Pill tone="accent">{formatI18nTemplate(hubText("충원 예정 {v0}"), { v0: scheduled })}</Pill> : null}
          <Pill tone="accent">{formatI18nTemplate(hubText("활성 셀 {v0}"), { v0: activeCells })}</Pill>
        </div>
      </header>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {board.workcells.map((workcell) => {
          const Icon = DEPARTMENT_ICONS[workcell.department.key];
          const assignments = [
            ...workcell.assignmentIds,
            ...workcell.scheduledAssignmentIds,
          ]
            .map((assignmentId) => aggregate.assignments.find((entry) => entry.id === assignmentId))
            .filter((entry): entry is RoleAssignment => Boolean(entry));
          return (
            <article
              key={workcell.department.key}
              className={cn(
                "rounded-2xl border p-3.5",
                workcell.coverage === "unfilled" && workcell.openTaskCount > 0
                  ? "border-bad/35 bg-bad/10"
                  : "border-line bg-panel",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className={cn("flex size-9 items-center justify-center rounded-xl border", productionToneClass(healthTone(workcell.health)))}>
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <Pill tone={workcell.coverage === "covered"
                  ? "success"
                  : workcell.coverage === "scheduled"
                    ? "accent"
                    : "warning"}>
                  {coverageLabel(workcell.coverage)}
                </Pill>
              </div>
              <h3 className="mt-3 text-sm font-semibold text-fg">{workcell.department.label}</h3>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-3">{workcell.department.description}</p>
              <div className="mt-3 space-y-2">
                {assignments.slice(0, 3).map((assignment) => {
                  const person = assignmentLabel(aggregate, assignment.id);
                  const scheduled = Date.parse(assignment.startsAt) > Date.parse(at);
                  return (
                    <div key={assignment.id} className="flex items-center gap-2 rounded-lg bg-raised px-2.5 py-2">
                      <span className="flex size-7 items-center justify-center rounded-full bg-panel text-xs font-semibold text-accent">
                        {initials(person)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-fg">{person}</p>
                        <p className="truncate text-xs text-fg-3">
                          {PRODUCTION_ROLE_LABELS[assignment.roleType]}{assignment.lead ? hubText(" · 리드") : ""}
                        </p>
                      </div>
                      {scheduled ? <Pill tone="neutral">{hubText("예정")}</Pill> : null}
                    </div>
                  );
                })}
                {assignments.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-fg-3">
                    {t("productionHub.role.emptyAssignees", "배정된 인력이 없어요.")}
                  </p>
                ) : null}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs">
                <div className="rounded-lg bg-raised p-2"><p className="text-fg-3">{hubText("열린 작업")}</p><p className="mt-1 font-semibold text-fg">{workcell.openTaskCount}</p></div>
                <div className="rounded-lg bg-raised p-2"><p className="text-fg-3">{hubText("예상 공수")}</p><p className="mt-1 font-semibold text-fg">{workcell.likelyHours}h</p></div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
export function DepartmentSidebar({
  board,
  filter,
  roleLens,
  onChange,
}: {
  readonly board: ReturnType<typeof buildProductionRoleWorkcellBoard>;
  readonly filter: DepartmentFilter;
  readonly roleLens: ProductionRoleLens;
  readonly onChange: (value: DepartmentFilter) => void;
}) {
  return (
    <nav aria-label={hubText("직군 작업 셀")} className="rounded-2xl border border-line bg-card p-2.5">
      <button
        type="button"
        aria-pressed={filter === "lens"}
        onClick={() => onChange("lens")}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-bold",
          filter === "lens" ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
        )}
      >
        <Compass className="size-4" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{LENS_LABELS[roleLens]}</span>
      </button>
      <button
        type="button"
        aria-pressed={filter === "all"}
        onClick={() => onChange("all")}
        className={cn(
          "mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-bold",
          filter === "all" ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
        )}
      >
        <Workflow className="size-4" aria-hidden="true" />
        <span className="min-w-0 flex-1">{hubText("전체 직군")}</span>
        <span>{board.workcells.reduce((sum, entry) => sum + entry.openTaskCount, 0)}</span>
      </button>
      <div className="my-2 h-px bg-line" />
      <div className="space-y-1">
        {board.workcells.map((workcell) => {
          const Icon = DEPARTMENT_ICONS[workcell.department.key];
          return (
            <button
              key={workcell.department.key}
              type="button"
              aria-pressed={filter === workcell.department.key}
              onClick={() => onChange(workcell.department.key)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition-colors",
                filter === workcell.department.key
                  ? "bg-accent-soft font-bold text-accent"
                  : "text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <span className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-lg border",
                productionToneClass(healthTone(workcell.health)),
              )}>
                <Icon className="size-3.5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 truncate">{workcell.department.shortLabel}</span>
              <span className="font-bold">{workcell.openTaskCount}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function PipelineView({
  aggregate,
  board,
  tasks,
  selectedTaskId,
  onSelectTask,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly board: ReturnType<typeof buildProductionRoleWorkcellBoard>;
  readonly tasks: readonly ProductionTask[];
  readonly selectedTaskId: string | null;
  readonly onSelectTask: (taskId: string) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-fg">{hubText("웹툰 표준 공정")}</h2>
            <p className="mt-1 text-xs leading-6 text-fg-2">
              {hubText("선화와 배경은 콘티 뒤에 병렬로 진행하고, 채색부터 다시 하나의 통합 정본으로 합류해요.")}
            </p>
          </div>
          <Pill tone="accent">{formatI18nTemplate(hubText("직군 간 인수인계 {v0}단계"), { v0: WEBTOON_PRODUCTION_PIPELINE.length - 1 })}</Pill>
        </div>
        <div className="mt-4 overflow-x-auto pb-2">
          <div className="grid min-w-[72rem] grid-cols-8 gap-2">
            {WEBTOON_PRODUCTION_PIPELINE.map((stage, index) => {
              const Icon = DEPARTMENT_ICONS[stage.departmentKey];
              const stageTasks = tasks.filter((task) =>
                inferProductionTaskDepartment(task, aggregate.assignments) === stage.departmentKey);
              const blocked = stageTasks.filter((task) =>
                (board.taskGates[task.id]?.blockers.length ?? 0) > 0 || task.status === "blocked").length;
              const done = stageTasks.filter((task) => COMPLETED_DEPENDENCY_STATUSES.has(task.status)).length;              const progress = stageTasks.length > 0 ? Math.round((done / stageTasks.length) * 100) : 0;
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => stageTasks[0] && onSelectTask(stageTasks[0].id)}
                  disabled={stageTasks.length === 0}
                  className={cn(
                    "relative rounded-2xl border p-3 text-left transition-colors",
                    stageTasks.some((task) => task.id === selectedTaskId)
                      ? "border-accent/55 bg-accent-soft"
                      : "border-line bg-panel hover:border-accent/35 hover:bg-raised",
                    stageTasks.length === 0 && "cursor-default opacity-55",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-8 items-center justify-center rounded-xl bg-raised text-accent">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-semibold text-fg-3">{String(index + 1).padStart(2, "0")}</span>
                  </div>
                  <p className="mt-3 text-xs font-semibold text-fg">{stage.label}</p>
                  <p className="mt-1 text-xs text-fg-3">{formatI18nTemplate(hubText("{v0}작업 · 차단 {v1}"), { v0: stageTasks.length, v1: blocked })}</p>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-4 text-fg-3">
                    {stage.dependsOnDepartmentKeys.length > 0
                      ? formatI18nTemplate(hubText("입력: {v0}"), { v0: stage.dependsOnDepartmentKeys.map((key) => productionDepartment(key).shortLabel).join(" + ") })
                      : hubText("프로젝트·회차 기획 정본")}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </section>
      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-fg">{hubText("공정별 작업 목록")}</h2>
            <p className="mt-1 text-xs text-fg-2">{hubText("카드를 선택하면 오른쪽 상세에서 담당, 검수, 상태를 변경해요.")}</p>
          </div>
          <Pill>{formatI18nTemplate(hubText("{v0}작업"), { v0: tasks.length })}</Pill>
        </div>
        <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              aggregate={aggregate}
              task={task}
              gate={board.taskGates[task.id]}
              selected={selectedTaskId === task.id}
              onSelect={() => onSelectTask(task.id)}
            />
          ))}
          {tasks.length === 0 ? (
            <div className="col-span-full rounded-xl border border-dashed border-line p-8 text-center">
              <p className="text-sm font-bold text-fg">{t("productionHub.role.emptyProcessTasks", "표시할 공정 작업이 없어요.")}</p>
              <p className="mt-1 text-xs text-fg-3">{hubText("회차 필터를 바꾸거나 직군 작업을 추가해 주세요.")}</p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
export function EmptyInspector() {
  return (
    <aside className="rounded-2xl border border-dashed border-line bg-card p-6 text-center">
      <Layers3 className="mx-auto size-8 text-fg-3" aria-hidden="true" />
      <p className="mt-3 text-sm font-semibold text-fg">{hubText("작업을 선택해 주세요")}</p>
      <p className="mt-1 text-xs leading-5 text-fg-3">
        {hubText("담당자, 입력 정본, 선행 작업, 검수자와 다음 단계 조건을 확인할 수 있어요.")}
      </p>
    </aside>
  );
}
