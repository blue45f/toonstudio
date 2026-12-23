import type { ProductionProjectAggregate, ProductionTask } from "@toonstudio/contracts/production";
import { Plus } from "lucide-react";
import { useState } from "react";

import type { ProductionClientCommand } from "./production-api";
import { productionProcessDisplayLabel } from "./production-labels";
import { dayCountLabel, deriveTaskTimeline, taskAssigneeNames, taskEpisodeNumber, taskProcessKey } from "./production-task-glance-model";
import { BOARD_COLUMNS, createProductionTaskDraft } from "./production-workboard-model";
import { ProductionTaskSheet, type OpenProductionTask } from "./ProductionTaskSheet";
import "./production-frame.css";
import "./production-task-glance.css";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const FIRST_TASKS = 5;
/** 한 칸에 그리는 종이 수. 더 많으면 맨 위 종이에 나머지를 적는다. */
const MAX_SHEETS = 8;
const STACK_COLUMNS = BOARD_COLUMNS.filter((column) => column.id !== "archive");

/**
 * 제작 보드의 첫 화면. 작업 하나가 종이 한 장이고, 칸마다 쌓인 높이가 일이 몰린 곳을 보여 준다.
 * 칸을 누르면 아래에 그 칸의 작업이 나오고, 작업을 누르면 옆 판에서 고친다.
 */
export function ProductionTaskStacks({ aggregate, canEdit, execute }: {
  readonly aggregate: ProductionProjectAggregate;
  readonly canEdit: boolean;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
}) {
  const bt = useBilingual("ProductionTaskStacks");
  const [now] = useState(() => new Date());
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<OpenProductionTask | null>(null);
  const stacks = STACK_COLUMNS.map((column) => ({
    column,
    title: bt(column.title, column.titleEn),
    tasks: aggregate.tasks.filter((task) => column.statuses.includes(task.status)),
  }));
  // 막힌 일이 있으면 그 칸부터, 없으면 지금 만드는 칸부터 연다.
  const first = ["blocked", "working", "queue"].map((id) => stacks.find((stack) => stack.column.id === id)).find((stack) => stack && stack.tasks.length > 0);
  const current = stacks.find((stack) => stack.column.id === picked) ?? first ?? stacks[0]!;
  const daysLeft = new Map(deriveTaskTimeline(aggregate.tasks, now).lines.map((line) => [line.task.id, line]));
  const ordered = [...current.tasks].sort((left, right) => (daysLeft.get(left.id)?.daysLeft ?? 9999) - (daysLeft.get(right.id)?.daysLeft ?? 9999));
  const shown = all ? ordered : ordered.slice(0, FIRST_TASKS);
  const describe = (task: ProductionTask) => [
    productionProcessDisplayLabel(taskProcessKey(task), bt),
    taskAssigneeNames(aggregate, task).join(", ") || bt("담당 없음", "Unassigned"),
  ].join(" · ");

  return (
    <div className="space-y-4">
      <div className="task-stacks" role="group" aria-label={bt("칸마다 쌓인 작업", "Tasks piled by column")}>
        {stacks.map(({ column, title, tasks }) => (
          <button
            key={column.id}
            type="button"
            className="task-stacks__column"
            data-column={column.id}
            aria-pressed={column.id === current.column.id}
            aria-label={formatI18nTemplate(bt("{v0} {v1}개", "{v0}, {v1} tasks"), { v0: title, v1: tasks.length })}
            onClick={() => { setPicked(column.id); setAll(false); }}
          >
            <span className="task-stacks__pile" aria-hidden="true">
              {tasks.slice(0, MAX_SHEETS).map((task, index) => (
                <span key={task.id} className="task-stacks__sheet" data-late={daysLeft.get(task.id)?.tone === "late" ? "" : undefined}>
                  {index === MAX_SHEETS - 1 && tasks.length > MAX_SHEETS ? `+${tasks.length - MAX_SHEETS + 1}` : taskEpisodeNumber(aggregate, task) ?? ""}
                </span>
              ))}
            </span>
            <strong aria-hidden="true">{tasks.length}</strong>
            <span className="task-stacks__name" aria-hidden="true">{title}</span>
          </button>
        ))}
      </div>
      <section aria-label={formatI18nTemplate(bt("{v0} 작업", "{v0} tasks"), { v0: current.title })}>
        {shown.length === 0 ? <p className="py-6 text-center text-sm text-fg-3">{bt("비어 있어요", "Nothing here")}</p> : null}
        {shown.map((task) => {
          const line = daysLeft.get(task.id);
          return (
            <button key={task.id} type="button" className="production-row" onClick={() => setOpen({ task, isNew: false })}>
              <span className="task-stacks__episode" data-column={current.column.id}>{taskEpisodeNumber(aggregate, task) ?? "–"}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{task.title}</span>
                <span className="block truncate text-xs text-fg-3">{describe(task)}</span>
              </span>
              <span className="task-due" data-tone={line?.tone}>{line && line.daysLeft !== null ? dayCountLabel(line.daysLeft) : ""}</span>
            </button>
          );
        })}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {shown.length < ordered.length ? (
            <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 flex-1" })} onClick={() => setAll(true)}>
              {formatI18nTemplate(bt("더 보기 {v0}", "Show {v0} more"), { v0: ordered.length - shown.length })}
            </button>
          ) : null}
          {canEdit ? (
            <button type="button" className={buttonClass({ variant: "quiet", className: "min-h-11" })} onClick={() => setOpen({ task: createProductionTaskDraft(aggregate, crypto.randomUUID()), isNew: true })}>
              <Plus className="size-4" aria-hidden="true" />{bt("작업 추가", "Add task")}
            </button>
          ) : null}
        </div>
      </section>
      <ProductionTaskSheet aggregate={aggregate} open={open} canEdit={canEdit} execute={execute} onClose={() => setOpen(null)} />
    </div>
  );
}
