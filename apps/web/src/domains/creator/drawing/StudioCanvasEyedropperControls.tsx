import { useContext } from "react";
import { StudioEyedropperPanel } from "../color/StudioEyedropperPanel";
import { StudioCanvasEyedropperContext } from "./studio-canvas-eyedropper-context";

export function StudioCanvasEyedropperControls(props: {
  recentColors: readonly string[];
  onToggle: () => void;
}) {
  const eyedropper = useContext(StudioCanvasEyedropperContext);
  if (!eyedropper) return null;
  return (
    <StudioEyedropperPanel active={eyedropper.active} settings={eyedropper.settings}
      primaryColor={eyedropper.primaryColor} secondaryColor={eyedropper.secondaryColor}
      recentColors={props.recentColors} lastSample={eyedropper.lastSample}
      activeLayerName={eyedropper.activeLayerName} onToggleActive={props.onToggle}
      onSettingsChange={eyedropper.changeSettings} onSelectRecentColor={eyedropper.pickRecentColor} />
  );
}
