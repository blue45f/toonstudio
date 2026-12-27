import { useId } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  STUDIO_BG3D_REA_COMPETITOR_PROFILES,
  type StudioBg3dReaCompetitorProfile,
} from "./studio-bg3d-rea-primitives";
import { createStudioBg3dSetTint } from "./studio-bg3d-set-direction";
import type { StudioBg3dMoodPalette } from "./studio-bg3d-webtoon-world-sculpt";

export function StudioBg3dSetStylePicker({
  disabled, value, onChange, palette,
}: {
  readonly disabled: boolean;
  readonly value: StudioBg3dReaCompetitorProfile;
  readonly onChange: (style: StudioBg3dReaCompetitorProfile) => void;
  readonly palette: StudioBg3dMoodPalette;
}) {
  const bt = useBilingual("StudioBg3dSetStylePicker");
  const hint = useId();
  const tint = createStudioBg3dSetTint(value);
  const swatches = [tint(palette.wallColor), tint(palette.floorColor), tint(palette.propAccentColor, true)];
  return (
    <div className="min-w-0 space-y-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
      <label className="block font-semibold">
        <span className="flex flex-wrap items-center justify-between gap-1">
          {bt("배경 연출", "Set style")}
          <span aria-hidden className="flex gap-1">
            {swatches.map((color, index) => (
              <span key={index} className="h-3 w-6 rounded-sm border border-line" style={{ backgroundColor: color }} />
            ))}
          </span>
        </span>
        <select
          aria-describedby={hint}
          data-testid="bg3d-rea-competitor-select"
          disabled={disabled}
          value={value.id}
          onChange={(event) => {
            const next = STUDIO_BG3D_REA_COMPETITOR_PROFILES.find((option) => option.id === event.target.value);
            if (next) onChange(next);
          }}
          className="mt-1 min-h-11 w-full min-w-0 rounded-md border border-line bg-panel px-2 text-sm text-fg disabled:opacity-45"
        >
          {STUDIO_BG3D_REA_COMPETITOR_PROFILES.map(({ id, set }) => (
            <option key={id} value={id}>{bt(set.labelKo, set.labelEn)}</option>
          ))}
        </select>
      </label>
      <div id={hint}>
        <p data-testid="bg3d-rea-competitor-readout" aria-live="polite" aria-atomic="true" className="text-fg">
          {bt(value.set.detailKo, value.set.detailEn)}
        </p>
        <p>{bt(
          "아래에서 새로 배치하는 배경에만 적용해요. 카메라와 인물은 그대로예요.",
          "Applies only to sets added below. The camera and cast stay in place.",
        )}</p>
      </div>
    </div>
  );
}
