import { Grid2x2 } from "lucide-react";

import { useStudioTransparentColorToggle } from "../workspace/use-studio-transparent-color-toggle";
import { drawingCommandShortcut, type DrawingCommandSettings } from "./studio-drawing-command-shortcut";

/** 간단한 그리기 위 줄의 색 칸 옆 단추. 이 줄의 다른 단추와 같은 모양·안내·키 표기를 쓴다. */
export function StudioDrawingTransparentColorButton({
  settings,
  disabledReason,
  disabledReasonId,
}: {
  readonly settings: DrawingCommandSettings | undefined;
  /** 값이 있으면 누를 수 없고, 그 까닭을 안내한다. */
  readonly disabledReason: string | undefined;
  readonly disabledReasonId: string;
}) {
  const { active, label, description, toggle } = useStudioTransparentColorToggle();
  const shortcut = drawingCommandShortcut(settings, "toggle-transparent-color", label);
  const disabled = Boolean(disabledReason);
  return (
    <button
      type="button"
      className="studio-drawing-ergonomics-chip"
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      aria-describedby={disabled ? disabledReasonId : undefined}
      aria-keyshortcuts={shortcut["aria-keyshortcuts"]}
      data-studio-disabled-reason={disabledReason || undefined}
      data-studio-transparent-color-toggle="true"
      data-tooltip={label}
      data-tooltip-shortcut={shortcut.display}
      data-tooltip-description={disabled ? undefined : description}
      onClick={toggle}
    >
      <Grid2x2 size={17} strokeWidth={1.75} aria-hidden />
    </button>
  );
}
