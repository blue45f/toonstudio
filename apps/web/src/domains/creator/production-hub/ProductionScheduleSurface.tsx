import { CalendarRange, Plus } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";

import { productionProcessDisplayLabel } from "./production-labels";
import type { ProductionSurfaceProps } from "./production-surface-props";
import { dayCountLabel, deriveTaskTimeline, taskAssigneeNames, taskProcessKey } from "./production-task-glance-model";
import { createProductionTaskDraft } from "./production-workboard-model";
import { ProductionFold } from "./ProductionFold";
import { ProductionSceneFigure } from "./ProductionSceneFigure";
import { ProductionTaskSheet, type OpenProductionTask } from "./ProductionTaskSheet";
import "./production-task-glance.css";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const ProductionScheduleWorkspace = lazyRetry(() => import("./ProductionScheduleWorkspace").then((module) => ({ default: module.ProductionScheduleWorkspace })), "ProductionScheduleWorkspace");
const FIRST_TASKS = 5;

/**
 * 일정 화면. 작업마다 한 줄이 시간 자 위에 놓이고 세로선이 오늘이다. 줄을 누르면 옆 판에서 고친다.
 * 캘린더·목록·워크로드·흐름과 여러 작업 한꺼번에 옮기기는 아래 "일정 작업실"에 접어 둔다.
 */
export function ProductionScheduleSurface({ aggregate, access, execute, executeStrict }: ProductionSurfaceProps) {
  const bt = useBilingual("ProductionScheduleSurface");
  const [now] = useState(() => new Date());
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<OpenProductionTask | null>(null);
  const timeline = useMemo(() => deriveTaskTimeline(aggregate.tasks, now), [aggregate.tasks, now]);
  const shown = all ? timeline.lines : timeline.lines.slice(0, FIRST_TASKS);
  return (
    <div className="space-y-4">
      <section aria-label={bt("마감 시간 줄", "Deadline timeline")}>
        {timeline.lines.length === 0 ? <ProductionSceneFigure scene="planboard">{bt("남은 작업이 없어요", "No open tasks")}</ProductionSceneFigure> : <div className="task-lines" style={{ "--task-today": timeline.today } as CSSProperties}>
          <div className="task-lines__ruler" aria-hidden="true">
            {timeline.ticks.map((tick) => <span key={tick.position}>{tick.label}</span>)}
          </div>
          <span className="task-lines__today" aria-hidden="true"><b>{bt("오늘", "Today")}</b></span>
          {shown.map(({ task, bar, daysLeft, tone }) => (
            <button key={task.id} type="button" className="task-lines__row" onClick={() => setOpen({ task, isNew: false })}>
              <span className="task-lines__text">
                <span className="truncate font-semibold">{task.title}</span>
                <span className="task-due" data-tone={tone}>{daysLeft === null ? bt("미정", "No date") : dayCountLabel(daysLeft)}</span>
              </span>
              <span className="task-lines__track" aria-hidden="true">
                <span
                  className="task-lines__bar"
                  data-tone={tone}
                  data-blocked={task.status === "blocked" || task.status === "paused" ? "" : undefined}
                  data-undated={bar ? undefined : ""}
                  style={bar ? { insetInlineStart: `${bar.start * 100}%`, inlineSize: `${bar.span * 100}%` } : undefined}
                />
              </span>
              <span className="sr-only">{productionProcessDisplayLabel(taskProcessKey(task), bt)} · {taskAssigneeNames(aggregate, task).join(", ") || bt("담당 없음", "Unassigned")}</span>
            </button>
          ))}
        </div>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {shown.length < timeline.lines.length ? (
            <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 flex-1" })} onClick={() => setAll(true)}>
              {formatI18nTemplate(bt("더 보기 {v0}", "Show {v0} more"), { v0: timeline.lines.length - shown.length })}
            </button>
          ) : null}
          {access.edit ? (
            <button type="button" className={buttonClass({ variant: "quiet", className: "min-h-11" })} onClick={() => setOpen({ task: createProductionTaskDraft(aggregate, crypto.randomUUID()), isNew: true })}>
              <Plus className="size-4" aria-hidden="true" />{bt("작업 추가", "Add task")}
            </button>
          ) : null}
        </div>
      </section>
      <ProductionFold icon={CalendarRange} label={bt("일정 작업실", "Schedule workspace")} testId="schedule-workspace" className="border-t">
        <ProductionScheduleWorkspace aggregate={aggregate} execute={execute} canEdit={access.edit} />
      </ProductionFold>
      <ProductionTaskSheet aggregate={aggregate} open={open} canEdit={access.edit} execute={executeStrict} onClose={() => setOpen(null)} />
    </div>
  );
}
