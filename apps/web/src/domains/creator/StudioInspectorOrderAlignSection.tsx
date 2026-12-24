import {
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalJustifyCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalJustifyCenter,
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  Trash2,
} from "lucide-react";

import { nameWithShortcut, useStudioShortcut } from "./shortcuts/use-studio-shortcut";
import { StudioInspectorSection } from "./StudioInspectorSection";

import type { ReactNode } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioInspectorAlignMode =
  | "left"
  | "hcenter"
  | "right"
  | "top"
  | "vcenter"
  | "bottom"
  | "distributeH"
  | "distributeV";

interface StudioInspectorSelectionActionsProps {
  selectionCount: number;
  reorder: (dir: "front" | "back" | "forward" | "backward") => void;
  alignSelected: (mode: StudioInspectorAlignMode) => void;
  duplicateSelected: () => void;
  removeSelected: () => void;
}

interface ActionButtonProps {
  label: string;
  shortLabel: string;
  controlId: string;
  onClick: () => void;
  icon: ReactNode;
  disabled?: boolean;
  disabledReason?: string;
}

function ActionButton({
  label,
  shortLabel,
  controlId,
  onClick,
  icon,
  disabled = false,
  disabledReason,
}: ActionButtonProps) {
  const title = disabled ? (disabledReason ?? label) : label;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={title}
      data-inspector-control-id={controlId}
      data-inspector-priority="advanced"
      className={buttonClass({
        size: "sm",
        variant: "quiet",
        className: "min-h-9 min-w-0 gap-1 px-2 text-xs pointer-coarse:min-h-11",
      })}
    >
      {icon}
      <span className="truncate">{shortLabel}</span>
    </button>
  );
}

/**
 * Shared selection action surface. A single object and a marquee selection use the same actions,
 * labels, touch targets and accessibility metadata, so the Inspector cannot drift into two
 * different command sets as features grow.
 */
export function StudioInspectorSelectionActions({
  selectionCount,
  reorder,
  alignSelected,
  duplicateSelected,
  removeSelected,
}: StudioInspectorSelectionActionsProps) {
  const t = useT();
  const bt = useBilingual("studio.selectionActions");
  const duplicateTitle = nameWithShortcut(bt("복제", "Duplicate"), useStudioShortcut("edit.duplicate", "⌘J"));
  const canDistribute = selectionCount >= 3;
  const distributeReason = bt("간격 분배는 요소를 3개 이상 선택하면 사용할 수 있어요.", "Select 3 or more items to space them evenly.");

  return (
    <>
      <StudioInspectorSection sectionId="element.order-align" loadingLabel={t("studio.canvas.panelLoading.orderAlign", "정렬·순서를 여는 중...")}>
        {selectionCount > 1 ? (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-canvas/45 px-2 py-1.5 text-xs text-fg-3">
            <span>{bt("선택한 묶음을 기준으로 정렬해요.", "Aligns within the selection.")}</span>
            <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-px font-bold tabular-nums text-accent">
              {bt("{count}개", "{count} items").replace("{count}", String(selectionCount))}
            </span>
          </div>
        ) : null}

        <div className="space-y-1.5" role="group" aria-label={bt("레이어 순서", "Layer order")}>
          <p className="text-xs font-bold text-fg-3">{bt("레이어 순서", "Layer order")}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <ActionButton
              label={bt("선택을 맨 앞으로", "Bring selection to front")}
              shortLabel={bt("맨 앞으로", "To front")}
              controlId="selection.order.front"
              onClick={() => reorder("front")}
              icon={<ArrowUpToLine size={14} aria-hidden />}
            />
            <ActionButton
              label={bt("선택을 맨 뒤로", "Send selection to back")}
              shortLabel={bt("맨 뒤로", "To back")}
              controlId="selection.order.back"
              onClick={() => reorder("back")}
              icon={<ArrowDownToLine size={14} aria-hidden />}
            />
          </div>
        </div>

        <div className="space-y-1.5" role="group" aria-label={bt("선택 정렬", "Align selection")}>
          <p className="text-xs font-bold text-fg-3">{bt("정렬", "Align")}</p>
          <div className="grid grid-cols-3 gap-1.5">
            <ActionButton
              label={bt("왼쪽 정렬", "Align left")}
              shortLabel={bt("왼쪽", "Left")}
              controlId="selection.align.left"
              onClick={() => alignSelected("left")}
              icon={<AlignStartVertical size={14} aria-hidden />}
            />
            <ActionButton
              label={bt("가로 가운데 정렬", "Center horizontally")}
              shortLabel={bt("가로 중앙", "Center")}
              controlId="selection.align.hcenter"
              onClick={() => alignSelected("hcenter")}
              icon={<AlignHorizontalJustifyCenter size={14} aria-hidden />}
            />
            <ActionButton
              label={bt("오른쪽 정렬", "Align right")}
              shortLabel={bt("오른쪽", "Right")}
              controlId="selection.align.right"
              onClick={() => alignSelected("right")}
              icon={<AlignEndVertical size={14} aria-hidden />}
            />
            <ActionButton
              label={bt("위쪽 정렬", "Align top")}
              shortLabel={bt("위쪽", "Top")}
              controlId="selection.align.top"
              onClick={() => alignSelected("top")}
              icon={<AlignStartHorizontal size={14} aria-hidden />}
            />
            <ActionButton
              label={bt("세로 가운데 정렬", "Center vertically")}
              shortLabel={bt("세로 중앙", "Center")}
              controlId="selection.align.vcenter"
              onClick={() => alignSelected("vcenter")}
              icon={<AlignVerticalJustifyCenter size={14} aria-hidden />}
            />
            <ActionButton
              label={bt("아래쪽 정렬", "Align bottom")}
              shortLabel={bt("아래쪽", "Bottom")}
              controlId="selection.align.bottom"
              onClick={() => alignSelected("bottom")}
              icon={<AlignEndHorizontal size={14} aria-hidden />}
            />
          </div>
        </div>

        <div className="space-y-1.5" role="group" aria-label={bt("선택 간격 분배", "Distribute selection")}>
          <p className="text-xs font-bold text-fg-3">{bt("간격", "Spacing")}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <ActionButton
              label={bt("가로 등간격 분배", "Distribute horizontally")}
              shortLabel={bt("가로 균등", "Horizontal")}
              controlId="selection.distribute.horizontal"
              onClick={() => alignSelected("distributeH")}
              icon={<AlignHorizontalJustifyCenter size={14} className="rotate-90" aria-hidden />}
              disabled={!canDistribute}
              disabledReason={distributeReason}
            />
            <ActionButton
              label={bt("세로 등간격 분배", "Distribute vertically")}
              shortLabel={bt("세로 균등", "Vertical")}
              controlId="selection.distribute.vertical"
              onClick={() => alignSelected("distributeV")}
              icon={<AlignVerticalJustifyCenter size={14} className="rotate-90" aria-hidden />}
              disabled={!canDistribute}
              disabledReason={distributeReason}
            />
          </div>
        </div>
      </StudioInspectorSection>

      <div className="mt-3 grid grid-cols-2 gap-1.5" role="group" aria-label={bt("선택 빠른 작업", "Quick actions for the selection")}>
        <button
          type="button"
          onClick={duplicateSelected}
          aria-label={bt("{count}개 선택 복제", "Duplicate selection ({count})").replace("{count}", String(selectionCount))}
          title={duplicateTitle}
          data-inspector-control-id="selection.duplicate"
          data-inspector-priority="essential"
          className={buttonClass({
            size: "sm",
            variant: "quiet",
            className: "min-h-9 gap-1 pointer-coarse:min-h-11",
          })}
        >
          <Copy size={14} aria-hidden /> {bt("복제", "Duplicate")}
        </button>
        <button
          type="button"
          onClick={removeSelected}
          aria-label={bt("{count}개 선택 삭제", "Delete selection ({count})").replace("{count}", String(selectionCount))}
          title={bt("삭제 (Delete)", "Delete (Del)")}
          data-inspector-control-id="selection.delete"
          data-inspector-priority="essential"
          className={buttonClass({
            size: "sm",
            variant: "quiet",
            className: "min-h-9 gap-1 text-bad pointer-coarse:min-h-11",
          })}
        >
          <Trash2 size={14} aria-hidden /> {bt("삭제", "Delete")}
        </button>
      </div>
    </>
  );
}

export function StudioInspectorOrderAlignSection(
  actions: Omit<StudioInspectorSelectionActionsProps, "selectionCount">,
) {
  return <StudioInspectorSelectionActions selectionCount={1} {...actions} />;
}
