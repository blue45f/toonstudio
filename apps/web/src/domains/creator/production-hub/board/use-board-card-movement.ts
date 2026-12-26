import type { ProductionProjectAggregate, ProductionTask, ProductionTaskStatus } from "@toonstudio/contracts/production";
import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { SetURLSearchParams } from "react-router-dom";

import { previewProductionBoardMove } from "../production-board-move-preview";
import { resolveBoardRoleProcess, useBoardRoleDefaultFilters } from "../production-board-role-defaults";
import { FILTER_ONLY_KEYS } from "../production-board-view-keys";
import type { ProductionBoardColumn, ProductionBoardFilters } from "../production-workboard-model";

import { boardCardId, focusBoardCardById } from "./board-focus";
import { neighborBeforeId, placeInColumnOrder, withColumnOrder, type ProductionBoardOrder } from "./board-order";
import { boardWipForMove } from "./board-wip";
import type { useBoardActions } from "./use-board-actions";
import { useBoardDnd, type BoardDropTarget } from "./use-board-dnd";
import type { BoardMoveDirection } from "./use-board-shortcuts";

export function useBoardRoleDefaultsSync(
  aggregate: ProductionProjectAggregate,
  params: URLSearchParams,
  setParams: SetURLSearchParams,
) {
  const roleDefaults = useBoardRoleDefaultFilters();
  const roleDefaultAppliedRef = useRef(false);
  const [roleDefaultActive, setRoleDefaultActive] = useState(false);
  const availableProcesses = useMemo(
    () =>
      new Set([
        ...(aggregate.workflowProfile?.steps.map((step) => canonicalProductionProcessKey(step.key)) ?? []),
        ...aggregate.tasks.map((task) => canonicalProductionProcessKey(task.processKey)),
      ]),
    [aggregate],
  );
  useEffect(() => {
    if (!roleDefaults || roleDefaultAppliedRef.current) return;
    roleDefaultAppliedRef.current = true;
    if (FILTER_ONLY_KEYS.some((key) => params.has(key))) return;
    const next = new URLSearchParams(params);
    let applied = false;
    if (roleDefaults.focus && roleDefaults.focus !== "all") {
      next.set("boardFocus", roleDefaults.focus);
      applied = true;
    }
    if (roleDefaults.processCandidates) {
      const process = resolveBoardRoleProcess(roleDefaults.processCandidates, availableProcesses);
      if (process) {
        next.set("boardProcess", process);
        applied = true;
      }
    }
    if (applied) {
      setParams(next, { replace: true });
      setRoleDefaultActive(true);
    }
  }, [roleDefaults, params, setParams, availableProcesses]);

  return { roleDefaultActive, setRoleDefaultActive };
}

export function useBoardCardMovement({
  rootRef,
  projectId,
  filterKey,
  layout,
  group,
  canEdit,
  persistOrder,
  now,
  aggregate,
  dropColumns,
  filters,
  orderPruned,
  setOrder,
  setFilter,
  selectedIds,
  setSelection,
  pendingIds,
  columnFullIds,
  cellTasks,
  locate,
  actions,
  bt,
  modelTranslate,
}: {
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly projectId: string;
  readonly filterKey: string;
  readonly layout: "board" | "list" | "process";
  readonly group: string;
  readonly canEdit: boolean;
  readonly persistOrder: boolean;
  readonly now: number;
  readonly aggregate: ProductionProjectAggregate;
  readonly dropColumns: readonly ProductionBoardColumn[];
  readonly filters: ProductionBoardFilters;
  readonly orderPruned: ProductionBoardOrder;
  readonly setOrder: (next: ProductionBoardOrder) => void;
  readonly setFilter: (key: string, value: string) => void;
  readonly selectedIds: readonly string[];
  readonly setSelection: (ids: readonly string[]) => void;
  readonly pendingIds: ReadonlySet<string>;
  readonly columnFullIds: (column: ProductionBoardColumn) => readonly string[];
  readonly cellTasks: (column: ProductionBoardColumn, laneId: string | null) => readonly ProductionTask[];
  readonly locate: (taskId: string) => { columnId: string; laneId: string | null } | null;
  readonly actions: ReturnType<typeof useBoardActions>;
  readonly bt: (ko: string, en: string) => string;
  readonly modelTranslate: (
    key: string,
    fallback: string,
    values?: Readonly<Record<string, string | number>>,
  ) => string;
}) {
  const restoreFocusAfter = (taskId: string | null) => {
    if (!taskId) return;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (rootRef.current) focusBoardCardById(rootRef.current, taskId);
      }),
    );
  };

  const handleDrop = (ids: readonly string[], target: BoardDropTarget) => {
    if (!canEdit) return;
    const column = dropColumns.find((entry) => entry.id === target.columnId);
    if (!column) return;
    const byId = new Map(aggregate.tasks.map((task) => [task.id, task]));
    const moving = ids.filter((id) => byId.has(id));
    if (moving.length === 0) return;
    if (moving.some((id) => pendingIds.has(id))) {
      actions.show({ tone: "warning", message: bt("저장 중인 카드는 잠시 뒤에 옮길 수 있어요", "Wait a moment — that card is still saving") });
      return;
    }
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && rootRef.current?.contains(active)
      ? boardCardId(active.closest("[data-production-task]"))
      : null;
    const outside = moving.filter((id) => {
      const task = byId.get(id);
      return task ? !column.statuses.includes(task.status) : false;
    });
    const fullIds = columnFullIds(column);
    const nextIds = placeInColumnOrder(fullIds, moving, target.beforeId);
    const reordered = nextIds.some((id, index) => id !== fullIds[index]) || nextIds.length !== fullIds.length;
    const nextOrder = withColumnOrder(orderPruned, column.id, nextIds);
    const applyOrder = () => {
      setOrder(nextOrder);
      if (filters.sort !== "manual") setFilter("boardSort", "manual");
    };
    if (outside.length === 0) {
      if (!reordered) return;
      applyOrder();
      const message = bt("카드 순서를 바꿨어요.", "Card order updated.");
      actions.announce(message);
      actions.show({
        tone: "success",
        message,
        detail: persistOrder
          ? bt("‘직접 정렬’로 보여 드려요. 이 순서는 프로젝트에 저장되어 팀원도 같은 순서로 봐요.", "Now shown as Manual order. It's saved to the project, so your team sees the same order.")
          : bt("‘직접 정렬’로 보여 드려요. 샘플에서는 이 탭에서만 유지되고 새로고침하면 처음으로 돌아가요.", "Now shown as Manual order. In the sample it only lasts in this tab and resets on reload."),
        action: { label: bt("되돌리기", "Undo"), run: () => setOrder(orderPruned) },
      });
      restoreFocusAfter(focused);
      return;
    }
    void actions
      .moveStatus(outside, column.target as ProductionTaskStatus, {
        columnLabel: bt(column.title, column.titleEn),
        onOptimistic: applyOrder,
        onRollback: () => setOrder(orderPruned),
      })
      .then((saved) => {
        if (saved) setSelection([]);
      });
    restoreFocusAfter(focused);
  };

  const dropColumnIds = useMemo(() => dropColumns.map((column) => column.id), [dropColumns]);
  const dnd = useBoardDnd({
    root: rootRef,
    enabled: canEdit && layout === "board",
    contextKey: JSON.stringify([projectId, filterKey, layout, group]),
    columnIds: dropColumnIds,
    idsFor: (id) => (selectedIds.includes(id) ? selectedIds : [id]),
    locate,
    locked: (id) => pendingIds.has(id),
    onDrop: handleDrop,
  });
  const { drag } = dnd;

  const dragPreview = useMemo(() => {
    const target = drag?.target;
    if (!drag || !target) return null;
    const column = dropColumns.find((entry) => entry.id === target.columnId);
    if (!column) return null;
    const outside = drag.ids.filter((id) => {
      const task = aggregate.tasks.find((entry) => entry.id === id);
      return task ? !column.statuses.includes(task.status) : false;
    });
    if (outside.length === 0) {
      return { column, allowed: true, reason: bt("같은 열에서 순서만 바꿔요", "Only reorders within this column"), wip: [] as { text: string; over: boolean }[] };
    }
    const preview = previewProductionBoardMove(aggregate, outside, column.target, new Date(now).toISOString(), modelTranslate);
    const wip = boardWipForMove(aggregate, outside, column.target, bt)
      .filter((entry) => entry.limit !== null)
      .map((entry) => ({
        text: `${entry.name} ${entry.count + entry.incoming}/${entry.limit}`,
        over: entry.limit !== null && entry.count + entry.incoming > entry.limit,
      }));
    return { column, allowed: preview.allowed, reason: preview.reason, wip };
  }, [aggregate, bt, drag, dropColumns, now, modelTranslate]);

  const dropFor = (columnId: string, laneId: string | null) =>
    drag?.target && dragPreview && drag.target.columnId === columnId && (laneId === null || drag.target.laneId === laneId)
      ? { beforeId: drag.target.beforeId, allowed: dragPreview.allowed, reason: dragPreview.reason, wip: dragPreview.wip }
      : null;

  const moveCard = (taskId: string, direction: BoardMoveDirection) => {
    if (!canEdit || layout !== "board") return;
    const place = locate(taskId);
    if (!place) return;
    const ids = selectedIds.includes(taskId) ? selectedIds : [taskId];
    if (direction === "left" || direction === "right") {
      const index = dropColumns.findIndex((column) => column.id === place.columnId);
      const next = dropColumns[index + (direction === "right" ? 1 : -1)];
      if (!next) {
        actions.announce(bt("더 옮길 열이 없어요.", "There are no more columns that way."));
        return;
      }
      handleDrop(ids, { columnId: next.id, laneId: place.laneId, beforeId: null });
      return;
    }
    const column = dropColumns.find((entry) => entry.id === place.columnId);
    if (!column) return;
    const beforeId = neighborBeforeId(cellTasks(column, place.laneId).map((task) => task.id), taskId, direction === "up" ? -1 : 1);
    if (beforeId === undefined) {
      actions.announce(bt("이 열에서 더 옮길 곳이 없어요.", "Already at the edge of this column."));
      return;
    }
    handleDrop([taskId], { columnId: place.columnId, laneId: place.laneId, beforeId });
    restoreFocusAfter(taskId);
  };

  return {
    dnd,
    drag,
    dragPreview,
    dropFor,
    moveCard,
    restoreFocusAfter,
  };
}
