/**
 * 보드의 저장 동작(상태 이동·제목 수정·카드 추가) 구현. React와 무관한 순수 팩토리라 그대로 테스트할 수 있다.
 *
 * 모든 동작은 기존 명령 경로(`ProductionClientCommand`)로 보낸다.
 * 화면은 먼저 바꾸고(낙관적 업데이트) 저장이 끝나면 덧씌움을 지운다. 실패하면 원래대로 돌아가고 이유를 알린다.
 * 성공한 이동·제목 수정은 도메인 규칙이 허용하는 경우에만 "되돌리기"를 함께 보여 준다.
 */
import type {
  ProductionProjectAggregate,
  ProductionTask,
  ProductionTaskStatus,
  ProductionTaskTransition,
} from "@toonstudio/contracts/production";

import type { ProductionClientCommand } from "../production-api";
import {
  previewProductionBoardMove,
  previewProductionBoardRevert,
  type ProductionBoardMovePreview,
  type ProductionBoardMoveTranslate,
} from "../production-board-move-preview";
import type { ProductionLocalize } from "../production-labels";

import { applyOptimisticOps, statusPatch, type ProductionTaskPatch } from "./board-optimistic";
import { boardWipForMove, boardWipOverflow } from "./board-wip";
import type { BoardToastMessage } from "./BoardToast";
import { productionErrorMessage } from "../production-error-message";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

export interface BoardActionContext {
  /** 낙관적 덧씌움이 적용된, 지금 화면에 보이는 프로젝트 데이터. */
  readonly aggregate: ProductionProjectAggregate;
  readonly canEdit: boolean;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly begin: (patches: ReadonlyMap<string, ProductionTaskPatch>, added?: readonly ProductionTask[]) => number;
  readonly settle: (id: number) => void;
  readonly bt: ProductionLocalize;
  /** 이동 미리 보기 사유 문구 번역자. 없으면 모델 기본값(한국어 원문)을 쓴다. */
  readonly translate?: ProductionBoardMoveTranslate;
  readonly show: (toast: Omit<BoardToastMessage, "id">) => void;
  readonly announce: (message: string) => void;
  /** 공정 설정 열기(한도 경고에서 바로 조정하도록). 권한이 없으면 undefined. */
  readonly onOpenWorkflow?: () => void;
}

export interface MoveStatusOptions {
  /** 도착 열 이름. 알림 문구에 쓴다. */
  readonly columnLabel: string;
  /** 화면을 먼저 바꿀 때 함께 할 일(예: 열 안 순서 저장). */
  readonly onOptimistic?: () => void;
  /** 저장에 실패해 되돌릴 때 함께 할 일. */
  readonly onRollback?: () => void;
}

export interface BoardActions {
  moveStatus(ids: readonly string[], status: ProductionTaskStatus, options: MoveStatusOptions): Promise<boolean>;
  rename(task: ProductionTask, title: string): Promise<boolean>;
  setDueDate(task: ProductionTask, dueAt: string | null): Promise<boolean>;
  setAssignees(task: ProductionTask, assignmentIds: readonly string[]): Promise<boolean>;
  addCards(tasks: readonly ProductionTask[]): Promise<boolean>;
}

function errorText(cause: unknown, fallback: string): string {
  return productionErrorMessage(cause, fallback);
}

/** `getContext`는 호출할 때마다 최신 화면 데이터와 콜백을 돌려줘야 한다(비동기 저장 중에도 오래된 값을 쓰지 않도록). */
export function createBoardActions(getContext: () => BoardActionContext): BoardActions {
  interface Commit {
    readonly message: string;
    readonly failure: string;
    readonly offerUndo: boolean;
    readonly onOptimistic?: () => void;
    readonly onRollback?: () => void;
  }

  /** 검증을 통과한 상태 전환을 낙관적으로 보여 주고 저장한다. 되돌리기 저장에도 같은 경로를 쓴다. */
  const commitTransitions = async (preview: ProductionBoardMovePreview, commit: Commit): Promise<boolean> => {
    const ctx = getContext();
    const patches = new Map(preview.changed.map((task) => [task.id, statusPatch(task)] as const));
    const opId = ctx.begin(patches);
    commit.onOptimistic?.();
    try {
      await ctx.execute({ type: "transition-task-batch", transitions: preview.transitions }, commit.message);
      ctx.announce(commit.message);
      const after = applyOptimisticOps(ctx.aggregate, [{ id: 0, patches, added: [] }]);
      const revert = commit.offerUndo ? previewProductionBoardRevert(after, preview.transitions, new Date().toISOString(), ctx.translate) : null;
      ctx.show({
        tone: "success",
        message: commit.message,
        action: revert?.allowed
          ? { label: ctx.bt("되돌리기", "Undo"), run: () => void undoTransitions(preview.transitions) }
          : undefined,
        detail:
          revert && !revert.allowed
            ? ctx.bt(
                "이 이동은 작업 상태 규칙상 되돌릴 수 없어요. 필요하면 '잠시 멈춤'이나 '막힘'을 거쳐 옮기세요.",
                "This step can't be undone under the status rules. Use Paused or Blocked first if you need to step back.",
              )
            : undefined,
      });
      return true;
    } catch (cause) {
      commit.onRollback?.();
      ctx.announce("");
      ctx.show({
        tone: "error",
        message: commit.failure,
        detail: errorText(cause, ctx.bt("변경을 저장하지 못했어요.", "Couldn't save the change.")),
      });
      return false;
    } finally {
      ctx.settle(opId);
    }
  };

  const undoTransitions = async (moved: readonly ProductionTaskTransition[]): Promise<void> => {
    const ctx = getContext();
    const preview = previewProductionBoardRevert(ctx.aggregate, moved, new Date().toISOString(), ctx.translate);
    if (!preview.allowed) {
      ctx.show({ tone: "warning", message: ctx.bt("이제는 되돌릴 수 없어요", "Can't undo anymore"), detail: preview.reason });
      return;
    }
    await commitTransitions(preview, {
      message: ctx.bt("이동을 되돌렸어요.", "Move undone."),
      failure: ctx.bt("되돌리지 못했어요", "Couldn't undo"),
      offerUndo: false,
    });
  };

  const moveStatus: BoardActions["moveStatus"] = async (ids, status, move) => {
    const ctx = getContext();
    if (!ctx.canEdit) return false;
    const preview = previewProductionBoardMove(ctx.aggregate, ids, status, new Date().toISOString(), ctx.translate);
    if (!preview.allowed) {
      const first = boardWipOverflow(boardWipForMove(ctx.aggregate, ids, status, ctx.bt))[0];
      ctx.show({
        tone: "warning",
        message: first
          ? formatI18nTemplate(ctx.bt("'{v0}' 공정은 동시에 {v1}개까지만 작업할 수 있어요", "'{v0}' allows only {v1} task(s) in progress at a time"), { v0: first.name, v1: String(first.limit) })
          : formatI18nTemplate(ctx.bt("'{v0}'(으)로 옮기지 못했어요", "Couldn't move to '{v0}'"), { v0: move.columnLabel }),
        detail: preview.reason,
        action:
          first && ctx.onOpenWorkflow ? { label: ctx.bt("공정 설정", "Workflow"), run: ctx.onOpenWorkflow } : undefined,
      });
      ctx.announce("");
      return false;
    }
    const count = preview.transitions.length;
    return commitTransitions(preview, {
      message: formatI18nTemplate(ctx.bt("{v0}개 작업을 {v1} 상태로 이동했어요.", "Moved {v0} task(s) to {v1}."), { v0: count, v1: move.columnLabel }),
      failure: ctx.bt("이동을 저장하지 못해 원래 자리로 되돌렸어요", "Couldn't save the move, so it was put back"),
      offerUndo: true,
      onOptimistic: move.onOptimistic,
      onRollback: move.onRollback,
    });
  };

  /**
   * 비승인 필드(제목·기한·담당자)의 카드 인라인 수정 공통 경로.
   * 화면을 먼저 바꾸고 기존 명령으로 저장하며, 성공하면 "되돌리기"를 함께 보여 준다.
   * `undo`는 성공 토스트에서 눌렸을 때 최신 카드로 옛 값을 다시 거는 콜백이다.
   */
  const commitFieldUpdate = async (
    task: ProductionTask,
    patch: ProductionTaskPatch,
    messages: { readonly success: string; readonly failure: string },
    undo: (fresh: ProductionTask) => void,
  ): Promise<boolean> => {
    const ctx = getContext();
    const opId = ctx.begin(new Map<string, ProductionTaskPatch>([[task.id, patch]]));
    try {
      await ctx.execute({ type: "upsert-task-batch", tasks: [{ ...task, ...patch }], expectedTasks: [task] }, messages.success);
      ctx.announce(messages.success);
      ctx.show({
        tone: "success",
        message: messages.success,
        action: {
          label: ctx.bt("되돌리기", "Undo"),
          run: () => {
            const fresh = getContext().aggregate.tasks.find((entry) => entry.id === task.id) ?? { ...task, ...patch };
            undo(fresh);
          },
        },
      });
      return true;
    } catch (cause) {
      ctx.announce("");
      ctx.show({
        tone: "error",
        message: messages.failure,
        detail: errorText(cause, ctx.bt("변경을 저장하지 못했어요.", "Couldn't save the change.")),
      });
      return false;
    } finally {
      ctx.settle(opId);
    }
  };

  const rename: BoardActions["rename"] = async (task, title) => {
    const ctx = getContext();
    const next = title.trim();
    if (!ctx.canEdit || !next || next === task.title) return false;
    return commitFieldUpdate(
      task,
      { title: next },
      {
        success: ctx.bt("제목을 바꿨어요.", "Title updated."),
        failure: ctx.bt("제목을 저장하지 못해 원래대로 되돌렸어요", "Couldn't save the title, so it was reverted"),
      },
      (fresh) => void rename(fresh, task.title),
    );
  };

  const setDueDate: BoardActions["setDueDate"] = async (task, dueAt) => {
    const ctx = getContext();
    if (!ctx.canEdit || dueAt === task.dueAt) return false;
    return commitFieldUpdate(
      task,
      { dueAt },
      {
        success: dueAt ? ctx.bt("기한을 바꿨어요.", "Due date updated.") : ctx.bt("기한을 지웠어요.", "Due date cleared."),
        failure: ctx.bt("기한을 저장하지 못해 원래대로 되돌렸어요", "Couldn't save the due date, so it was reverted"),
      },
      (fresh) => void setDueDate(fresh, task.dueAt),
    );
  };

  const setAssignees: BoardActions["setAssignees"] = async (task, assignmentIds) => {
    const ctx = getContext();
    const next = [...new Set(assignmentIds)];
    const unchanged =
      next.length === task.assignmentIds.length && next.every((id) => task.assignmentIds.includes(id));
    if (!ctx.canEdit || unchanged) return false;
    return commitFieldUpdate(
      task,
      { assignmentIds: next },
      {
        success: ctx.bt("담당자를 바꿨어요.", "Assignees updated."),
        failure: ctx.bt("담당자를 저장하지 못해 원래대로 되돌렸어요", "Couldn't save the assignees, so it was reverted"),
      },
      (fresh) => void setAssignees(fresh, task.assignmentIds),
    );
  };

  const addCards: BoardActions["addCards"] = async (tasks) => {
    const ctx = getContext();
    if (!ctx.canEdit || tasks.length === 0) return false;
    const opId = ctx.begin(new Map(), tasks);
    const message =
      tasks.length === 1
        ? ctx.bt("카드를 추가했어요. 초안 상태로 시작해요.", "Card added as a draft.")
        : formatI18nTemplate(ctx.bt("카드 {v0}장을 추가했어요. 초안 상태로 시작해요.", "Added {v0} draft cards."), { v0: tasks.length });
    try {
      await ctx.execute(
        { type: "upsert-task-batch", tasks, expectedAbsentTaskIds: tasks.map((task) => task.id) },
        message,
      );
      ctx.announce(message);
      ctx.show({ tone: "success", message });
      return true;
    } catch (cause) {
      ctx.announce("");
      ctx.show({
        tone: "error",
        message: ctx.bt("카드를 저장하지 못했어요. 입력한 제목은 그대로 두었어요", "Couldn't save the cards. Your text was kept"),
        detail: errorText(cause, ctx.bt("변경을 저장하지 못했어요.", "Couldn't save the change.")),
      });
      return false;
    } finally {
      ctx.settle(opId);
    }
  };

  return { moveStatus, rename, setDueDate, setAssignees, addCards };
}
