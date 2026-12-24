import { Lasso } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { setStudioObjectSelectShape, useStudioObjectSelectShape } from "./studio-object-select-shape";

/** 선택 도구로 끌 때 사각형 대신 올가미를 그리게 하는 단추. `whileOn`이면 켜져 있는 동안만 나와서 끄는 데 쓴다. */
export function StudioObjectLassoToggle({ className, whileOn = false }: { readonly className?: string; readonly whileOn?: boolean }) {
  const bt = useBilingual("studio.objectLasso");
  const lassoing = useStudioObjectSelectShape() === "lasso";
  const description = bt(
    "끌어서 둘러싼 선, 글자, 그림을 골라요. 절반 넘게 들어온 것만 고르고, Shift를 누르면 더해요.",
    "Drag around strokes, text and images to select them. Picks what is more than half inside; hold Shift to add.",
  );
  if (whileOn && !lassoing) return null;
  return (
    <button
      type="button"
      aria-pressed={lassoing}
      aria-label={bt("올가미로 고르기", "Lasso select")}
      title={description}
      data-studio-object-lasso="true"
      onClick={() => setStudioObjectSelectShape(lassoing ? "rect" : "lasso")}
      className={cn("shrink-0", className ?? "inline-flex h-full items-center gap-1.5 rounded-xl border border-line px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent/60 aria-pressed:bg-accent-soft/50 aria-pressed:text-fg")}
    >
      <Lasso size={15} aria-hidden />
      <span>{bt("올가미", "Lasso")}</span>
    </button>
  );
}
