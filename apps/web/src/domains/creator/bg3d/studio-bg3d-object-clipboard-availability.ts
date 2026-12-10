import type { StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";

interface StudioBg3dClipboardPointerHost {
  readonly measurementActive: boolean;
  readonly inferencePointerToolActive: boolean;
  readonly placementSessionRef: { readonly current: StudioBg3dPlacementSessionState };
}

/** 자기 붙여넣기 배치가 켠 추론만 허용하며, 줄자와 다른 도구의 포인터 소유권은 유지한다. */
export function canUseStudioBg3dClipboardPointerTools(
  host: StudioBg3dClipboardPointerHost,
  ownedPlacementId?: string,
): boolean {
  if (host.measurementActive) return false;
  const placement = host.placementSessionRef.current;
  if (placement.phase === "preview") {
    return typeof ownedPlacementId === "string" && ownedPlacementId.length > 0
      && placement.identity.sourceKind === "clipboard"
      && placement.identity.assetId === ownedPlacementId;
  }
  return !host.inferencePointerToolActive;
}
