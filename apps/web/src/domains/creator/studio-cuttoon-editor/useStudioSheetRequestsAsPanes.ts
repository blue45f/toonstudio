import { useLayoutEffect } from "react";

import { studioClarityPaneOpener } from "./studio-clarity-pane-opener";

import type { StudioMobileSheet } from "../StudioMobileEditingDock";
import type { DrawingClarityState } from "./StudioDrawingClarityContext";

/** 시트와 같은 내용을 보여 주는 칸. 나머지 시트(그리기 설정·브러시·색각)는 짝이 되는 칸이 없다. */
const PANE_FOR_SHEET: Partial<Record<NonNullable<StudioMobileSheet>, "layers" | "pages">> = {
  pages: "pages",
  props: "layers",
};

/**
 * 태블릿은 페이지·속성을 시트가 아니라 옆 칸으로 보여 준다. 그런데 시트를 여는 길은 여럿이다
 * (선택 막대의 '속성', 프로젝트 도구의 페이지 보기, 시트를 연 채 접는 휴대전화를 펼치기).
 * 요청을 길마다 고치지 않고 여기서 한 번에 칸으로 바꾼다. 시트 상태를 남겨 두면 화면에 없는 대화상자가
 * 캔버스를 잠가, 닫을 것이 보이지 않는 채로 아무것도 누를 수 없게 된다.
 */
export function useStudioSheetRequestsAsPanes({ docked, mobileSheet, setMobileSheet, clarity }: {
  /** 이 화면이 두 내용을 옆 칸으로 보여 주는지. */
  readonly docked: boolean;
  readonly mobileSheet: StudioMobileSheet;
  readonly setMobileSheet: (sheet: StudioMobileSheet) => void;
  readonly clarity: DrawingClarityState | null;
}): void {
  useLayoutEffect(() => {
    const pane = docked && mobileSheet ? PANE_FOR_SHEET[mobileSheet] : undefined;
    if (!pane || !clarity) return;
    setMobileSheet(null);
    if (clarity.panel !== pane) clarity.reveal(pane, studioClarityPaneOpener(pane));
  }, [clarity, docked, mobileSheet, setMobileSheet]);
}
