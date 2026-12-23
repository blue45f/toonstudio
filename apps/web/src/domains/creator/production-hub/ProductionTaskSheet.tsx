import type { ProductionProjectAggregate, ProductionTask, ProductionTaskStatus } from "@toonstudio/contracts/production";
import { useMemo } from "react";

import { BoardToast } from "./board/BoardToast";
import { useBoardActions } from "./board/use-board-actions";
import { useBoardOptimistic } from "./board/use-board-optimistic";
import type { ProductionClientCommand } from "./production-api";
import { BOARD_COLUMNS } from "./production-workboard-model";
import { ProductionTaskEditor } from "./ProductionTaskEditor";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

export interface OpenProductionTask {
  readonly task: ProductionTask;
  readonly isNew: boolean;
}

/** 줄이나 그림에서 고른 작업 하나를 옆 판에서 고친다. 상태 이동 규칙은 제작 보드와 같다. */
export function ProductionTaskSheet({ aggregate: serverAggregate, open, canEdit, execute, onClose }: {
  readonly aggregate: ProductionProjectAggregate;
  readonly open: OpenProductionTask | null;
  readonly canEdit: boolean;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly onClose: () => void;
}) {
  const bt = useBilingual("ProductionWorkBoard.interactions");
  const t = useT();
  const translate = useMemo(
    () => (key: string, fallback: string, values?: Readonly<Record<string, string | number>>) => (values ? t(key, values, fallback) : t(key, fallback)),
    [t],
  );
  const { view: aggregate, begin, settle } = useBoardOptimistic(serverAggregate);
  const actions = useBoardActions({ aggregate, canEdit, execute, begin, settle, bt, translate, onOpenWorkflow: undefined });
  const task = open ? (open.isNew ? open.task : aggregate.tasks.find((entry) => entry.id === open.task.id) ?? open.task) : null;
  const move = (status: ProductionTaskStatus) => {
    if (!task) return;
    const column = BOARD_COLUMNS.find((entry) => entry.statuses.includes(status));
    void actions.moveStatus([task.id], status, { columnLabel: column ? bt(column.title, column.titleEn) : status });
  };
  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">{actions.notice}</p>
      {open && task ? (
        <ProductionTaskEditor
          key={task.id}
          aggregate={aggregate}
          task={task}
          isNew={open.isNew}
          presentation={open.isNew ? "dialog" : "drawer"}
          onMoveStatus={open.isNew ? undefined : move}
          canEdit={canEdit}
          execute={execute}
          onClose={onClose}
        />
      ) : null}
      <BoardToast toast={actions.toast} onDismiss={actions.dismissToast} />
    </>
  );
}
