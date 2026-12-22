import { Grid2x2 } from "lucide-react";

import { useStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { studioToolHintFromLabel } from "../studio-tool-hints";
import { useStudioTransparentColorToggle } from "./use-studio-transparent-color-toggle";

import { cn } from "@/shared/lib/utils";

const CHECKERBOARD =
  "conic-gradient(var(--color-fg-3) 25%, var(--color-card) 0 50%, var(--color-fg-3) 0 75%, var(--color-card) 0)";

/** 지금 브러시로 지우기를 켜고 끈다. 켜져 있는 동안에는 눌린 모양으로 남아 칠하는 중이 아님을 알린다. */
export function StudioTransparentColorToggle() {
  const { active, label, description, toggle } = useStudioTransparentColorToggle();
  return (
    <StudioToolHintTarget
      preferredSide="bottom"
      hint={studioToolHintFromLabel(label, description, "Shift+C", "color-palette")}
    >
      <button
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-pressed={active}
        data-studio-transparent-color-toggle="true"
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-lg border pointer-coarse:size-11",
          active ? "border-accent bg-accent-soft text-accent" : "border-line text-fg-2",
          STUDIO_FOCUS_RING,
        )}
      >
        <Grid2x2 size={18} aria-hidden />
      </button>
    </StudioToolHintTarget>
  );
}

/** 색 칸을 덮는 바둑판 무늬. 단추가 보이지 않을 때도 투명색으로 칠하는 중임을 보인다. 자리는 놓는 쪽이 정한다. */
export function StudioTransparentColorChipMark({ className }: { readonly className: string }) {
  if (!useStudioTransparentColorActive()) return null;
  return (
    <span
      aria-hidden
      data-studio-transparent-color-chip="true"
      className={cn("pointer-events-none absolute", className)}
      style={{ backgroundImage: CHECKERBOARD, backgroundSize: "8px 8px" }}
    />
  );
}
