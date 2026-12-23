import type { ProductionTask } from "@toonstudio/contracts/production";
import { Keyboard, ListChecks, ListPlus } from "lucide-react";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import { productionText } from "./production-workboard-copy";

/** 한꺼번에 고를 수 있는 작업. 끝났거나 뺀 작업은 빼고, 한 번에 200개까지. */
export function selectableTaskIds(tasks: readonly ProductionTask[]): string[] {
  return tasks
    .filter((task) => !["done", "cancelled", "out-of-scope"].includes(task.status))
    .slice(0, 200)
    .map((task) => task.id);
}

/** 작업판 머리의 ⋯. 고칠 권한이 없으면 단축키만 남는다. */
export function boardMenuItems({ canEdit, selectionLocked, bt, onWizard, onSelectAll, onShortcuts }: {
  readonly canEdit: boolean;
  readonly selectionLocked: boolean;
  readonly bt: (ko: string, en: string) => string;
  readonly onWizard: () => void;
  readonly onSelectAll: () => void;
  readonly onShortcuts: () => void;
}): readonly MoreItem[] {
  return [
    ...(canEdit ? [
      { id: "wizard", label: bt("한 줄 회차 공정 자동 셋업", "1-line episode task wizard"), icon: ListPlus, opensPanel: true, onSelect: onWizard },
      { id: "select-all", label: productionText("현재 결과 선택 (최대 200개)"), icon: ListChecks, disabled: selectionLocked, onSelect: onSelectAll },
    ] : []),
    { id: "shortcuts", label: bt("키보드 단축키 보기", "Show keyboard shortcuts"), icon: Keyboard, opensPanel: true, onSelect: onShortcuts },
  ];
}
