import { useEffect } from "react";
import type { SetURLSearchParams } from "react-router-dom";
import type { ProductionProjectAggregate, ProductionTask } from "@toonstudio/contracts/production";

import { clearProductionBoardTaskLink, isProductionHandoffTaskLink, readProductionBoardTaskLink } from "./production-handoff-task-link-model";

export function useProductionBoardTaskLink(
  aggregate: ProductionProjectAggregate,
  legacyTasks: readonly ProductionTask[],
  params: URLSearchParams,
  setParams: SetURLSearchParams,
  setFilter: (key: string, value: string) => void,
  setEditor: (editor: { task: ProductionTask; isNew: boolean }) => void,
) {
  const isHandoffLink = isProductionHandoffTaskLink(params);
  const taskLink = isHandoffLink ? readProductionBoardTaskLink(aggregate, params) : null;
  const clearTaskLink = () => setParams(clearProductionBoardTaskLink, { replace: true });
  // 일반 빠른 이동(⌘K)은 일회성이다. 인계 주소는 상세를 닫을 때까지 유지한다.
  const openTaskId = params.get("openTask");
  useEffect(() => {
    if (!openTaskId || isHandoffLink) return;
    const task = legacyTasks.find((entry) => entry.id === openTaskId);
    if (task) setEditor({ task, isNew: false });
    setFilter("openTask", "");
  }, [isHandoffLink, openTaskId, legacyTasks, setFilter, setEditor]);
  return { taskLink, clearTaskLink };
}
