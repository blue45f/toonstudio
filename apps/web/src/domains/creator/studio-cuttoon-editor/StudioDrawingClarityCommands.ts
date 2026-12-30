import { getLang, resolveTranslationForDisplay } from "@/shared/lib/i18n-core";

import {
  createStudioCommandExecutionBindings,
  type StudioCommandExecutionBinding,
  type StudioCommandExecutionMenuGroup,
} from "../hardware/command-execution-registry";

export interface StudioDrawingCommandPresentation {
  readonly showSavedLayout: () => void;
  readonly openInspector: () => void;
  /** 레이어 탭을 바로 연다(검색 "레이어"·창 › 오른쪽 패널). 없으면 인스펙터만 연다. */
  readonly openLayers?: () => void;
  readonly openPages: () => void;
  readonly closePanels: () => void;
}

/** 메뉴와 검색이 같은 원고 패널에서 원래 명령을 한 번만 실행한다. */
export function studioDrawingCommandDestination(id: string | undefined, ui: StudioDrawingCommandPresentation) {
  switch (id) {
    case "window.left-panel":
    case "window.page-sequence": return ui.openPages;
    case "window.right-panel": return ui.openLayers ?? ui.openInspector;
    case "canvas.document-settings":
    case "view.navigator":
    case "filter.levels":
    case "filter.tone-curve": return ui.openInspector;
    // 모바일 검색을 띄운 속성 시트는 캔버스의 프레임 패널을 가리고 입력도 막는다.
    case "animation.frame-cel":
    case "window.collapse-side-panels": return ui.closePanels;
    case "window.command-bar":
    case "file.project-tools": return ui.showSavedLayout;
    default: return undefined;
  }
}

/** 여는 이름. 언어 파일에는 «숨기기»와 짝을 이룬 이름이 이미 있다. */
const OPENING_NAMES: Readonly<Record<string, readonly [key: string, ko: string, en: string]>> = {
  "window.left-panel": ["view.left-panel", "왼쪽 패널 보이기", "Show left panel"],
  "window.right-panel": ["view.right-panel", "속성 패널 보이기", "Show properties panel"],
  "window.page-sequence": ["view.page-sequence", "페이지 시퀀스 열기", "Open page sequence"],
  "window.command-bar": ["window.command-bar", "명령 바 표시", "Show command bar"],
};

/**
 * 간단한 화면의 패널은 닫혀 있다가 이 명령으로 열린다. 저장된 배치에서 패널이 열려 있으면 메뉴가 «숨기기»라고 적는데,
 * 그대로 두면 이름과 반대로 패널이 열린다. 늘 여는 이름으로 적는다.
 */
export function studioDrawingCommandItem<Item extends { readonly commandId?: string; readonly label: string; readonly disabled?: boolean }>(item: Item): Item {
  const name = item.disabled ? undefined : OPENING_NAMES[item.commandId ?? ""];
  if (!name) return item;
  const lang = getLang(), [key, ko, en] = name;
  return { ...item, checked: undefined, label: resolveTranslationForDisplay(lang, `studio.mainMenu.item.${key}`, undefined, lang === "ko" ? ko : en) };
}

export function createStudioDrawingClarityCommandBindings(
  groups: readonly StudioCommandExecutionMenuGroup[],
  presentation: StudioDrawingCommandPresentation,
): readonly StudioCommandExecutionBinding[] {
  const named = groups.map((group) => ({ ...group, items: group.items.map(studioDrawingCommandItem) }));
  return createStudioCommandExecutionBindings(named).map((binding) => {
    const reveal = studioDrawingCommandDestination(binding.commandId, presentation);
    return reveal && !binding.disabled ? { ...binding, execute: () => { reveal(); binding.execute(); } } : binding;
  });
}
