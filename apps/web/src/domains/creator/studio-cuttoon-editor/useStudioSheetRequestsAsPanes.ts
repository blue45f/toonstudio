import { useLayoutEffect } from "react";

import { requestStudioInspectorFocus } from "../studio-inspector-focus";

import { studioClarityPaneOpener } from "./studio-clarity-pane-opener";

import type { StudioMobileEditingDockHandlers, StudioMobileSheet } from "../StudioMobileEditingDock";
import type { DrawingClarityState } from "./StudioDrawingClarityContext";

/** 열려 있는 동안 캔버스를 잠그는 시트. 그리기 설정은 캔버스를 보며 쓰는 시트라 잠그지 않는다. */
type LockingSheet = Exclude<NonNullable<StudioMobileSheet>, "draw">;

/**
 * 시트와 같은 내용을 보여 주는 칸. 저장한 브러시는 넓은 화면처럼 속성 칸 안에 있다.
 * 색각 검수는 짝이 되는 칸이 없어 닫기만 한다. 잠그는 시트를 새로 만들면 여기서도 정해야 한다.
 */
const PANE_FOR_SHEET: Readonly<Record<LockingSheet, "layers" | "pages" | null>> = {
  pages: "pages",
  props: "layers",
  brushes: "layers",
  "color-vision": null,
};

/**
 * 태블릿은 페이지·속성을 시트가 아니라 옆 칸으로 보여 준다. 그런데 시트를 여는 길은 여럿이다
 * (선택 막대의 '속성', 메뉴의 '내 브러시', 프로젝트 도구의 페이지 보기, 시트를 연 채 접는 휴대전화를 펼치기).
 * 요청을 길마다 고치지 않고 여기서 한 번에 칸으로 바꾼다. 시트 상태를 남겨 두면 화면에 없는 대화상자가
 * 캔버스를 잠가, 닫을 것이 보이지 않는 채로 아무것도 누를 수 없게 된다.
 */
export function useStudioSheetRequestsAsPanes({ docked, mobileSheet, setMobileSheet, clarity, dock }: {
  /** 이 화면이 두 내용을 옆 칸으로 보여 주는지. */
  readonly docked: boolean;
  readonly mobileSheet: StudioMobileSheet;
  readonly setMobileSheet: (sheet: StudioMobileSheet) => void;
  readonly clarity: DrawingClarityState | null;
  readonly dock: Pick<StudioMobileEditingDockHandlers, "openInspectorRoute">;
}): void {
  useLayoutEffect(() => {
    if (!docked || !clarity || !mobileSheet || mobileSheet === "draw") return;
    const pane = PANE_FOR_SHEET[mobileSheet];
    setMobileSheet(null);
    if (!pane) return;
    const savedBrushes = mobileSheet === "brushes";
    if (savedBrushes) dock.openInspectorRoute({ primary: "properties" }, null);
    if (clarity.panel !== pane) clarity.reveal(pane, studioClarityPaneOpener(pane));
    // 칸이 아직 붙지 않았으면 요청은 저장한 브러시 목록이 붙을 때까지 기다린다.
    if (savedBrushes) requestStudioInspectorFocus("brush.saved-library");
  }, [clarity, dock, docked, mobileSheet, setMobileSheet]);
}
