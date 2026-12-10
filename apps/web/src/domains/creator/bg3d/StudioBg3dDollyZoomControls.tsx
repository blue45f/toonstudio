import { useId } from "react";
import { useStudioBg3dDollyZoomText } from "./studio-bg3d-dolly-zoom-i18n";
import type { StudioBg3dDollyZoom } from "./useStudioBg3dDollyZoom";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";

export function StudioBg3dDollyZoomControls({ dollyZoom }: { readonly dollyZoom: StudioBg3dDollyZoom }) {
  const t = useStudioBg3dDollyZoomText(), id = useId(), { controller, state, active } = dollyZoom;
  return <div data-bg3d-viewport-control="true" className="min-w-0 space-y-2 [word-break:keep-all]" data-bg3d-dolly-zoom="true">
    <button type="button" className={button} aria-pressed={active} aria-describedby={`${id}-help`} disabled={!active && dollyZoom.disabled}
      onClick={() => { if (active) controller.cancel(); else controller.arm(); }}>{t(active ? "cancel" : "title")}</button>
    <p id={`${id}-help`} role="status" className={active || state.notice ? "text-xs leading-relaxed text-fg-2" : "sr-only"}>
      {state.notice ? t(state.notice) : active ? t("keyboard") : t("choose")}
    </p>
    {state.phase === "picking" ? <button type="button" className={button} onClick={() => controller.beginCenter()}>{t("center")}</button> : null}
    {state.phase === "dragging" ? <div className="flex flex-wrap items-center gap-1.5">
      <output aria-label={t("fov")} className="px-1 text-xs tabular-nums text-fg">{state.fovDegrees?.toFixed(1)}°</output>
      {state.input === "keyboard" ? <>
        <button type="button" className={button} onClick={() => controller.nudge(1)}>{t("wide")}</button>
        <button type="button" className={button} onClick={() => controller.nudge(-1)}>{t("narrow")}</button>
        <button type="button" className={button} onClick={() => controller.finish()}>{t("apply")}</button>
      </> : null}
    </div> : null}
  </div>;
}
