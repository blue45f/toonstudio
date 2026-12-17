import { productionErrorMessage } from "./production-error-message";
import "./production-hub-i18n";
import { transitionProductionTaskBatch } from "@toonstudio/contracts/production-workflow";
import type {
  ProductionProjectAggregate,
  ProductionTask,
  ProductionTaskStatus,
  ProductionTaskTransition,
} from "@toonstudio/contracts/production";

/**
 * 모델 문구 번역자. 컴포넌트/훅이 `useT()` 기반 번역자를 주입하면 사전 키로 해소하고,
 * 주입이 없으면 한국어 원문(폴백)을 그대로 돌려줘 기존 호출부·테스트와 동일하게 동작한다.
 */
export type ProductionBoardMoveTranslate = (
  key: string,
  fallback: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

const defaultTranslate: ProductionBoardMoveTranslate = (_key, fallback, values) =>
  !values
    ? fallback
    : fallback.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
        Object.hasOwn(values, token) ? String(values[token]) : placeholder,
      );

export interface ProductionBoardMovePreview {
  readonly allowed: boolean;
  readonly reason: string;
  readonly transitions: readonly ProductionTaskTransition[];
  /** 이동이 허용될 때 도메인 규칙이 계산한 새 작업(상태·변경 시각). 낙관적 화면 갱신에 쓴다. */
  readonly changed: readonly ProductionTask[];
}

const DENIED = (reason: string): ProductionBoardMovePreview => ({ allowed: false, reason, transitions: [], changed: [] });

function evaluate(
  aggregate: ProductionProjectAggregate,
  transitions: readonly ProductionTaskTransition[],
  at: string,
  translate: ProductionBoardMoveTranslate,
): ProductionBoardMovePreview {
  try {
    const changed = transitionProductionTaskBatch(aggregate, transitions, at);
    return { allowed: true, reason: translate("productionHub.boardMove.available", "이동 가능"), transitions, changed };
  } catch (cause) {
    return DENIED(productionErrorMessage(cause, translate("productionHub.boardMove.checkFailed", "이동 조건을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.")));
  }
}

/** 모든 입력 방식이 실제 명령과 같은 도메인 규칙으로 이동을 검증한다. */
export function previewProductionBoardMove(
  aggregate: ProductionProjectAggregate,
  ids: readonly string[],
  target: ProductionTaskStatus,
  at: string,
  translate: ProductionBoardMoveTranslate = defaultTranslate,
): ProductionBoardMovePreview {
  if (!ids.length || ids.length > 200 || new Set(ids).size !== ids.length) {
    return DENIED(translate("productionHub.boardMove.selectRange", "이동할 작업을 중복 없이 1~200개 선택하세요."));
  }
  const byId = new Map(aggregate.tasks.map((task) => [task.id, task]));
  const transitions: ProductionTaskTransition[] = [];
  for (const id of ids) {
    const task = byId.get(id);
    if (!task) return DENIED(translate("productionHub.boardMove.taskChanged", "작업이 변경되었어요. 최신 보드에서 다시 선택하세요."));
    if (task.status !== target) transitions.push({ taskId: id, fromStatus: task.status, toStatus: target });
  }
  if (!transitions.length) return DENIED(translate("productionHub.boardMove.alreadySameStatus", "이미 같은 상태예요."));
  return evaluate(aggregate, transitions, at, translate);
}

/**
 * 방금 옮긴 카드를 원래 상태로 되돌릴 수 있는지 같은 규칙으로 검사한다.
 * 작업 상태는 앞으로만 흐르는 경우가 많아(예: 작업 중 → 준비는 없음) 되돌릴 수 없을 수 있다.
 * `aggregate`는 이동이 반영된 뒤의 데이터여야 한다.
 */
export function previewProductionBoardRevert(
  aggregate: ProductionProjectAggregate,
  moved: readonly ProductionTaskTransition[],
  at: string,
  translate: ProductionBoardMoveTranslate = defaultTranslate,
): ProductionBoardMovePreview {
  if (!moved.length) return DENIED(translate("productionHub.boardMove.noRevertTarget", "되돌릴 이동이 없어요."));
  const byId = new Map(aggregate.tasks.map((task) => [task.id, task]));
  const reversed: ProductionTaskTransition[] = [];
  for (const move of moved) {
    const task = byId.get(move.taskId);
    if (!task || task.status !== move.toStatus) return DENIED(translate("productionHub.boardMove.revertTaskChanged", "그 사이 작업이 바뀌어 되돌릴 수 없어요."));
    reversed.push({ taskId: move.taskId, fromStatus: move.toStatus, toStatus: move.fromStatus });
  }
  return evaluate(aggregate, reversed, at, translate);
}
