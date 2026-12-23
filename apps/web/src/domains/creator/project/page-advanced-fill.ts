import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";


import { rememberStudioPickedElement, subscribeStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import type { StudioAdvancedFillPreview } from "../fill/advanced-fill-preview";
import { fillText } from "../fill/advanced-fill-text";
import type { StudioAdvancedFillTapGesture } from "../studio-advanced-fill-tap";
import type { ColorDropSession } from "../studio-colordrop-gesture";
import type { StudioLassoFillDragSession } from "../selection/lasso-fill-gesture";
import type { Tool } from "../workspace/editor-tool-model";
import type { SelectionFrame } from "../studio-selection-tools";
import type { StudioAdvancedFillVirtualTarget } from "../drawing/vector-fill-reference";

/** 진행 중 계산·탭 제스처를 소유하는 페이지 refs — 무효화 헬퍼들이 공유한다. */
interface StudioAdvancedFillRunRefs {
  readonly advancedFillRunIdRef: MutableRefObject<number>;
  readonly advancedFillAbortRef: MutableRefObject<AbortController | null>;
  readonly advancedFillTapGestureRef: MutableRefObject<StudioAdvancedFillTapGesture | null>;
  /** 둘러싸기 채우기 드래그 세션. 선택 필드인 이유: 기존 무효화 호출 지점(호스트 로컬 헬퍼 등)이
   * 이 ref를 모른 채 refs 가방을 만들어도 컴파일·동작이 깨지지 않게 하기 위해서다. 제공하는
   * 지점(페이지 ctx)에서는 항상 채워지며, 헬퍼들은 있을 때만 함께 비운다. */
  readonly advancedFillLassoDragRef?: MutableRefObject<StudioLassoFillDragSession | null>;
  /** ColorDrop(허용 오차 드래그) 세션. 래소와 같은 이유로 선택 필드다 — 제공하는
   * 지점(페이지 ctx)에서는 항상 채워지며, 헬퍼들은 있을 때만 함께 비운다. */
  readonly advancedFillColorDropRef?: MutableRefObject<ColorDropSession | null>;
  readonly advancedFillTapPayloadRef: MutableRefObject<{
    position: { x: number; y: number };
    frame: SelectionFrame;
  } | null>;
  readonly advancedFillTouchPanRef: MutableRefObject<{
    pointerId: number;
    last: { x: number; y: number };
  } | null>;
}

/** 진행 중 계산 무효화 — run 토큰 전진 + abort + abort 슬롯 비움(원본 3줄과 동일). */
function invalidateStudioAdvancedFillRun(refs: StudioAdvancedFillRunRefs): void {
  refs.advancedFillRunIdRef.current += 1;
  refs.advancedFillAbortRef.current?.abort();
  refs.advancedFillAbortRef.current = null;
}

/** 탭/터치 팬 제스처 상태를 비운다(원본 3줄과 동일). */
function clearStudioAdvancedFillGesture(refs: StudioAdvancedFillRunRefs): void {
  if (refs.advancedFillLassoDragRef) refs.advancedFillLassoDragRef.current = null;
  if (refs.advancedFillColorDropRef) refs.advancedFillColorDropRef.current = null;
  refs.advancedFillTapGestureRef.current = null;
  refs.advancedFillTapPayloadRef.current = null;
  refs.advancedFillTouchPanRef.current = null;
}

/** 자동 무장 토큰을 꺼내며 비운다 — 정확히 한 번만 통과시키는 원본 계약. */
function takeStudioAdvancedFillAutoArmTarget(
  ref: MutableRefObject<{
    targetId: string | null;
    status: string;
    virtualTarget?: StudioAdvancedFillVirtualTarget;
  } | null>,
): {
  targetId: string | null;
  status: string;
  virtualTarget?: StudioAdvancedFillVirtualTarget;
} | null {
  const pendingAutoArm = ref.current;
  ref.current = null;
  return pendingAutoArm;
}

/** 가상 타깃 참조 캐시를 비운다. */
function clearStudioAdvancedFillVirtualReference(
  ref: MutableRefObject<{ fingerprint: string; dataUrl: string } | null>,
): void {
  ref.current = null;
}

/** 채우기 색상 ref 동기화 — 바뀌었을 때만 true(원본의 조기 return 가드와 동일). */
function syncStudioAdvancedFillColor(
  ref: MutableRefObject<string>,
  color: string,
): boolean {
  if (ref.current === color) return false;
  ref.current = color;
  return true;
}

/** 언마운트 정리 — 원본과 동일하게 abort 슬롯은 비우지 않는다(재사용 없음). */
function abortStudioAdvancedFillOnUnmount(refs: StudioAdvancedFillRunRefs): void {
  refs.advancedFillRunIdRef.current += 1;
  refs.advancedFillAbortRef.current?.abort();
  if (refs.advancedFillLassoDragRef) refs.advancedFillLassoDragRef.current = null;
  if (refs.advancedFillColorDropRef) refs.advancedFillColorDropRef.current = null;
  refs.advancedFillTapGestureRef.current = null;
  refs.advancedFillTapPayloadRef.current = null;
  refs.advancedFillTouchPanRef.current = null;
}

/**
 * Page-owned advanced-fill session surface. State, setters and refs stay declared on
 * StudioPage (they are read/written by many command paths and by hot-path gesture
 * ownership checks that must remain compiler-provably stable); this hook owns only
 * the invalidation/cleanup effects. Every ctx member is referentially stable
 * (useState setters and useRef boxes), so the extended dependency arrays below fire
 * exactly when the original page-local effects did.
 */
export interface StudioAdvancedFillContext extends StudioAdvancedFillRunRefs {
  readonly activePageId: string;
  readonly selectedId: string | null;
  readonly tool: Tool;
  readonly color: string;
  readonly advancedFillActive: boolean;
  readonly setAdvancedFillActive: Dispatch<SetStateAction<boolean>>;
  readonly advancedFillBusy: boolean;
  readonly setAdvancedFillBusy: Dispatch<SetStateAction<boolean>>;
  readonly advancedFillPreview: StudioAdvancedFillPreview | null;
  readonly setAdvancedFillPreview: Dispatch<SetStateAction<StudioAdvancedFillPreview | null>>;
  readonly setAdvancedFillVirtualTarget: Dispatch<
    SetStateAction<StudioAdvancedFillVirtualTarget | null>
  >;
  readonly setAdvancedFillStatus: Dispatch<SetStateAction<string | null>>;
  /** 적용하지 않은 채우기를 원고에 넣는다. `keepFilling`이면 그 색 레이어에서 이어서 칠한다. */
  readonly settleAdvancedFill: (keepFilling: boolean) => void;
  /** 다른 레이어를 골랐다. 칠한 색은 칠할 때의 레이어에 넣고, 채우기를 새로 고른 레이어로 옮긴다. */
  readonly moveAdvancedFillToChosenLayer: () => void;
  readonly advancedFillAutoArmTargetRef: MutableRefObject<{
    targetId: string | null;
    status: string;
    virtualTarget?: StudioAdvancedFillVirtualTarget;
  } | null>;
  readonly advancedFillColorRef: MutableRefObject<string>;
  readonly advancedFillVirtualReferenceRef: MutableRefObject<{
    fingerprint: string;
    dataUrl: string;
  } | null>;
}

/**
 * Advanced fill (lasso fill / paint-bucket) session effects extracted from StudioPage.
 * Behavior-identical move: page/selection reset with auto-arm replay, tool-transition
 * and color-change invalidation, and unmount cleanup are verbatim (ref writes flow
 * through the module helpers above); the settings hydration effect and the
 * arm/run/apply commands stay on StudioPage and mutate the same page-owned state
 * through these setters and refs exactly as before.
 */
export function useStudioAdvancedFill(ctx: StudioAdvancedFillContext): void {
  const {
    activePageId,
    selectedId,
    tool,
    color,
    advancedFillActive,
    setAdvancedFillActive,
    advancedFillBusy,
    setAdvancedFillBusy,
    advancedFillPreview,
    setAdvancedFillPreview,
    setAdvancedFillVirtualTarget,
    setAdvancedFillStatus,
    settleAdvancedFill,
    moveAdvancedFillToChosenLayer,
    advancedFillRunIdRef,
    advancedFillAbortRef,
    advancedFillTapGestureRef,
    advancedFillTapPayloadRef,
    advancedFillLassoDragRef,
    advancedFillColorDropRef,
    advancedFillAutoArmTargetRef,
    advancedFillTouchPanRef,
    advancedFillColorRef,
    advancedFillVirtualReferenceRef,
  } = ctx;
  /** 계산하는 동안 다음 색이나 다른 레이어를 골랐다. 계산이 끝나면 앞의 색을 원고에 넣는다. */
  const settleWhenDoneRef = useRef<"color" | "layer" | null>(null);
  useEffect(() => {
    void activePageId;
    void selectedId;
    // 다른 것을 고르면 아래에서 미리보기를 치운다. 채운 색은 먼저 원고에 넣는다.
    settleAdvancedFill(false);
    settleWhenDoneRef.current = null;
    const pendingAutoArm = takeStudioAdvancedFillAutoArmTarget(advancedFillAutoArmTargetRef);
    // 채우기가 스스로 고른 그림은 작가가 고른 것으로 치지 않는다.
    rememberStudioPickedElement(pendingAutoArm && pendingAutoArm.targetId === selectedId ? null : selectedId);
    invalidateStudioAdvancedFillRun({
      advancedFillRunIdRef,
      advancedFillAbortRef,
      advancedFillTapGestureRef,
      advancedFillTapPayloadRef,
      advancedFillLassoDragRef,
      advancedFillColorDropRef,
      advancedFillTouchPanRef,
    });
    clearStudioAdvancedFillGesture({
      advancedFillRunIdRef,
      advancedFillAbortRef,
      advancedFillTapGestureRef,
      advancedFillTapPayloadRef,
      advancedFillLassoDragRef,
      advancedFillColorDropRef,
      advancedFillTouchPanRef,
    });
    setAdvancedFillActive(false);
    setAdvancedFillBusy(false);
    setAdvancedFillPreview(null);
    setAdvancedFillVirtualTarget(null);
    clearStudioAdvancedFillVirtualReference(advancedFillVirtualReferenceRef);
    setAdvancedFillStatus(null);
    if (pendingAutoArm && pendingAutoArm.targetId === selectedId) {
      if (pendingAutoArm.virtualTarget) {
        setAdvancedFillVirtualTarget(pendingAutoArm.virtualTarget);
      }
      setAdvancedFillActive(true);
      setAdvancedFillStatus(pendingAutoArm.status);
    }
  }, [
    activePageId,
    selectedId,
    advancedFillAbortRef,
    advancedFillAutoArmTargetRef,
    advancedFillColorDropRef,
    advancedFillLassoDragRef,
    advancedFillRunIdRef,
    advancedFillTapGestureRef,
    advancedFillTapPayloadRef,
    advancedFillTouchPanRef,
    advancedFillVirtualReferenceRef,
    setAdvancedFillActive,
    setAdvancedFillBusy,
    setAdvancedFillPreview,
    setAdvancedFillStatus,
    setAdvancedFillVirtualTarget,
    settleAdvancedFill,
  ]);
  useEffect(() => {
    if (tool === "select" || (!advancedFillActive && !advancedFillBusy && !advancedFillPreview)) return;
    invalidateStudioAdvancedFillRun({
      advancedFillRunIdRef,
      advancedFillAbortRef,
      advancedFillTapGestureRef,
      advancedFillTapPayloadRef,
      advancedFillLassoDragRef,
      advancedFillColorDropRef,
      advancedFillTouchPanRef,
    });
    clearStudioAdvancedFillGesture({
      advancedFillRunIdRef,
      advancedFillAbortRef,
      advancedFillTapGestureRef,
      advancedFillTapPayloadRef,
      advancedFillLassoDragRef,
      advancedFillColorDropRef,
      advancedFillTouchPanRef,
    });
    setAdvancedFillActive(false);
    setAdvancedFillBusy(false);
    // 도구 전환은 **진행 중 계산**만 버린다. 이미 계산이 끝나 사용자의 적용/취소를 기다리는
    // 미리보기는 남긴다 — `disarmAllPixelTools` 와 같은 계약이다(그쪽 주석이 근거).
    // 예전에는 여기서도 미리보기를 지웠는데, 실제로는 disarm 이 같은 이벤트에서 먼저 지워
    // 이 안내 문구조차 뜨지 않았다. 이제 두 경로 모두 미리보기를 살려 둔다.
    if (advancedFillPreview) {
      setAdvancedFillStatus(
        fillText("다른 도구로 전환했어요. 채우기 미리보기는 아직 적용하거나 취소할 수 있어요.", "Switched tools. You can still apply or cancel the fill preview."),
      );
      return;
    }
    setAdvancedFillVirtualTarget(null);
    clearStudioAdvancedFillVirtualReference(advancedFillVirtualReferenceRef);
    setAdvancedFillStatus(fillText("다른 도구로 바꿔서 고급 채우기 계산을 취소했어요.", "Switched tools, so the fill calculation was canceled."));
  }, [
    tool,
    advancedFillActive,
    advancedFillBusy,
    advancedFillPreview,
    advancedFillAbortRef,
    advancedFillColorDropRef,
    advancedFillLassoDragRef,
    advancedFillRunIdRef,
    advancedFillTapGestureRef,
    advancedFillTapPayloadRef,
    advancedFillTouchPanRef,
    advancedFillVirtualReferenceRef,
    setAdvancedFillActive,
    setAdvancedFillBusy,
    setAdvancedFillStatus,
    setAdvancedFillVirtualTarget,
  ]);
  useEffect(() => {
    if (!syncStudioAdvancedFillColor(advancedFillColorRef, color)) return;
    // 다음 색을 고른 것이다. 앞에서 칠한 색은 남긴다. 아직 계산하고 있으면 끝난 뒤에 넣는다.
    // 레이어도 바꿨으면 채우기를 옮기면서 색도 넣으므로 그대로 둔다.
    if (advancedFillAbortRef.current || advancedFillBusy) {
      if (settleWhenDoneRef.current !== "layer") settleWhenDoneRef.current = "color";
    } else settleAdvancedFill(true);
  }, [color, advancedFillAbortRef, advancedFillBusy, advancedFillColorRef, settleAdvancedFill]);
  useEffect(() => subscribeStudioActiveDrawingGroupId(() => {
    if (advancedFillAbortRef.current || advancedFillBusy) settleWhenDoneRef.current = "layer";
    else moveAdvancedFillToChosenLayer();
  }), [advancedFillAbortRef, advancedFillBusy, moveAdvancedFillToChosenLayer]);
  useEffect(() => {
    if (advancedFillBusy || !settleWhenDoneRef.current) return;
    const waiting = settleWhenDoneRef.current;
    settleWhenDoneRef.current = null;
    if (waiting === "layer") moveAdvancedFillToChosenLayer();
    else settleAdvancedFill(true);
  }, [advancedFillBusy, moveAdvancedFillToChosenLayer, settleAdvancedFill]);
  useEffect(
    () => () => {
      abortStudioAdvancedFillOnUnmount({
        advancedFillRunIdRef,
        advancedFillAbortRef,
        advancedFillTapGestureRef,
        advancedFillTapPayloadRef,
        advancedFillLassoDragRef,
        advancedFillTouchPanRef,
      });
    },
    [
      advancedFillAbortRef,
      advancedFillLassoDragRef,
      advancedFillRunIdRef,
      advancedFillTapGestureRef,
      advancedFillTapPayloadRef,
      advancedFillTouchPanRef,
    ]
  );
}
