import { Redo2, Undo2 } from "lucide-react";
import type { ReactElement } from "react";

/** 도구를 접어 인형만 보일 때 그림 귀퉁이에 두는 되돌리기·다시 실행. 되돌릴 것이 없으면 자리도 없다. */
export function StudioPoserHistoryCorner({ canUndo, canRedo, isKo, onStep }: {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly isKo: boolean;
  readonly onStep: (direction: "undo" | "redo") => void;
}): ReactElement | null {
  if (!canUndo && !canRedo) return null;
  const steps = [
    ["undo", isKo ? "되돌리기" : "Undo", Undo2, canUndo],
    ["redo", isKo ? "다시 실행" : "Redo", Redo2, canRedo],
  ] as const;
  return (
    <div className="absolute right-3 top-3 z-10 flex gap-1">
      {steps.map(([direction, label, Icon, ready]) => (
        <button key={direction} type="button" aria-label={label} disabled={!ready} onClick={() => onStep(direction)}
          className="grid size-11 place-items-center rounded-xl border border-line bg-panel/95 text-fg disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent">
          <Icon size={18} aria-hidden />
        </button>
      ))}
    </div>
  );
}
