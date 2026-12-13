import { useContext, useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { STUDIO_BG3D_COMPOSITION_GUIDE_MODES, type StudioBg3dCompositionGuideMode } from "./studio-bg3d-composition-guide";
import { StudioStageDialogueGuides } from "./StudioStageDialogueGuides";
import { StudioStageValuePreview } from "./StudioStageValuePreview";
import { ActiveColorCanvas, ActiveFrame } from "./studio-stage-framing-slot";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const GUIDE_ICONS = {
  none: ["끄기", "Off", "M5 15 23 3"],
  ruleOfThirds: ["삼분할", "Thirds", "M1 6H27M1 12H27M10 1V17M18 1V17"],
  verticalWebtoon: ["세로 컷", "Panel", "M9 1V17M19 1V17"],
  goldenSpiral: ["나선", "Spiral", "M1 17A16 16 0 0 1 17 1A10 10 0 0 1 27 11A6 6 0 0 1 21 17A4 4 0 0 1 17 13A2 2 0 0 1 19 11"],
  crosshair: ["중심", "Center", "M14 1V17M1 9H27M5 3 23 15M5 15 23 3"],
} as const satisfies Record<StudioBg3dCompositionGuideMode, readonly [string, string, string]>;

interface Props {
  readonly active: StudioBg3dCompositionGuideMode;
  readonly busy: boolean;
  readonly onChange: (mode: StudioBg3dCompositionGuideMode) => void;
}

export function StudioStageGuidePicker({ active, busy, onChange }: Props) {
  const bt = useBilingual("StudioStageGuidePicker");
  const title = useId();
  const frame = useContext(ActiveFrame);
  const canvas = useContext(ActiveColorCanvas);
  const [dialogue, setDialogue] = useState(false);
  const area = frame && !busy && frame.width >= 110 && frame.height >= 100 ? frame : null;
  if (dialogue && !area) setDialogue(false);
  return (
    <section aria-labelledby={title}>
      <div className="scene-assistant__section-title compact">
        <h4 id={title}>{bt("구도 안내선", "Framing guides")}</h4>
        <span>{bt("원고에는 표시되지 않아요", "Hidden in the artwork")}</span>
      </div>
      <div className="grid grid-cols-5 gap-1" role="group" aria-labelledby={title}>
        {STUDIO_BG3D_COMPOSITION_GUIDE_MODES.map(({ id, label }) => {
          const [ko, en, path] = GUIDE_ICONS[id];
          const selected = active === id && (id !== "none" || !dialogue);
          return (
            <button type="button" key={id} disabled={busy} aria-label={bt(label, en)}
              aria-pressed={selected} onClick={() => {
                if (id === "none") setDialogue(false);
                onChange(id);
              }}
              className={cn("grid min-h-11 min-w-0 justify-items-center gap-1 rounded-lg border px-0.5 py-1.5 text-xs font-semibold",
                STUDIO_FOCUS_RING, selected ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}>
              <svg aria-hidden width="28" height="18" viewBox="0 0 28 18" fill="none" stroke="currentColor">
                <rect x="1" y="1" width="26" height="16" rx="2" /><path d={path} />
              </svg>
              <span className="[overflow-wrap:anywhere]">{bt(ko, en)}</span>
            </button>
          );
        })}
      </div>
      {!busy && frame && canvas && frame.element.parentElement?.contains(canvas) && (
        <StudioStageValuePreview canvas={canvas} />
      )}
      {area && <StudioStageDialogueGuides frame={area} enabled={dialogue} onChange={setDialogue} />}
    </section>
  );
}
