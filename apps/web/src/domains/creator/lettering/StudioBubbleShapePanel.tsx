/**
 * Studio Bubble Shape Panel
 * 말풍선 "커스텀 모양(폴리곤 점 편집)" 인스펙터 — 전환 버튼 + 편집 모드 토글 + 되돌리기.
 *
 * StudioNodeEditPanel 과 동일한 관례를 따르는 fully-controlled 프레젠테이션 컴포넌트다:
 * 파괴적 "적용" 단계가 없다(전환은 즉시 patchEl 커밋 1건, 점 드래그도 제스처당 1건) — 상위
 * (StudioPage)가 상태를 전부 소유한다. 3가지 표시 상태:
 *   1) hasCustomShape=false        → "커스텀 모양으로 전환" 버튼만 노출.
 *   2) hasCustomShape=true,  !active → 편집 시작 토글 + 되돌리기 버튼.
 *   3) hasCustomShape=true,  active  → 편집 중 안내(핸들 개수) + 편집 종료 토글 + 되돌리기.
 *
 * 역공학 근거(REA evidence_id):
 * - ev_ddb41ced2767b5780b22fb835ba93870d61c17a55583bf40f277aef4d9b6ef68
 * - ev_4571415adae1548e2078cdaf17fdc17fc7b43d1c9bdbbb5a58461c885bbdd64d
 */
import {
  CircleMinus,
  CirclePlus,
  FlipHorizontal2,
  FlipVertical2,
  FoldHorizontal,
  FoldVertical,
  Shapes,
  StretchHorizontal,
  StretchVertical,
  Undo2,
} from "lucide-react";

import { lazy, Suspense, type ReactElement } from "react";

import { BUBBLE_ANCHORED_TAIL_REASON, bubbleQuickTransformReasonCopy } from "./studio-bubble-quick-transform";
import { StudioToggleChip } from "../studio-panel-ui";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "../studio-brush-canvas-status-i18n";

import type { MultiJointTailPlan } from "./studio-balloon-pen-and-tails";
import type { BubbleQuickTransformAction } from "./studio-bubble-quick-transform";

const StudioBalloonPenAndTailsDrawer = lazy(() =>
  import("./StudioBalloonPenAndTailsDrawer").then((m) => ({ default: m.StudioBalloonPenAndTailsDrawer })),
);

export type StudioBubbleShapePanelProps = {
  /** double 변형처럼 현재 커스텀 폴리곤 전환을 제공하지 않는 모양. 퀵 변형은 그대로 노출한다. */
  canCustomize?: boolean;
  /** 이 말풍선이 이미 커스텀 폴리곤 모양으로 전환돼 있는지. */
  hasCustomShape: boolean;
  /** 점 편집 모드 on/off — hasCustomShape=false 면 의미 없음(전환 전에는 편집할 점이 없다). */
  active: boolean;
  /** 현재 폴리곤의 점 개수(편집 중 핸들 개수와 동일) — 안내 문구에만 쓰인다. */
  pointCount: number;
  /** 현재 선택한 폴리곤 점. null이면 추가는 가장 긴 선분을 사용한다. */
  selectedPointIndex: number | null;
  /** "커스텀 모양으로 전환" — 현재 테마/꼬리 설정 기준 윤곽을 폴리곤으로 샘플링해 저장. */
  onConvert: () => void;
  /** 점 편집 모드 토글. */
  onToggleEdit: () => void;
  /** customShapePoints 를 지우고 원래 variant 렌더링(둥근사각형/별/하트 등)으로 되돌린다. */
  onRevert: () => void;
  /** 선택 점 다음 선분(미선택 시 가장 긴 선분) 중점에 점을 추가한다. */
  onAddPoint: () => void;
  /** 현재 선택 점을 삭제한다. 최소 3점 보호는 상위 코어가 다시 검증한다. */
  onRemovePoint: () => void;
  pointActionsDisabled?: boolean;
  /** 현재 말풍선에 중심 기준 크기/반전 변형을 한 번 적용한다. */
  onQuickTransform: (action: BubbleQuickTransformAction) => void;
  /** 잠금/권한 상태에서 변형 버튼만 비활성화한다. */
  quickTransformDisabled?: boolean;
  /** 자동 부착 꼬리처럼 반전을 즉시 다시 계산할 상태에서는 반전 두 개만 막는다. */
  quickTransformFlipDisabled?: boolean;
  /** 크기 한계·대칭 외곽선처럼 action별 no-op이 되는 이유. */
  quickTransformUnavailableReasons?: Partial<Record<BubbleQuickTransformAction, string | null>>;
  /** 곡선 스플라인 윤곽 점 배열을 커스텀 다각형으로 즉시 적용한다. */
  onApplyCurveBalloonPoints?: (customShapePoints: number[]) => void;
  /** 다관절 대사·번개·생각 꼬리 계획을 상위 요소에 반영한다. */
  onApplyMultiJointTail?: (plan: MultiJointTailPlan) => void;
};

const QUICK_TRANSFORMS: ReadonlyArray<{
  action: BubbleQuickTransformAction;
  label: readonly [ko: string, en: string];
  title: readonly [ko: string, en: string];
  icon: typeof StretchHorizontal;
}> = [
  { action: "widen", label: ["가로 넓히기", "Wider"], title: ["말풍선 가로 넓히기 (12%)", "Make the balloon wider (12%)"], icon: StretchHorizontal },
  { action: "narrow", label: ["가로 좁히기", "Narrower"], title: ["말풍선 가로 좁히기 (12%)", "Make the balloon narrower (12%)"], icon: FoldHorizontal },
  { action: "heighten", label: ["세로 높이기", "Taller"], title: ["말풍선 세로 높이기 (12%)", "Make the balloon taller (12%)"], icon: StretchVertical },
  { action: "shorten", label: ["세로 낮추기", "Shorter"], title: ["말풍선 세로 낮추기 (12%)", "Make the balloon shorter (12%)"], icon: FoldVertical },
  { action: "flip-horizontal", label: ["좌우 반전", "Flip left/right"], title: ["말풍선 외곽선과 꼬리를 좌우 반전", "Flip left/right, both outline and tail"], icon: FlipHorizontal2 },
  { action: "flip-vertical", label: ["상하 반전", "Flip up/down"], title: ["말풍선 외곽선과 꼬리를 상하 반전", "Flip up/down, both outline and tail"], icon: FlipVertical2 },
];

export function StudioBubbleShapePanel({
  canCustomize = true,
  hasCustomShape,
  active,
  pointCount,
  selectedPointIndex,
  onConvert,
  onToggleEdit,
  onRevert,
  onAddPoint,
  onRemovePoint,
  pointActionsDisabled = false,
  onQuickTransform,
  quickTransformDisabled = false,
  quickTransformFlipDisabled = false,
  quickTransformUnavailableReasons = {},
  onApplyCurveBalloonPoints,
  onApplyMultiJointTail,
}: StudioBubbleShapePanelProps): ReactElement {
  const t = useT();
  const bt = useBilingual("studio.balloonShape");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const anchoredReason = bubbleQuickTransformReasonCopy(bt, BUBBLE_ANCHORED_TAIL_REASON);
  const quickTransformStatusMessages = Array.from(
    new Set([
      ...Object.values(quickTransformUnavailableReasons).filter(
        (reason): reason is string => typeof reason === "string" && reason.length > 0
      ).map((reason) => bubbleQuickTransformReasonCopy(bt, reason)),
      ...(quickTransformFlipDisabled
        ? [anchoredReason]
        : []),
    ])
  );
  return (
    <div className="mt-2.5 space-y-2 rounded-xl border border-line bg-card/45 p-2.5">
      <section aria-label={bt("말풍선 빠른 변형", "Quick balloon changes")} className="space-y-1.5">
        <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">{bt("빠른 변형", "Quick changes")}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_TRANSFORMS.map(({ action, icon: Icon, label: [label, labelEn], title: [titleKo, titleEn] }) => {
            const title = bt(titleKo, titleEn);
            const flipAction = action === "flip-horizontal" || action === "flip-vertical";
            const givenReason = quickTransformUnavailableReasons[action];
            const unavailableReason =
              (givenReason ? bubbleQuickTransformReasonCopy(bt, givenReason) : givenReason) ??
              (quickTransformFlipDisabled && flipAction
                ? anchoredReason
                : null);
            const disabled = quickTransformDisabled || unavailableReason !== null;
            const accessibleTitle = unavailableReason ? `${title} — ${unavailableReason}` : title;
            return (
            <button
              key={action}
              type="button"
              aria-label={accessibleTitle}
              className="touch-manipulation inline-flex min-h-11 items-center justify-start gap-2 rounded-lg border border-line bg-raised/65 px-2.5 py-1.5 text-left text-xs font-semibold text-fg-2 transition-[background-color,border-color,color,transform] hover:border-accent/45 hover:bg-accent/12 hover:text-fg active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
              disabled={disabled}
              onClick={() => onQuickTransform(action)}
              title={accessibleTitle}
            >
              <Icon className="size-4 shrink-0 text-accent" aria-hidden />
              <span>{bt(label, labelEn)}</span>
            </button>
            );
          })}
        </div>
        {quickTransformStatusMessages.length > 0 && (
          <p role="status" className="text-xs leading-relaxed text-fg-3">
            {quickTransformStatusMessages.join(" · ")}
          </p>
        )}
      </section>

      {canCustomize && (
        <>
          <div className="flex items-center justify-between gap-2 border-t border-line/50 pt-2">
        <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">{bt("커스텀 모양", "Custom shape")}</p>
        {hasCustomShape && (
          <button
            type="button"
            onClick={onRevert}
            title={bt("기본 모양(테마·꼬리 설정 기반)으로 되돌려요.", "Goes back to the default shape, based on your theme and tail settings.")}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-fg-3 hover:bg-raised hover:text-fg"
          >
            <Undo2 className="size-3" aria-hidden />
            {bt("되돌리기", "Reset")}
          </button>
        )}
      </div>

      {!hasCustomShape ? (
        <>
          <p className="text-xs leading-relaxed text-fg-3">
            {bt(
              "말풍선 외곽선을 촘촘한 점 배열로 바꿔 자유롭게 모양을 조각할 수 있어요. 전환하면 현재 테두리 둥글기·꼬리 위치를 그대로 반영한 윤곽에서 시작하며, 별·하트 등 특수 모양은 조각의 출발점이 되지 않고 둥근사각형(+꼬리) 윤곽으로 대체돼요.",
              "Turns the outline into many small points you can shape freely. It starts from the current corner roundness and tail position. Special shapes like stars and hearts start over as a rounded rectangle with a tail.",
            )}
          </p>
          <button
            type="button"
            onClick={onConvert}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-accent hover:text-on-accent"
          >
            <Shapes className="size-3.5" aria-hidden />
            {bt("커스텀 모양으로 전환", "Switch to custom shape")}
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-fg-2">{bt("점 편집", "Edit points")}</span>
            <StudioToggleChip
              active={active}
              onClick={onToggleEdit}
              title={active ? bt("점 편집을 꺼요.", "Turns off point editing.") : bt("점 편집을 켜고 폴리곤 위의 점을 조절해요.", "Turns on point editing so you can move the points on the outline.")}
            >
              {active ? bt("편집 중", "Editing") : bt("편집 시작", "Start editing")}
            </StudioToggleChip>
          </div>

          {active ? (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  aria-label={
                    selectedPointIndex === null
                      ? bt("가장 긴 외곽선 선분에 점 추가", "Add point on the longest edge")
                      : say("선택한 {number}번 점 다음 선분에 점 추가", "Add point after selected point {number}", { number: selectedPointIndex + 1 })
                  }
                  className="inline-flex min-h-11 touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:bg-accent/12 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={pointActionsDisabled || pointCount < 3}
                  onClick={onAddPoint}
                  title={
                    selectedPointIndex === null
                      ? bt("가장 긴 선분의 중점에 새 점을 추가해요.", "Adds a point in the middle of the longest edge.")
                      : bt("선택한 점과 다음 점 사이의 중점에 새 점을 추가해요.", "Adds a point halfway between the selected point and the next one.")
                  }
                >
                  <CirclePlus className="size-4" aria-hidden />
                  {bt("점 추가", "Add point")}
                </button>
                <button
                  type="button"
                  aria-label={
                    selectedPointIndex === null
                      ? bt("삭제할 외곽선 점을 먼저 선택", "Delete point: select one first")
                      : say("선택한 {number}번 외곽선 점 삭제", "Delete point {number}", { number: selectedPointIndex + 1 })
                  }
                  className="inline-flex min-h-11 touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-2 text-xs font-semibold text-fg-2 transition-colors hover:border-bad/45 hover:bg-bad/10 hover:text-bad disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={pointActionsDisabled || selectedPointIndex === null || pointCount <= 3}
                  onClick={onRemovePoint}
                  title={
                    pointCount <= 3
                      ? t("studio.brushCanvasStatus.lettering.bubbleShapeMinPoints", "말풍선 외곽선에는 최소 3개의 점이 필요해요.")
                      : selectedPointIndex === null
                        ? bt("캔버스에서 삭제할 점을 먼저 선택하세요.", "First select the point to delete on the canvas.")
                        : say("선택한 {number}번 점을 삭제해요.", "Deletes selected point {number}.", { number: selectedPointIndex + 1 })
                  }
                >
                  <CircleMinus className="size-4" aria-hidden />
                  {bt("선택 점 삭제", "Delete point")}
                </button>
              </div>
              <p role="status" className="text-xs leading-relaxed text-fg-3">
                {selectedPointIndex === null
                  ? say("선택된 점 없음 · 점 추가는 가장 긴 선분의 중점을 사용해요. 현재 {count}개", "No point selected · Add point uses the middle of the longest edge. Points: {count}", { count: pointCount })
                  : say("{number}번 점 선택됨 · 점 추가는 다음 선분의 중점을 사용해요. 현재 {count}개", "Point {number} selected · Add point uses the middle of the next edge. Points: {count}", { number: selectedPointIndex + 1, count: pointCount })}
              </p>
              {pointCount < 3 ? (
                <p className="text-xs text-fg-3">{bt("편집할 점이 부족해요.", "There aren't enough points to edit.")}</p>
              ) : (
                <p className="text-xs leading-relaxed text-fg-3">
                  {bt("점을 끌어 외곽선을 바꿔요. 키보드에서는 Shift+외곽선 클릭으로 추가하고, Alt+점 클릭 또는 점 선택 후 Delete로 삭제할 수 있어요.", "Drag points to change the outline. Shift+click the outline to add one. To remove one, Alt+click it, or select it and press Delete.")}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs leading-relaxed text-fg-3">
              {say("편집을 시작하면 폴리곤 위에 조절 핸들 {count}개가 나타나요.", "Start editing to see {count} handles on the outline.", { count: pointCount })}
            </p>
          )}
        </>
      )}

          <Suspense fallback={null}>
            <StudioBalloonPenAndTailsDrawer
              disabled={quickTransformDisabled || pointActionsDisabled}
              onConvert={onConvert}
              onApplyCurveBalloonPoints={
                onApplyCurveBalloonPoints
                  ? (points) => onApplyCurveBalloonPoints([...points])
                  : undefined
              }
              onApplyMultiJointTail={onApplyMultiJointTail}
            />
          </Suspense>
        </>
      )}
    </div>
  );
}
