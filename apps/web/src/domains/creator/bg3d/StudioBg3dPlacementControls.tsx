import { StudioBg3dPlacementPreviewBar, type StudioBg3dPlacementPreviewBarProps } from "./StudioBg3dPlacementAndAxisHud";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import type { StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import type { StudioBg3dSmartPlacementController } from "./studio-bg3d-smart-placement-controller";

export function StudioBg3dPlacementControls({ session, asset, smart, ...controls }: {
  readonly session: StudioBg3dPlacementSessionState;
  readonly asset: StudioBg3dPlacementPreviewAsset | null;
  readonly smart?: ReturnType<StudioBg3dSmartPlacementController["readControls"]>;
} & Omit<StudioBg3dPlacementPreviewBarProps, "asset" | "targetKind" | "scaleFactor" | "busy" | "glbDiagnostics">) {
  if (session.phase !== "preview") return null;
  const display = asset ?? (smart?.active ? { modelId: session.identity.storageId, name: smart.label ?? "선택 객체" } : null);
  if (!display) return null;
  return <StudioBg3dPlacementPreviewBar {...controls} asset={display} targetKind={session.placement.targetKind}
    scaleFactor={session.placement.scaleFactor} busy={smart?.committing} glbDiagnostics={asset?.glbDiagnostics}
    onRepeat={smart?.active && !smart.repeatable ? undefined : controls.onRepeat} />;
}
