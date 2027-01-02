import type { ProductionProjectAggregate, ProductionTask, ProductionTaskStatus } from "@toonstudio/contracts/production";
import { Suspense } from "react";

import { ProductionTaskBulkEditor } from "./ProductionTaskBulkEditor";
import { ProductionTaskEditor } from "./ProductionTaskEditor";
import { ProductionWorkBoardDialogs } from "./ProductionWorkBoardDialogs";
import { ProductionWorkflowDesigner } from "./ProductionWorkflowDesigner";
import { BoardSelectionBar } from "./board/BoardSelectionBar";
import { BoardShortcutHelp } from "./board/BoardShortcutHelp";
import { BoardToast, type BoardToastMessage } from "./board/BoardToast";
import type { ProductionClientCommand } from "./production-api";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const ProductionTaskOutputEntry = lazyRetry(() => import("./ProductionTaskOutputEntry"), "ProductionWorkBoardTaskOutputEntry");

export function ProductionWorkBoardDragPreview({
  drag,
  dragTask,
  columnTitle,
  reason,
  bt,
}: {
  readonly drag: { readonly ids: readonly string[]; readonly kind: string } | null;
  readonly dragTask: ProductionTask | undefined;
  readonly columnTitle: string | null;
  readonly reason: string | null;
  readonly bt: (ko: string, en: string) => string;
}) {
  if (!drag || !columnTitle || reason === null) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="production-move-preview"
      className="pointer-events-none fixed inset-x-4 top-20 z-[170] mx-auto max-w-xl rounded-xl border border-accent bg-panel p-3 text-sm shadow-lg"
    >
      <strong className="break-words">
        {dragTask
          ? `${dragTask.title}${drag.ids.length > 1 ? ` ${formatI18nTemplate(bt("외 {v0}개", "+{v0} more"), { v0: String(drag.ids.length - 1) })}` : ""}`
          : `${drag.ids.length} ${bt("개 작업 이동", "tasks selected for moving")}`}
      </strong>
      <p className="mt-1 break-words">
        {columnTitle} · {reason}
      </p>
      {drag.kind === "keyboard" ? (
        <p className="mt-1 text-xs text-fg-2">{bt("Enter로 놓기 · Esc로 취소", "Enter to drop · Esc to cancel")}</p>
      ) : null}
    </div>
  );
}

export function ProductionWorkBoardOverlays({
  aggregate,
  canEdit,
  canManage,
  execute,
  visible,
  selection,
  selectedIds,
  selectedTasks,
  canBulkEdit,
  dialogBusy,
  dialogError,
  fieldClassName,
  bulkTarget,
  setBulkTarget,
  onSelectAll,
  onClearSelection,
  onMoveSelected,
  onOpenBulkEdit,
  toast,
  onDismissToast,
  helpOpen,
  onCloseHelp,
  bulkTasks,
  onCloseBulkTasks,
  onBulkSaved,
  workflowOpen,
  onCloseWorkflow,
  editor,
  onMoveOne,
  handoffReturnHref,
  onCloseEditor,
  generationOpen,
  generationEpisode,
  setGenerationEpisode,
  onCloseGeneration,
  previewTasks,
  onGenerate,
  creatingTasksLabel,
  saveViewOpen,
  viewName,
  setViewName,
  onCloseSaveView,
  onSaveView,
  savingViewLabel,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly canEdit: boolean;
  readonly canManage: boolean;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly visible: readonly ProductionTask[];
  readonly selection: readonly string[];
  readonly selectedIds: readonly string[];
  readonly selectedTasks: readonly ProductionTask[];
  readonly canBulkEdit: boolean;
  readonly dialogBusy: boolean;
  readonly dialogError: string | null;
  readonly fieldClassName: string;
  readonly bulkTarget: ProductionTaskStatus;
  readonly setBulkTarget: (status: ProductionTaskStatus) => void;
  readonly onSelectAll: () => void;
  readonly onClearSelection: () => void;
  readonly onMoveSelected: () => void;
  readonly onOpenBulkEdit: () => void;
  readonly toast: BoardToastMessage | null;
  readonly onDismissToast: () => void;
  readonly helpOpen: boolean;
  readonly onCloseHelp: () => void;
  readonly bulkTasks: readonly ProductionTask[] | null;
  readonly onCloseBulkTasks: () => void;
  readonly onBulkSaved: (count: number) => void;
  readonly workflowOpen: boolean;
  readonly onCloseWorkflow: () => void;
  readonly editor: { readonly task: ProductionTask; readonly isNew: boolean } | null;
  readonly onMoveOne: (task: ProductionTask, status: ProductionTaskStatus) => void;
  readonly handoffReturnHref: string | null | undefined;
  readonly onCloseEditor: () => void;
  readonly generationOpen: boolean;
  readonly generationEpisode: string;
  readonly setGenerationEpisode: (episodeId: string) => void;
  readonly onCloseGeneration: () => void;
  readonly previewTasks: readonly ProductionTask[];
  readonly onGenerate: () => Promise<void>;
  readonly creatingTasksLabel: string;
  readonly saveViewOpen: boolean;
  readonly viewName: string;
  readonly setViewName: (name: string) => void;
  readonly onCloseSaveView: () => void;
  readonly onSaveView: () => Promise<void>;
  readonly savingViewLabel: string;
}) {
  return (
    <>
      {canEdit && selection.length > 0 ? (
        <BoardSelectionBar
          visible={visible}
          selectedIds={selectedIds}
          canBulkEdit={canBulkEdit}
          busy={dialogBusy}
          target={bulkTarget}
          onTargetChange={setBulkTarget}
          onSelectAll={onSelectAll}
          onClear={onClearSelection}
          onMove={onMoveSelected}
          onBulkEdit={onOpenBulkEdit}
        />
      ) : null}
      <Suspense fallback={null}>
        <ProductionTaskOutputEntry
          aggregate={aggregate}
          task={selectedTasks.length === 1 ? selectedTasks[0] : null}
          canEdit={canEdit}
          execute={execute}
        />
      </Suspense>
      <BoardToast toast={toast} onDismiss={onDismissToast} />
      {helpOpen ? <BoardShortcutHelp onClose={onCloseHelp} /> : null}
      {bulkTasks ? (
        <ProductionTaskBulkEditor
          aggregate={aggregate}
          tasks={bulkTasks}
          canEdit={canEdit}
          execute={execute}
          onClose={onCloseBulkTasks}
          onSaved={onBulkSaved}
        />
      ) : null}
      {workflowOpen ? (
        <ProductionWorkflowDesigner
          aggregate={aggregate}
          canManage={canManage}
          execute={execute}
          onClose={onCloseWorkflow}
        />
      ) : null}
      {editor ? (
        <ProductionTaskEditor
          key={editor.task.id}
          aggregate={aggregate}
          task={editor.task}
          isNew={editor.isNew}
          presentation={editor.isNew ? "dialog" : "drawer"}
          onMoveStatus={editor.isNew ? undefined : (status) => onMoveOne(editor.task, status)}
          canEdit={canEdit}
          execute={execute}
          handoffReturnHref={handoffReturnHref}
          onClose={onCloseEditor}
        />
      ) : null}
      <ProductionWorkBoardDialogs
        aggregate={aggregate}
        canEdit={canEdit}
        canManage={canManage}
        dialogBusy={dialogBusy}
        dialogError={dialogError}
        fieldClassName={fieldClassName}
        generationOpen={generationOpen}
        generationEpisode={generationEpisode}
        setGenerationEpisode={setGenerationEpisode}
        onCloseGeneration={onCloseGeneration}
        previewTasks={previewTasks}
        onGenerate={onGenerate}
        creatingTasksLabel={creatingTasksLabel}
        saveViewOpen={saveViewOpen}
        viewName={viewName}
        setViewName={setViewName}
        onCloseSaveView={onCloseSaveView}
        onSaveView={onSaveView}
        savingViewLabel={savingViewLabel}
      />
    </>
  );
}
