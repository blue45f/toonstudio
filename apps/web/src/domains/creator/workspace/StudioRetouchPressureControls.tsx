/** 픽셀 붓 패널의 "펜 필압" 칸. 고른 것은 붓마다 따로 기억하고, 다음 획부터 쓴다(`retouch-pressure`). */
import { useId, useSyncExternalStore, type ReactElement } from "react";

import { StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";
import {
  getRetouchPressure,
  RETOUCH_PRESSURE_MINIMUM_RANGE,
  setRetouchPressure,
  subscribeRetouchPressure,
  type RetouchPressureTool,
} from "./retouch-pressure";
import { RETOUCH_PRESSURE_I18N_KO as KO } from "./retouch-pressure-i18n";

import { useT } from "@/shared/lib/i18n";

export function StudioRetouchPressureControls({ tool, disabled = false }: {
  readonly tool: RetouchPressureTool;
  readonly disabled?: boolean;
}): ReactElement {
  const t = useT();
  const text = (key: keyof typeof KO) => t(key, KO[key]);
  const titleId = useId();
  const hintId = useId();
  const read = () => getRetouchPressure(tool);
  const chosen = useSyncExternalStore(subscribeRetouchPressure, read, read);

  return (
    <div role="group" aria-labelledby={titleId} aria-describedby={hintId} className="space-y-1" data-testid="retouch-pressure">
      <p id={titleId} className="text-xs text-fg-2">{text("studio.retouchPressure.heading")}</p>
      <div className="flex flex-wrap gap-1">
        {(["size", "strength"] as const).map((target) => (
          <StudioToggleChip
            key={target}
            active={chosen[target]}
            disabled={disabled}
            onClick={() => setRetouchPressure(tool, { [target]: !chosen[target] })}
            aria-label={text(`studio.retouchPressure.${target}Label`)}
            title={text(`studio.retouchPressure.${target}Tip`)}
          >
            {text(`studio.retouchPressure.${target}`)}
          </StudioToggleChip>
        ))}
      </div>
      <StudioSliderRow
        label={text("studio.retouchPressure.minimum")}
        min={RETOUCH_PRESSURE_MINIMUM_RANGE.min}
        max={RETOUCH_PRESSURE_MINIMUM_RANGE.max}
        step={RETOUCH_PRESSURE_MINIMUM_RANGE.step}
        value={chosen.minimumPercent}
        disabled={disabled || !(chosen.size || chosen.strength)}
        onChange={(minimumPercent) => setRetouchPressure(tool, { minimumPercent })}
        readout={`${chosen.minimumPercent}%`}
      />
      <p id={hintId} className="text-[11px] leading-snug text-fg-3 [word-break:keep-all]">
        {text("studio.retouchPressure.hint")}
      </p>
    </div>
  );
}
