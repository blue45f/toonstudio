import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import { transitionStudioBg3dPlacementSession, type StudioBg3dPlacementPointerTarget, type StudioBg3dPlacementPreviewState, type StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import { resolveStudioBg3dAssetPlacementTransform } from "./studio-bg3d-smart-placement-geometry";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import type { StudioBg3dSmartPlacementController } from "./studio-bg3d-smart-placement-controller";

interface StudioBg3dAssetPlacementPorts {
  readSession(): StudioBg3dPlacementSessionState;
  readAsset(): StudioBg3dPlacementPreviewAsset | null;
  readSmartPlacement(): StudioBg3dSmartPlacementController | undefined;
  publishSession(state: StudioBg3dPlacementSessionState): void;
  clearAsset(): void;
  inferTarget(target: StudioBg3dPlacementPointerTarget): StudioBg3dPlacementPointerTarget;
  nextToken(): string;
  commitInstance(asset: StudioBg3dPlacementPreviewAsset, transform: NonNullable<ReturnType<typeof resolveStudioBg3dAssetPlacementTransform>>): boolean;
  setStatus(message: string, tone: "success" | "info"): void;
  setError(message: string): void;
}

/** 단일 모델과 검증된 그룹 preview가 같은 입력·취소 경계를 공유한다. */
export function createStudioBg3dAssetPlacementActions(ports: StudioBg3dAssetPlacementPorts) {
  const smart = () => { const current = ports.readSmartPlacement(); return current?.active ? current : null; };
  const publish = (state: StudioBg3dPlacementPreviewState): boolean => {
    const asset = ports.readAsset(); if (!asset || !resolveStudioBg3dAssetPlacementTransform(asset, state.placement)) {
      ports.setError("위치나 크기가 장면의 배치 범위를 벗어나 이전 상태를 유지했어요."); return false;
    }
    ports.publishSession(state); return true;
  };
  const move = (target: StudioBg3dPlacementPointerTarget, shiftKey: boolean): void => {
    const generic = smart(); if (generic) { generic.move(target, shiftKey); return; }
    const state = ports.readSession(); if (state.phase !== "preview") return;
    const moved = transitionStudioBg3dPlacementSession(state, { type: "pointer-move", placementToken: state.identity.placementToken,
      shiftKey, ...(shiftKey ? target : ports.inferTarget(target)) });
    if (moved.ok && moved.state.phase === "preview") publish(moved.state);
  };
  const rotate = (direction: "clockwise" | "counter-clockwise"): void => {
    const generic = smart(); if (generic) { generic.rotate(direction); return; }
    const state = ports.readSession(); if (state.phase !== "preview") return;
    const next = transitionStudioBg3dPlacementSession(state, { type: "rotate", placementToken: state.identity.placementToken, direction });
    if (next.ok && next.state.phase === "preview") publish(next.state);
  };
  const scale = (factor: number): void => {
    const generic = smart(); if (generic) { generic.scale(factor); return; }
    const state = ports.readSession(); if (state.phase !== "preview") return;
    const next = transitionStudioBg3dPlacementSession(state, { type: "scale", placementToken: state.identity.placementToken, factor });
    if (next.ok && next.state.phase === "preview") publish(next.state);
  };
  const offset = (distance: number): void => {
    const state = ports.readSession(); if (state.phase !== "preview" || !Number.isFinite(distance)) return;
    const { worldPosition: p, worldNormal: n } = state.placement;
    move({ surfaceHit: { point: [p[0] + n[0] * distance, p[1] + n[1] * distance, p[2] + n[2] * distance], normal: n } }, true);
  };
  const cancel = (message?: string): void => {
    smart()?.cancel();
    const state = ports.readSession();
    if (state.phase === "preview") {
      const next = transitionStudioBg3dPlacementSession(state, { type: "escape", placementToken: state.identity.placementToken });
      if (next.ok) ports.publishSession(next.state);
    }
    ports.clearAsset(); if (message) ports.setStatus(message, "info");
  };
  const commit = (target?: StudioBg3dPlacementPointerTarget, shiftKey = false, repeat = false): void => {
    const generic = smart(); if (generic) { void generic.commit(target, shiftKey, repeat); return; }
    const state = ports.readSession(), asset = ports.readAsset(); if (state.phase !== "preview" || !asset) return;
    let aimed = state;
    if (target) {
      const next = transitionStudioBg3dPlacementSession(state, { type: "pointer-move", placementToken: state.identity.placementToken,
        shiftKey, ...(shiftKey ? target : ports.inferTarget(target)) });
      if (!next.ok || next.state.phase !== "preview") return; aimed = next.state;
    }
    const committed = transitionStudioBg3dPlacementSession(aimed, { type: "click-commit", placementToken: aimed.identity.placementToken });
    const plan = committed.ok ? committed.commitPlan : null;
    if (!committed.ok || !plan || plan.storageId !== asset.modelId) return;
    const transform = resolveStudioBg3dAssetPlacementTransform(asset, plan.placement);
    if (!transform) {
      ports.setError(frozenStatus6Text("studio.frozenStatus6.placement.outOfBounds", "위치 또는 배율 범위를 벗어나 배치를 확정하지 않았어요."));
      return;
    }
    if (!ports.commitInstance(asset, transform)) return;
    if (repeat) ports.publishSession(Object.freeze({ ...aimed, identity: Object.freeze({ ...aimed.identity, placementToken: ports.nextToken() }) }));
    else { ports.publishSession(committed.state); ports.clearAsset(); }
    ports.setStatus(`${asset.name} 모델을 장면에 배치했어요.`, "success");
  };
  return { move, rotate, scale, offset, cancel, commit };
}
