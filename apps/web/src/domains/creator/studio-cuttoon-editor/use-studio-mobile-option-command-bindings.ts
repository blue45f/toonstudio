import { useEffect, useMemo, useRef } from "react";

import type { StudioCommandExecutionBinding } from "../hardware/command-execution-registry";
import { cycleStudioStabilizerStrength } from "../workspace/draw-prefs";
import { STUDIO_DRAWING_OPTION_COMMANDS, createStudioDrawingOptionCommandBindings } from "./studio-drawing-option-commands";
import type { StudioDrawingOptionId } from "./studio-drawing-option-commands";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

/** 폰 바가 옵션 줄 명령을 실행하려고 읽는 세션 값. 시험 고정값이 다 갖추지 않아도 되게 모두 선택형이다. */
export type StudioMobileOptionCommandSession = Partial<Pick<StudioCuttoonEditorViewSession,
  | "activeSurfaceReviewLocked" | "pageEditLocked" | "canvasInteractionBlocked" | "scopedCanvasDrawingAvailable"
  | "setStabilizer" | "setCanvasOnlyMode" | "setMobileSheet">> & {
  readonly studioOptionsBarsHandlers?: {
    readonly toggleSizeLock?: () => void;
    readonly toggleQuickShape?: () => void;
  };
};

/**
 * 폰 바에는 옵션 줄(데스크톱 행2)이 없어서, 검색(F1·⌘K)에서 고른 옵션 명령이 실행되지 않고 도움말만 열렸다.
 * 데스크톱 옵션 줄과 같은 바인딩 함수(`createStudioDrawingOptionCommandBindings`)로, 세션의 실제 설정기를
 * 그대로 부르는 동작만 만든다. 이 네 가지 밖의 명령(퀵 휠·빠른 조절 바·레일 좌우·소리·펜촉·질감·대칭)은 빼서
 * 전처럼 도움말로 안내된다. 폰 바와 데스크톱 옵션 줄은 함께 마운트되지 않으므로 두 번 설치되지 않는다.
 */
export function studioMobileOptionRuns(s: StudioMobileOptionCommandSession): Partial<Record<StudioDrawingOptionId, () => void>> {
  const { setStabilizer, setCanvasOnlyMode, studioOptionsBarsHandlers } = s;
  return {
    ...(setStabilizer ? { stabilizer: () => setStabilizer((current) => cycleStudioStabilizerStrength(current)) } : {}),
    ...(studioOptionsBarsHandlers?.toggleQuickShape ? { quickshape: studioOptionsBarsHandlers.toggleQuickShape } : {}),
    ...(studioOptionsBarsHandlers?.toggleSizeLock ? { "size-lock": studioOptionsBarsHandlers.toggleSizeLock } : {}),
    ...(setCanvasOnlyMode ? { zen: () => setCanvasOnlyMode((current) => !current) } : {}),
  };
}

/**
 * 폰 바가 기존 메뉴 바인딩과 **같은 설치**에 합쳐 넣을 옵션 명령 바인딩. 설치는 한 번에 하나만 살아 있으므로
 * (`installStudioCommandExecutionBindings`는 앞 설치를 갈아 끼운다) 여기서 따로 설치하지 않는다.
 */
export function useStudioMobileOptionCommandBindings(
  s: StudioMobileOptionCommandSession,
  lang: "ko" | "en",
): readonly StudioCommandExecutionBinding[] {
  const runsRef = useRef(studioMobileOptionRuns(s));
  const closeSheetRef = useRef(s.setMobileSheet);
  useEffect(() => {
    runsRef.current = studioMobileOptionRuns(s);
    closeSheetRef.current = s.setMobileSheet;
  });
  // 데스크톱 옵션 줄과 같은 세 갈래(검수 잠금 · 페이지 잠금 · 편집 권한)로 이유를 말한다.
  const blockKind = s.activeSurfaceReviewLocked ? "review" : s.pageEditLocked ? "page"
    : s.canvasInteractionBlocked && s.scopedCanvasDrawingAvailable !== true ? "permission" : null;
  const blocked = blockKind !== null;
  const available = Object.keys(studioMobileOptionRuns(s)).sort().join(",");
  return useMemo(() => {
    const commandIds = new Set<string>(available.split(",").filter(Boolean)
      .map((id) => STUDIO_DRAWING_OPTION_COMMANDS[id as StudioDrawingOptionId]));
    const reasons = {
      review: ["검수 잠금 상태에서는 그리기 옵션을 바꿀 수 없어요", "Drawing options are locked during review"],
      page: ["현재 페이지 편집이 잠겨 있어 옵션을 바꿀 수 없어요", "Page editing is locked"],
      permission: ["현재 편집 권한이 잠겨 있어 그리기 옵션을 바꿀 수 없어요", "Drawing options are currently locked"],
    } as const;
    const blockedReason = blockKind ? reasons[blockKind][lang === "en" ? 1 : 0] : undefined;
    return createStudioDrawingOptionCommandBindings({
      run: (id) => {
        const run = runsRef.current[id];
        if (!run) return false;
        // 폰 검색은 '작업 패널' 시트 안에서 열린다. 바뀐 화면이 바로 보이게 시트를 먼저 닫는다.
        closeSheetRef.current?.(null);
        run();
        return true;
      },
      blocked,
      blockedReason,
    }, lang).filter((binding) => commandIds.has(binding.commandId));
  }, [available, blocked, blockKind, lang]);
}
